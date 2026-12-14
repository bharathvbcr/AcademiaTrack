import { render, screen } from '@testing-library/react';
import { DragDropContext } from '@hello-pangea/dnd';
import { describe, expect, it, vi } from 'vitest';
import KanbanColumn from '../KanbanColumn';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (index: number): Application => ({
  id: `kanban-app-${index}`,
  universityName: `Kanban University ${index}`,
  programName: `Program ${index}`,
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
  tags: [],
  customFields: {},
});

const renderKanbanColumn = (applications: Application[]) =>
  render(
    <DragDropContext onDragEnd={vi.fn()}>
      <KanbanColumn
        status={ApplicationStatus.NotStarted}
        applications={applications}
        onEdit={vi.fn()}
        onUpdate={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    </DragDropContext>
  );

describe('KanbanColumn virtualization', () => {
  it('forwards absolute positioning styles and limits mounted DOM cards when exceeding 100 items', () => {
    const apps = Array.from({ length: 120 }, (_, idx) => makeApp(idx + 1));
    const { container } = renderKanbanColumn(apps);

    // Header badge shows full count
    expect(screen.getByText('120')).toBeInTheDocument();

    // VirtualizedList renders only the visible slice + overscan instead of all 120 cards
    const renderedHeadings = screen.getAllByText(/^Kanban University \d+$/);
    expect(renderedHeadings.length).toBeGreaterThan(0);
    expect(renderedHeadings.length).toBeLessThan(30);

    // Verify each rendered card wrapper receives position: absolute and distinct top offsets
    const wrappers = renderedHeadings.map((heading) => {
      const card = heading.closest('[data-rfd-draggable-id]');
      return card?.parentElement as HTMLElement | null;
    });

    const tops = wrappers.map((wrapper) => {
      expect(wrapper).not.toBeNull();
      expect(wrapper?.style.position).toBe('absolute');
      expect(wrapper?.style.height).toBe('120px');
      return wrapper?.style.top;
    });

    expect(tops[0]).toBe('0px');
    expect(tops[1]).toBe('136px');
    expect(tops[2]).toBe('272px');
    expect(new Set(tops).size).toBe(tops.length);

    // VirtualizedList scroll container should not force inline height: 100%
    const scrollContainer = container.querySelector('.h-\\[calc\\(100vh-300px\\)\\]') as HTMLElement | null;
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer?.style.height).toBe('');
  });

  it('renders all cards directly without virtualization when at or below 100 items', () => {
    const apps = Array.from({ length: 5 }, (_, idx) => makeApp(idx + 1));
    renderKanbanColumn(apps);

    const renderedHeadings = screen.getAllByText(/^Kanban University \d+$/);
    expect(renderedHeadings).toHaveLength(5);

    const firstCard = renderedHeadings[0].closest('[data-rfd-draggable-id]');
    expect((firstCard?.parentElement as HTMLElement | null)?.style.position).not.toBe('absolute');
  });
});
