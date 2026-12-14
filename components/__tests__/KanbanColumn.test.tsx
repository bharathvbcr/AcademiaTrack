import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DragDropContext } from '@hello-pangea/dnd';
import KanbanColumn from '../KanbanColumn';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (idx: number): Application => ({
  id: `app-${idx}`,
  universityName: `University ${idx}`,
  programName: `Program ${idx}`,
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'City',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.InProgress,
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
  recommenders: [],
  reminders: [],
  notes: '',
  tags: [],
  customFields: {},
});

describe('KanbanColumn virtualization', () => {
  it('virtualizes columns above 100 cards and applies non-overlapping positioning styles', () => {
    const apps = Array.from({ length: 105 }, (_, i) => makeApp(i));

    const { container } = render(
      <DragDropContext onDragEnd={vi.fn()}>
        <KanbanColumn
          status={ApplicationStatus.InProgress}
          applications={apps}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </DragDropContext>
    );

    expect(screen.getByText('105')).toBeInTheDocument();

    const draggables = Array.from(container.querySelectorAll<HTMLElement>('[data-rfd-draggable-id]'));
    // Virtualized: renders only visible + overscan items, far fewer than 105
    expect(draggables.length).toBeGreaterThan(0);
    expect(draggables.length).toBeLessThan(105);

    const tops = new Set<string>();
    for (const card of draggables) {
      expect(card.style.position).toBe('absolute');
      expect(card.style.height).toBe('120px');
      expect(card.style.top).toMatch(/^\d+px$/);
      tops.add(card.style.top);
    }

    // Every rendered card has a unique top coordinate (no overlap)
    expect(tops.size).toBe(draggables.length);
  });

  it('renders standard non-virtualized list for 100 or fewer cards', () => {
    const apps = Array.from({ length: 3 }, (_, i) => makeApp(i));

    const { container } = render(
      <DragDropContext onDragEnd={vi.fn()}>
        <KanbanColumn
          status={ApplicationStatus.InProgress}
          applications={apps}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
        />
      </DragDropContext>
    );

    const draggables = Array.from(container.querySelectorAll<HTMLElement>('[data-rfd-draggable-id]'));
    expect(draggables).toHaveLength(3);
    expect(draggables[0].style.position).not.toBe('absolute');
  });
});
