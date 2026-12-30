import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusRegistryProvider, useStatusRegistryContext, NEUTRAL_STATUS_COLOR, ORPHANED_CUSTOM_STATUS_LABEL } from '../../contexts/StatusRegistryContext';
import StatusBadge from '../StatusBadge';
import KanbanBoard from '../KanbanBoard';
import KanbanConfigModal from '../KanbanConfigModal';
import SubmissionDetailsSection from '../SubmissionDetailsSection';
import BulkActionsBar from '../BulkActionsBar';
import ApplicationList from '../ApplicationList';
import ApplicationModal from '../ApplicationModal';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'EECS PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.NotStarted,
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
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
  customFields: {},
  ...overrides,
});

describe('Unified custom status registry and Kanban board fixes', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('synchronizes custom status creation, renaming, reordering, and deletion immediately across KanbanConfigModal, KanbanBoard, StatusBadge, SubmissionDetailsSection, BulkActionsBar, and ApplicationList', async () => {
    const customColor = 'bg-purple-500/20 text-purple-200 border-purple-500/30';
    let createdCustomId = '';

    const Harness: React.FC = () => {
      const { addCustomStatus, updateStatus, deleteStatus, reorderStatuses, statuses } = useStatusRegistryContext();
      const [app, setApp] = React.useState<Application>(() => makeApp());

      return (
        <div>
          <button
            type="button"
            onClick={() => {
              createdCustomId = addCustomStatus('Faculty Review', customColor);
              setApp(prev => ({ ...prev, status: createdCustomId as ApplicationStatus }));
            }}
          >
            Create And Assign Custom
          </button>
          <button
            type="button"
            onClick={() => updateStatus(createdCustomId, { name: 'Committee Review' })}
          >
            Rename Custom
          </button>
          <button
            type="button"
            onClick={() => {
              const ids = statuses.map(s => s.id);
              const customIdx = ids.indexOf(createdCustomId);
              if (customIdx > 0) {
                const reordered = [ids[customIdx], ...ids.filter(id => id !== createdCustomId)];
                reorderStatuses(reordered);
              }
            }}
          >
            Move Custom First
          </button>
          <button
            type="button"
            onClick={() => deleteStatus(createdCustomId)}
          >
            Delete Custom
          </button>

          <div data-testid="badge-wrapper">
            <StatusBadge status={app.status} />
          </div>

          <div data-testid="submission-wrapper">
            <SubmissionDetailsSection
              appData={app}
              handleChange={vi.fn()}
              handleNumericChange={vi.fn()}
            />
          </div>

          <div data-testid="bulk-wrapper">
            <BulkActionsBar
              selectedCount={1}
              totalCount={1}
              onSelectAll={vi.fn()}
              onClearSelection={vi.fn()}
              onBulkStatusChange={vi.fn()}
              onBulkDelete={vi.fn()}
              onBulkCompare={vi.fn()}
              onExitSelectionMode={vi.fn()}
            />
          </div>

          <div data-testid="list-wrapper">
            <ApplicationList
              applications={[app]}
              groupByUniversity
              onEdit={vi.fn()}
              onDelete={vi.fn()}
              onUpdate={vi.fn()}
              onDuplicate={vi.fn()}
              onSetUniversityStatus={vi.fn()}
              hasActiveFilter={false}
            />
          </div>

          <div data-testid="kanban-wrapper">
            <KanbanBoard
              applications={[app]}
              onDragEnd={vi.fn()}
              onEdit={vi.fn()}
              onDuplicate={vi.fn()}
            />
          </div>
        </div>
      );
    };

    render(
      <StatusRegistryProvider>
        <Harness />
      </StatusRegistryProvider>
    );

    // 1. Create and assign custom status
    fireEvent.click(screen.getByRole('button', { name: 'Create And Assign Custom' }));

    await waitFor(() => {
      const badge = within(screen.getByTestId('badge-wrapper')).getByText('Faculty Review');
      expect(badge).toBeInTheDocument();
      expect(badge.className).toContain('bg-purple-500/20');
    });

    // No raw UUID leaked
    expect(screen.queryByText(createdCustomId)).not.toBeInTheDocument();

    // SubmissionDetailsSection includes the custom status and keeps it selected
    const statusSelect = within(screen.getByTestId('submission-wrapper')).getByLabelText('Application Status') as HTMLSelectElement;
    expect(statusSelect.value).toBe(createdCustomId);
    expect(within(statusSelect).getByRole('option', { name: 'Faculty Review' })).toBeInTheDocument();

    // University group header in ApplicationList shows the custom label
    expect(within(screen.getByTestId('list-wrapper')).getByText('1 program · Faculty Review')).toBeInTheDocument();

    // University status menu includes the custom status
    fireEvent.click(within(screen.getByTestId('list-wrapper')).getByRole('button', { name: 'Set status for MIT' }));
    expect(within(screen.getByTestId('list-wrapper')).getByRole('menuitem', { name: 'Faculty Review' })).toBeInTheDocument();

    // BulkActionsBar includes the custom status
    fireEvent.click(within(screen.getByTestId('bulk-wrapper')).getByRole('button', { name: /Change Status/i }));
    expect(within(screen.getByTestId('bulk-wrapper')).getByRole('button', { name: 'Faculty Review' })).toBeInTheDocument();

    // KanbanBoard immediately shows the new column
    expect(within(screen.getByTestId('kanban-wrapper')).getByRole('heading', { name: 'Faculty Review' })).toBeInTheDocument();

    // 2. Rename custom status -> updates everywhere immediately
    fireEvent.click(screen.getByRole('button', { name: 'Rename Custom' }));
    await waitFor(() => {
      expect(within(screen.getByTestId('badge-wrapper')).getByText('Committee Review')).toBeInTheDocument();
      expect(within(screen.getByTestId('kanban-wrapper')).getByRole('heading', { name: 'Committee Review' })).toBeInTheDocument();
      expect(within(screen.getByTestId('list-wrapper')).getByText('1 program · Committee Review')).toBeInTheDocument();
    });

    // 3. Reorder custom status to first column -> KanbanBoard reflects new order without mutating state
    fireEvent.click(screen.getByRole('button', { name: 'Move Custom First' }));
    await waitFor(() => {
      const headings = within(screen.getByTestId('kanban-wrapper')).getAllByRole('heading', { level: 3 });
      expect(headings[0]).toHaveTextContent('Committee Review');
    });

    // 4. Delete custom status -> removed from selectable lists, shows readable fallback and neutral style
    fireEvent.click(screen.getByRole('button', { name: 'Delete Custom' }));
    await waitFor(() => {
      const fallbackBadge = within(screen.getByTestId('badge-wrapper')).getByText(ORPHANED_CUSTOM_STATUS_LABEL);
      expect(fallbackBadge).toBeInTheDocument();
      expect(fallbackBadge.className).toContain(NEUTRAL_STATUS_COLOR);
      expect(screen.queryByText(createdCustomId)).not.toBeInTheDocument();
      expect(within(screen.getByTestId('kanban-wrapper')).queryByRole('heading', { name: 'Committee Review' })).not.toBeInTheDocument();
    });
  });

  it('syncs KanbanConfigModal additions directly to KanbanBoard without reload', async () => {
    render(
      <StatusRegistryProvider>
        <KanbanConfigModal isOpen={true} onClose={vi.fn()} />
        <KanbanBoard
          applications={[]}
          onDragEnd={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </StatusRegistryProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Add Custom Status/i }));
    fireEvent.change(screen.getByLabelText('New status name'), { target: { value: 'Department Review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Department Review' })).toBeInTheDocument();
    });
  });

  it('renders KanbanBoard in a single horizontal scrollable row and re-renders immediately on drag between populated columns and card edits', () => {
    const appA = makeApp({ id: 'a', universityName: 'Stanford', programName: 'CS PhD', status: ApplicationStatus.NotStarted });
    const appB = makeApp({ id: 'b', universityName: 'Harvard', programName: 'AI PhD', status: ApplicationStatus.Submitted });

    const { container, rerender } = render(
      <StatusRegistryProvider>
        <KanbanBoard
          applications={[appA, appB]}
          onDragEnd={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </StatusRegistryProvider>
    );

    const track = container.querySelector('.flex-nowrap.overflow-x-auto');
    expect(track).not.toBeNull();
    expect(container.querySelector('.flex-wrap')).toBeNull();

    // Move appA from NotStarted to Submitted (both columns already had apps or status count doesn't change when another stays)
    const appC = makeApp({ id: 'c', universityName: 'CMU', programName: 'ML PhD', status: ApplicationStatus.NotStarted });
    rerender(
      <StatusRegistryProvider>
        <KanbanBoard
          applications={[appA, appB, appC]}
          onDragEnd={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </StatusRegistryProvider>
    );

    // Drag appA into Submitted while NotStarted still has appC (distinct status count = 2 before and after, length = 3 before and after!)
    const movedAppA = { ...appA, status: ApplicationStatus.Submitted };
    rerender(
      <StatusRegistryProvider>
        <KanbanBoard
          applications={[movedAppA, appB, appC]}
          onDragEnd={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </StatusRegistryProvider>
    );

    // Submitted column should now show count 2, Not Started count 1
    const submittedHeading = screen.getByRole('heading', { name: 'Submitted' });
    expect(submittedHeading.parentElement).toHaveTextContent('2');
    const notStartedHeading = screen.getByRole('heading', { name: 'Not Started' });
    expect(notStartedHeading.parentElement).toHaveTextContent('1');

    // Edit card title and program name -> must update immediately on KanbanBoard
    const editedAppA = { ...movedAppA, universityName: 'Stanford University (Updated)', programName: 'Systems PhD' };
    rerender(
      <StatusRegistryProvider>
        <KanbanBoard
          applications={[editedAppA, appB, appC]}
          onDragEnd={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </StatusRegistryProvider>
    );

    expect(screen.getByText('Stanford University (Updated)')).toBeInTheDocument();
    expect(screen.getByText('Systems PhD')).toBeInTheDocument();
  });

  it('preselects the column status when clicking + Add application in any KanbanColumn', async () => {
    const AddFlowHarness: React.FC = () => {
      const { addCustomStatus } = useStatusRegistryContext();
      const [modalOpen, setModalOpen] = React.useState(false);
      const [initialStatus, setInitialStatus] = React.useState<ApplicationStatus | string | undefined>(undefined);
      const [apps, setApps] = React.useState<Application[]>([]);

      return (
        <div>
          <button
            type="button"
            onClick={() => addCustomStatus('Faculty Review', 'bg-blue-500/20 text-blue-200 border-blue-500/30')}
          >
            Add Faculty Review
          </button>
          <KanbanBoard
            applications={apps}
            onDragEnd={vi.fn()}
            onEdit={vi.fn()}
            onDuplicate={vi.fn()}
            onAddApplication={(status) => {
              setInitialStatus(status);
              setModalOpen(true);
            }}
          />
          <ApplicationModal
            isOpen={modalOpen}
            onClose={() => {
              setModalOpen(false);
              setInitialStatus(undefined);
            }}
            initialStatus={initialStatus}
            onSave={(newApp) => {
              setApps(prev => [...prev, { ...newApp, id: `app-${prev.length + 1}` }]);
            }}
            applications={apps}
          />
        </div>
      );
    };

    render(
      <StatusRegistryProvider>
        <AddFlowHarness />
      </StatusRegistryProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add Faculty Review' }));

    const addToCustomBtn = screen.getByRole('button', { name: 'Add application to Faculty Review' });
    fireEvent.click(addToCustomBtn);

    const statusSelect = await screen.findByLabelText('Application Status') as HTMLSelectElement;
    expect(statusSelect.options[statusSelect.selectedIndex].text).toBe('Faculty Review');

    // Fill required fields and submit to verify the new card lands in the custom column
    fireEvent.change(screen.getByLabelText(/University Name/i), { target: { value: 'Caltech' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save application' }));

    await waitFor(() => {
      expect(screen.getByText('Caltech')).toBeInTheDocument();
      const customHeading = screen.getByRole('heading', { name: 'Faculty Review' });
      expect(customHeading.parentElement).toHaveTextContent('1');
    });
  });
});
