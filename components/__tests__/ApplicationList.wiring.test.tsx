import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ApplicationList from '../ApplicationList';
import { Application, ApplicationStatus, ApplicationFeeWaiverStatus, DocumentStatus, ProgramType, TestStatus } from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'Test University',
  programName: 'Test Program',
  programType: ProgramType.PhD,
  department: 'Computer Science',
  location: 'Test City',
  isR1: false,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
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
  recommenders: [],
  reminders: [],
  notes: '',
  tags: ['target'],
  customFields: {},
  ...overrides,
});

const baseProps = {
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onUpdate: vi.fn(),
  onDuplicate: vi.fn(),
  hasActiveFilter: false,
};

describe('ApplicationList wiring', () => {
  beforeEach(() => {
    localStorage.removeItem('list-collapsed-universities');
  });

  it('opens the context menu and executes status changes', () => {
    const onUpdate = vi.fn();
    render(<ApplicationList {...baseProps} onUpdate={onUpdate} applications={[makeApp()]} />);

    fireEvent.contextMenu(screen.getByRole('article'));
    fireEvent.click(screen.getByText('Change Status'));
    fireEvent.click(screen.getByText('Submitted'));

    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
      id: 'app-1',
      status: ApplicationStatus.Submitted,
    }));
  });

  it('deletes one application from the card and from the keyboard', () => {
    const onDelete = vi.fn();
    render(<ApplicationList {...baseProps} onDelete={onDelete} applications={[makeApp()]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete application' }));
    expect(onDelete).toHaveBeenCalledWith('app-1');

    fireEvent.keyDown(screen.getByRole('button', { name: /Test University/i }), { key: 'Delete' });
    expect(onDelete).toHaveBeenCalledTimes(2);
  });

  it('deletes a university from the grouped list and the context menu', () => {
    const onDeleteUniversity = vi.fn();
    const second = { ...makeApp(), id: 'app-2', programName: 'Robotics' };
    render(
      <ApplicationList
        {...baseProps}
        onDeleteUniversity={onDeleteUniversity}
        groupByUniversity
        applications={[makeApp(), second]}
      />
    );

    expect(screen.getByText('2 programs · Not Started')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test University' }));
    expect(onDeleteUniversity).toHaveBeenCalledWith('Test University');

    fireEvent.contextMenu(screen.getAllByRole('article')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete university (2)' }));
    expect(onDeleteUniversity).toHaveBeenCalledTimes(2);
  });

  it('honors configured visible card fields', () => {
    render(
      <ApplicationList
        {...baseProps}
        applications={[makeApp()]}
        visibleColumns={['universityName', 'status']}
      />
    );

    expect(screen.getByText('Test University')).toBeInTheDocument();
    expect(screen.queryByText('Test Program')).not.toBeInTheDocument();
    expect(screen.queryByText('$75')).not.toBeInTheDocument();
  });

  it('renames and sets status for a university from the header and the context menu', () => {
    const onRenameUniversity = vi.fn();
    const onSetUniversityStatus = vi.fn();
    const second = { ...makeApp(), id: 'app-2', programName: 'Robotics' };
    render(
      <ApplicationList
        {...baseProps}
        groupByUniversity
        onRenameUniversity={onRenameUniversity}
        onSetUniversityStatus={onSetUniversityStatus}
        applications={[makeApp(), second]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Rename Test University' }));
    expect(onRenameUniversity).toHaveBeenCalledWith('Test University');

    fireEvent.click(screen.getByRole('button', { name: 'Set status for Test University' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Submitted' }));
    expect(onSetUniversityStatus).toHaveBeenCalledWith('Test University', ApplicationStatus.Submitted);

    fireEvent.contextMenu(screen.getAllByRole('article')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Rename university' }));
    expect(onRenameUniversity).toHaveBeenCalledTimes(2);

    fireEvent.contextMenu(screen.getAllByRole('article')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'University status (2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pursuing' }));
    expect(onSetUniversityStatus).toHaveBeenCalledWith('Test University', ApplicationStatus.Pursuing);
  });

  it('collapses a university group and restores it', () => {
    render(
      <ApplicationList
        {...baseProps}
        groupByUniversity
        applications={[makeApp(), { ...makeApp(), id: 'app-2', universityName: 'Other University', programName: 'Physics' }]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Test University' }));
    expect(screen.queryByText('Test Program')).not.toBeInTheDocument();
    expect(screen.getByText('Physics')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse universities' }));
    expect(screen.queryByText('Physics')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand universities' }));
    expect(screen.getByText('Test Program')).toBeInTheDocument();
    expect(screen.getByText('Physics')).toBeInTheDocument();
  });

  it('renders semantic article cards without nested interactive controls and isolates sibling button keyboard events', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onUpdate = vi.fn();
    const onDuplicate = vi.fn();

    render(
      <ApplicationList
        {...baseProps}
        onEdit={onEdit}
        onDelete={onDelete}
        onUpdate={onUpdate}
        onDuplicate={onDuplicate}
        applications={[makeApp()]}
      />
    );

    const card = screen.getByRole('article');
    expect(card).not.toHaveAttribute('role', 'button');
    expect(card).not.toHaveAttribute('tabindex');
    expect(card.querySelector('button button, [role="button"] button')).toBeNull();

    const primaryButton = screen.getByRole('button', { name: /Test University/i });
    expect(primaryButton.closest('h3')).not.toBeNull();
    expect(primaryButton).toHaveAttribute('type', 'button');

    // Enter and Space on primary button open edit modal
    primaryButton.focus();
    await user.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(onEdit).toHaveBeenCalledTimes(2);

    // Sibling action buttons do not bubble Enter, Space, or Delete to card edit/delete handlers
    const pinButton = screen.getByRole('button', { name: 'Pin application to top' });
    pinButton.focus();
    await user.keyboard('{Enter}');
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'app-1', isPinned: true }));
    expect(onEdit).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(pinButton, { key: 'Delete' });
    expect(onDelete).not.toHaveBeenCalled();

    const duplicateButton = screen.getByRole('button', { name: 'Duplicate application' });
    duplicateButton.focus();
    await user.keyboard(' ');
    expect(onDuplicate).toHaveBeenCalledWith('app-1');
    expect(onEdit).toHaveBeenCalledTimes(2);

    const deleteButton = screen.getByRole('button', { name: 'Delete application' });
    deleteButton.focus();
    await user.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledTimes(2);
  });

  it('toggles bulk selection and updates aria-pressed on the primary button in selection mode', async () => {
    const user = userEvent.setup();
    const onToggleSelection = vi.fn();
    const onEdit = vi.fn();
    const app = makeApp();

    const { rerender } = render(
      <ApplicationList
        {...baseProps}
        onEdit={onEdit}
        isSelectionMode
        selectedIds={new Set()}
        onToggleSelection={onToggleSelection}
        applications={[app]}
      />
    );

    const primaryButton = screen.getByRole('button', { name: /Test University/i });
    expect(primaryButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(primaryButton);
    expect(onToggleSelection).toHaveBeenCalledWith('app-1');
    expect(onEdit).not.toHaveBeenCalled();

    rerender(
      <ApplicationList
        {...baseProps}
        onEdit={onEdit}
        isSelectionMode
        selectedIds={new Set(['app-1'])}
        onToggleSelection={onToggleSelection}
        applications={[app]}
      />
    );

    expect(screen.getByRole('button', { name: /Test University/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('uses semantic article shells without nested interactive elements in virtualized mode', () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    try {
      const manyApps = Array.from({ length: 55 }, (_, i) =>
        makeApp({ id: `app-${i + 1}`, universityName: `University ${i + 1}`, programName: `Program ${i + 1}` })
      );

      render(<ApplicationList {...baseProps} applications={manyApps} />);

      const articles = screen.getAllByRole('article');
      expect(articles.length).toBeGreaterThan(0);
      for (const article of articles) {
        expect(article).not.toHaveAttribute('role', 'button');
        expect(article).not.toHaveAttribute('tabindex');
        expect(article.querySelector('button button, [role="button"] button')).toBeNull();
      }
      expect(screen.getByRole('button', { name: /^University 1,/i }).closest('h3')).not.toBeNull();
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});
