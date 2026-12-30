import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Header from '../Header';
import App from '../../App';
import { CommandProvider } from '../../contexts/CommandContext';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { wrapInSchema } from '../../utils/dataMigration';

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: overrides.id ?? crypto.randomUUID(),
  universityName: overrides.universityName ?? 'MIT',
  programName: overrides.programName ?? 'CS PhD',
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: overrides.status ?? ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 0,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: [],
  reminders: [],
  notes: '',
  ...overrides,
});

describe('Header Undo/Redo controls', () => {
  it('reflects disabled states and invokes callbacks when enabled', () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    const { rerender } = render(
      <Header
        onAddNew={vi.fn()}
        onAddFaculty={vi.fn()}
        defaultProgramType={ProgramType.PhD}
        onSetDefaultProgramType={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
        viewMode="list"
        onViewChange={vi.fn()}
        applications={[]}
        onSearch={vi.fn()}
        onUndo={onUndo}
        onRedo={onRedo}
        canUndo={false}
        canRedo={false}
      />
    );

    const undoButton = screen.getByRole('button', { name: 'Undo' });
    const redoButton = screen.getByRole('button', { name: 'Redo' });
    expect(undoButton).toBeDisabled();
    expect(redoButton).toBeDisabled();

    fireEvent.click(undoButton);
    fireEvent.click(redoButton);
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();

    rerender(
      <Header
        onAddNew={vi.fn()}
        onAddFaculty={vi.fn()}
        defaultProgramType={ProgramType.PhD}
        onSetDefaultProgramType={vi.fn()}
        onExport={vi.fn()}
        onImport={vi.fn()}
        viewMode="list"
        onViewChange={vi.fn()}
        applications={[]}
        onSearch={vi.fn()}
        onUndo={onUndo}
        onRedo={onRedo}
        canUndo={true}
        canRedo={true}
      />
    );

    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
  });
});

describe('Atomic bulk undo and redo integration', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it('reverses a batch status update in one undo step from the toast and restores it with Ctrl+Shift+Z and Header buttons', async () => {
    const seededApps = [
      makeApplication({ id: 'app-1', universityName: 'Stanford', programName: 'CS PhD', status: ApplicationStatus.NotStarted }),
      makeApplication({ id: 'app-2', universityName: 'Stanford', programName: 'EE PhD', status: ApplicationStatus.NotStarted }),
    ];
    localStorage.setItem('phd-applications', JSON.stringify(wrapInSchema(seededApps)));
    localStorage.setItem('view-mode', JSON.stringify('list'));

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    const csCardButton = await screen.findByRole('button', { name: 'Stanford, CS PhD' });
    const eeCardButton = await screen.findByRole('button', { name: 'Stanford, EE PhD' });
    const csCard = csCardButton.closest('article')!;
    const eeCard = eeCardButton.closest('article')!;

    const header = screen.getByRole('banner');

    // Header Undo/Redo start disabled
    expect(within(header).getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(within(header).getByRole('button', { name: 'Redo' })).toBeDisabled();

    // Right-click a Stanford card and update status for all 2 programs at Stanford
    fireEvent.contextMenu(csCard);
    fireEvent.click(screen.getByRole('button', { name: /University status \(2\)/i }));
    fireEvent.click(screen.getByRole('button', { name: 'In Progress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    // Verify toast appears with actionable Undo button and no plain-text Ctrl+Z hint
    const toastAlert = await screen.findByRole('alert');
    expect(toastAlert).toHaveTextContent('Updated 2 programs at Stanford to In Progress.');
    expect(toastAlert).not.toHaveTextContent('Undo with Ctrl+Z');

    // Both rows should now show In Progress, and Undo button in Header should be enabled
    expect(within(csCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
    expect(within(eeCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Undo' })).toBeEnabled();

    // Click Undo inside the toast -> should revert BOTH applications in a single step
    fireEvent.click(within(toastAlert).getByRole('button', { name: 'Undo' }));

    await waitFor(() => {
      expect(within(csCard).getByText(ApplicationStatus.NotStarted)).toBeInTheDocument();
      expect(within(eeCard).getByText(ApplicationStatus.NotStarted)).toBeInTheDocument();
    });
    expect(within(header).getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(within(header).getByRole('button', { name: 'Redo' })).toBeEnabled();

    // Press Ctrl+Shift+Z -> should redo the entire batch change in one step
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });

    await waitFor(() => {
      expect(within(csCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
      expect(within(eeCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
    });
    expect(within(header).getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(within(header).getByRole('button', { name: 'Redo' })).toBeDisabled();

    // Header Undo and Redo buttons also step through history
    fireEvent.click(within(header).getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(within(csCard).getByText(ApplicationStatus.NotStarted)).toBeInTheDocument();
      expect(within(eeCard).getByText(ApplicationStatus.NotStarted)).toBeInTheDocument();
    });

    fireEvent.click(within(header).getByRole('button', { name: 'Redo' }));
    await waitFor(() => {
      expect(within(csCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
      expect(within(eeCard).getByText(ApplicationStatus.InProgress)).toBeInTheDocument();
    });
  });

  it('restores a deleted application with one click from the Undo toast', async () => {
    const seededApps = [
      makeApplication({ id: 'app-1', universityName: 'MIT', programName: 'CS PhD' }),
    ];
    localStorage.setItem('phd-applications', JSON.stringify(wrapInSchema(seededApps)));
    localStorage.setItem('view-mode', JSON.stringify('list'));

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    const mitCardButton = await screen.findByRole('button', { name: 'MIT, CS PhD' });
    const mitCard = mitCardButton.closest('article')!;

    fireEvent.click(within(mitCard).getByRole('button', { name: 'Delete application' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    const toastAlert = await screen.findByRole('alert');
    expect(toastAlert).toHaveTextContent('Deleted 1 application.');
    expect(toastAlert).not.toHaveTextContent('Undo with Ctrl+Z');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'MIT, CS PhD' })).not.toBeInTheDocument();
    });

    fireEvent.click(within(toastAlert).getByRole('button', { name: 'Undo' }));

    expect(await screen.findByRole('button', { name: 'MIT, CS PhD' })).toBeInTheDocument();
  });
});
