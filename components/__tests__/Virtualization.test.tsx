import { fireEvent, render, screen } from '@testing-library/react';
import { DragDropContext } from '@hello-pangea/dnd';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ApplicationList from '../ApplicationList';
import KanbanColumn from '../KanbanColumn';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const makeApps = (count: number): Application[] =>
  Array.from({ length: count }, (_, idx) => ({
    id: `app-${idx + 1}`,
    universityName: `University ${idx + 1}`,
    programName: `Program ${idx + 1}`,
    programType: ProgramType.PhD,
    department: 'Computer Science',
    location: 'Boston, MA',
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
  }));

describe('Virtualization fixes', () => {
  it('auto-enables VirtualizedList in ApplicationList when items exceed 50 after mount and keeps Disable toggle', () => {
    const baseProps = {
      onEdit: vi.fn(),
      onDelete: vi.fn(),
      onUpdate: vi.fn(),
      onDuplicate: vi.fn(),
      hasActiveFilter: false,
    };

    // Start with 10 items (below threshold)
    const { rerender } = render(<ApplicationList {...baseProps} applications={makeApps(10)} />);
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();

    // Async load grows list past 50 items -> virtualization enables automatically
    rerender(<ApplicationList {...baseProps} applications={makeApps(60)} />);
    expect(screen.getByText('Virtual scrolling enabled (60 items)')).toBeInTheDocument();

    // Manual Disable toggle turns off virtual scrolling
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();
  });

  it('applies VirtualizedList positioning style prop to every virtualized card in KanbanColumn (>100 items)', () => {
    const apps = makeApps(110);

    const { container } = render(
      <DragDropContext onDragEnd={vi.fn()}>
        <KanbanColumn
          status={ApplicationStatus.NotStarted}
          applications={apps}
          onEdit={vi.fn()}
          onUpdate={vi.fn()}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
        />
      </DragDropContext>
    );

    // Virtualized column renders only a window of cards, not all 110
    const renderedCards = container.querySelectorAll('[data-rfd-draggable-id]');
    expect(renderedCards.length).toBeGreaterThan(0);
    expect(renderedCards.length).toBeLessThan(110);

    // Every rendered virtualized card receives absolute positioning and top/height styles
    renderedCards.forEach((card, index) => {
      const el = card as HTMLElement;
      expect(el.style.position).toBe('absolute');
      expect(el.style.height).toBe('108px');
      expect(el.style.top).toBe(`${index * (108 + 12)}px`);
    });
  });
});
