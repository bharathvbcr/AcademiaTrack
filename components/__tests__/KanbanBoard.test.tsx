import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import KanbanBoard from '../KanbanBoard';
import KanbanColumn from '../KanbanColumn';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { DragDropContext } from '@hello-pangea/dnd';

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'Stanford University',
  programName: 'Computer Science PhD',
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'Stanford, CA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.NotStarted,
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
  applicationFee: 125,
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
  tags: ['Reach'],
  ...overrides,
});

describe('KanbanBoard', () => {
  it('re-renders when a card moves between two already-populated columns', () => {
    const app1 = makeApplication({ id: 'app-1', universityName: 'MIT', status: ApplicationStatus.NotStarted });
    const app2 = makeApplication({ id: 'app-2', universityName: 'Stanford', status: ApplicationStatus.NotStarted });
    const app3 = makeApplication({ id: 'app-3', universityName: 'CMU', status: ApplicationStatus.InProgress });

    const onDragEnd = vi.fn();
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();

    const { rerender } = render(
      <KanbanBoard
        applications={[app1, app2, app3]}
        onDragEnd={onDragEnd}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
      />
    );

    const notStartedHeader = screen.getByRole('heading', { name: 'Not Started' }).closest('div')!;
    const inProgressHeader = screen.getByRole('heading', { name: 'In Progress' }).closest('div')!;
    expect(within(notStartedHeader).getByText('2')).toBeInTheDocument();
    expect(within(inProgressHeader).getByText('1')).toBeInTheDocument();

    // Move app2 from Not Started to In Progress: total length (3) and unique status count (2) are unchanged
    const movedApp2 = { ...app2, status: ApplicationStatus.InProgress };
    rerender(
      <KanbanBoard
        applications={[app1, movedApp2, app3]}
        onDragEnd={onDragEnd}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
      />
    );

    expect(within(notStartedHeader).getByText('1')).toBeInTheDocument();
    expect(within(inProgressHeader).getByText('2')).toBeInTheDocument();
  });

  it('re-renders when a card universityName, programName, or tags are edited', () => {
    const app1 = makeApplication({
      id: 'app-1',
      universityName: 'Original University',
      programName: 'Original Program',
      tags: ['Dream'],
      status: ApplicationStatus.NotStarted,
    });

    const { rerender } = render(
      <KanbanBoard
        applications={[app1]}
        onDragEnd={vi.fn()}
        onEdit={vi.fn()}
        onDuplicate={vi.fn()}
      />
    );

    expect(screen.getByText('Original University')).toBeInTheDocument();
    expect(screen.getByText('Original Program')).toBeInTheDocument();
    expect(screen.getByTitle('Dream')).toBeInTheDocument();

    const updatedApp1 = {
      ...app1,
      universityName: 'Updated University',
      programName: 'Updated Program',
      tags: ['Safety', 'Funded'],
    };

    rerender(
      <KanbanBoard
        applications={[updatedApp1]}
        onDragEnd={vi.fn()}
        onEdit={vi.fn()}
        onDuplicate={vi.fn()}
      />
    );

    expect(screen.queryByText('Original University')).not.toBeInTheDocument();
    expect(screen.getByText('Updated University')).toBeInTheDocument();
    expect(screen.getByText('Updated Program')).toBeInTheDocument();
    expect(screen.getByTitle('Safety, Funded')).toBeInTheDocument();
  });

  it('re-renders KanbanColumn when statusConfig fields or callback props change', () => {
    const app1 = makeApplication({ id: 'app-1', universityName: 'Berkeley' });
    const firstEdit = vi.fn();
    const secondEdit = vi.fn();

    const { rerender } = render(
      <DragDropContext onDragEnd={vi.fn()}>
        <KanbanColumn
          status={ApplicationStatus.NotStarted}
          applications={[app1]}
          onEdit={firstEdit}
          onDuplicate={vi.fn()}
          statusConfig={{
            id: ApplicationStatus.NotStarted,
            name: 'Backlog',
            status: ApplicationStatus.NotStarted,
            color: 'bg-zinc-500',
            order: 0,
            isCustom: false,
          }}
        />
      </DragDropContext>
    );

    expect(screen.getByRole('heading', { name: 'Backlog' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Berkeley'));
    expect(firstEdit).toHaveBeenCalledTimes(1);

    rerender(
      <DragDropContext onDragEnd={vi.fn()}>
        <KanbanColumn
          status={ApplicationStatus.NotStarted}
          applications={[app1]}
          onEdit={secondEdit}
          onDuplicate={vi.fn()}
          statusConfig={{
            id: ApplicationStatus.NotStarted,
            name: 'To Apply',
            status: ApplicationStatus.NotStarted,
            color: 'bg-blue-500',
            order: 0,
            isCustom: false,
          }}
        />
      </DragDropContext>
    );

    expect(screen.getByRole('heading', { name: 'To Apply' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Berkeley'));
    expect(secondEdit).toHaveBeenCalledTimes(1);
    expect(firstEdit).toHaveBeenCalledTimes(1);
  });
});
