import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ImportModal from '../ImportModal';
import Header from '../Header';
import ApplicationList from '../ApplicationList';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { PRESENTATION_JSON_ERROR } from '../../utils/importParser';

vi.mock('../AdvancedSearchBar', () => ({
  default: () => <div data-testid="advanced-search-bar" />,
}));

vi.mock('../Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const makeExistingApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'existing-1',
  universityName: 'MIT',
  programName: 'General',
  programType: ProgramType.PhD,
  department: '',
  location: '',
  isR1: false,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
  deadline: '2026-12-01',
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
  facultyContacts: [],
  notes: '',
  reminders: [],
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  gre: { status: TestStatus.NotApplicable },
  ...overrides,
});

describe('ImportModal wizard and entry points', () => {
  it('opens the import wizard from both Header More menu and EmptyState secondary action', () => {
    const onOpenImport = vi.fn();

    render(
      <>
        <Header
          onAddNew={vi.fn()}
          onAddFaculty={vi.fn()}
          defaultProgramType={ProgramType.PhD}
          onSetDefaultProgramType={vi.fn()}
          onExport={vi.fn()}
          onImport={onOpenImport}
          viewMode="list"
          onViewChange={vi.fn()}
          applications={[makeExistingApp()]}
          onSearch={vi.fn()}
        />
        <ApplicationList
          applications={[]}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdate={vi.fn()}
          onDuplicate={vi.fn()}
          onOpenImport={onOpenImport}
          hasActiveFilter={false}
        />
      </>
    );

    // Open from EmptyState
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(onOpenImport).toHaveBeenCalledTimes(1);

    // Open from Header More menu
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('button', { name: /Import Data/i }));
    expect(onOpenImport).toHaveBeenCalledTimes(2);
  });

  it('guides custom CSV with quoted multiline notes, Not Started status, and no Program column through mapping and duplicate resolution', () => {
    const onConfirmImport = vi.fn();
    const onClose = vi.fn();

    render(
      <ImportModal
        isOpen={true}
        onClose={onClose}
        existingApplications={[makeExistingApp()]}
        onConfirmImport={onConfirmImport}
      />
    );

    // Switch to Paste Text tab
    fireEvent.click(screen.getByRole('button', { name: 'Paste Text' }));

    const csv = [
      'School,Due,Status,Notes',
      'MIT,2026-12-01,Not Started,"Line 1\nLine 2"',
      'Stanford,2026-12-10,Interview,"Great advisor"',
    ].join('\n');

    fireEvent.change(screen.getByLabelText(/Paste CSV, TSV/i), { target: { value: csv } });
    fireEvent.click(screen.getByRole('button', { name: 'Parse Pasted Data' }));

    // Step 2: Column Mapping
    expect(screen.getByLabelText('Map column School')).toHaveValue('universityName');
    expect(screen.getByLabelText('Map column Due')).toHaveValue('deadline');
    expect(screen.getByLabelText('Map column Status')).toHaveValue('status');
    expect(screen.getByLabelText('Map column Notes')).toHaveValue('notes');

    // Proceed to Step 3: Preview & Confirm
    fireEvent.click(screen.getByRole('button', { name: /Next: Preview \(2\)/i }));

    // Duplicate detected (MIT + General matches existing MIT + General)
    expect(screen.getByText(/1 duplicate detected \(1 new\)/i)).toBeInTheDocument();

    // Select "Update existing"
    fireEvent.click(screen.getByRole('button', { name: /Update existing/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import 2 Applications/i }));

    expect(onConfirmImport).toHaveBeenCalledTimes(1);
    const payload = onConfirmImport.mock.calls[0][0];
    expect(payload.mode).toBe('merge');
    expect(payload.duplicateStrategy).toBe('update');
    expect(payload.applications).toHaveLength(2);
    expect(payload.applications[0].universityName).toBe('MIT');
    expect(payload.applications[0].programName).toBe('General');
    expect(payload.applications[0].status).toBe(ApplicationStatus.NotStarted);
    expect(payload.applications[0].notes).toBe('Line 1\nLine 2');
    expect(payload.applications[1].status).toBe(ApplicationStatus.Interview);
  });

  it('rejects presentation JSON exports and supports Merge/Replace for backup JSON', () => {
    const onConfirmImport = vi.fn();

    render(
      <ImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingApplications={[makeExistingApp()]}
        onConfirmImport={onConfirmImport}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Paste Text' }));
    const textarea = screen.getByLabelText(/Paste CSV, TSV/i);

    // Try presentation JSON first
    fireEvent.change(textarea, {
      target: { value: JSON.stringify([{ 'University Name': 'MIT', Status: 'Submitted' }]) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Parse Pasted Data' }));
    expect(screen.getByRole('alert')).toHaveTextContent(PRESENTATION_JSON_ERROR);

    // Now paste valid backup JSON
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify([
          { id: 'backup-1', universityName: 'CMU', programName: 'Robotics PhD', status: 'Accepted' },
        ]),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Parse Pasted Data' }));

    // Skips mapping and goes directly to preview with Replace all option
    fireEvent.click(screen.getByRole('button', { name: /Replace all/i }));
    fireEvent.click(screen.getByRole('button', { name: /Replace All \(1\)/i }));

    expect(onConfirmImport).toHaveBeenCalledTimes(1);
    const payload = onConfirmImport.mock.calls[0][0];
    expect(payload.mode).toBe('replace');
    expect(payload.sourceFormat).toBe('json');
    expect(payload.applications[0].universityName).toBe('CMU');
  });

  it('closes on Escape key press', () => {
    const onClose = vi.fn();

    render(
      <ImportModal
        isOpen={true}
        onClose={onClose}
        existingApplications={[]}
        onConfirmImport={vi.fn()}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
