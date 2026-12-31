import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd';
import { describe, expect, it, vi } from 'vitest';
import KanbanCard from '../KanbanCard';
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
  universityName: 'Stanford University',
  programName: 'Computer Science PhD',
  programType: ProgramType.PhD,
  department: 'Computer Science',
  location: 'Stanford, CA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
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
  recommenders: [],
  reminders: [],
  notes: '',
  tags: ['reach'],
  customFields: {},
  ...overrides,
});

const renderInBoard = (
  app: Application,
  handlers: {
    onEdit?: (a: Application) => void;
    onUpdate?: (a: Application) => void;
    onDuplicate?: (id: string) => void;
    onDelete?: (id: string) => void;
    onDragEnd?: (result: DropResult) => void;
  } = {}
) => {
  const onEdit = handlers.onEdit ?? vi.fn();
  const onUpdate = handlers.onUpdate ?? vi.fn();
  const onDuplicate = handlers.onDuplicate ?? vi.fn();
  const onDelete = handlers.onDelete ?? vi.fn();
  const onDragEnd = handlers.onDragEnd ?? vi.fn();

  return render(
    <DragDropContext onDragEnd={onDragEnd}>
      <Droppable droppableId={ApplicationStatus.NotStarted}>
        {(provided) => (
          <div ref={provided.innerRef} {...provided.droppableProps}>
            <KanbanCard
              application={app}
              index={0}
              onEdit={onEdit}
              onUpdate={onUpdate}
              onDuplicate={onDuplicate}
              onDelete={onDelete}
            />
            {provided.placeholder}
          </div>
        )}
      </Droppable>
      <Droppable droppableId={ApplicationStatus.Pursuing}>
        {(provided) => (
          <div ref={provided.innerRef} {...provided.droppableProps}>
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </DragDropContext>
  );
};

describe('KanbanCard accessibility and interactions', () => {
  it('renders a semantic article shell with a stretched heading button and no nested interactive controls', () => {
    renderInBoard(makeApp());

    const card = screen.getByRole('article');
    expect(card).not.toHaveAttribute('role', 'button');
    expect(card).not.toHaveAttribute('tabindex');
    expect(card.querySelector('button button, [role="button"] button')).toBeNull();

    const primaryButton = screen.getByRole('button', { name: /^Stanford University/i });
    expect(primaryButton.closest('h4')).not.toBeNull();
    expect(primaryButton).toHaveAttribute('type', 'button');

    const deleteButton = screen.getByRole('button', { name: 'Delete Stanford University' });
    const duplicateButton = screen.getByRole('button', { name: 'Duplicate application' });
    const pinButton = screen.getByRole('button', { name: 'Pin to top' });
    const dragHandle = screen.getByRole('button', { name: 'Drag Stanford University' });

    expect(deleteButton).toHaveAttribute('type', 'button');
    expect(duplicateButton).toHaveAttribute('type', 'button');
    expect(pinButton).toHaveAttribute('type', 'button');
    expect(dragHandle).toHaveAttribute('type', 'button');
    expect(dragHandle).toHaveAttribute('data-rfd-drag-handle-draggable-id', 'app-1');
  });

  it('opens edit on primary button click and keyboard Enter/Space without firing on sibling actions', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onUpdate = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();

    renderInBoard(makeApp(), { onEdit, onUpdate, onDuplicate, onDelete });

    const primaryButton = screen.getByRole('button', { name: /^Stanford University/i });
    primaryButton.focus();
    await user.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(onEdit).toHaveBeenCalledTimes(2);

    // Sibling action buttons only trigger their own handlers
    const pinButton = screen.getByRole('button', { name: 'Pin to top' });
    pinButton.focus();
    await user.keyboard('{Enter}');
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'app-1', isPinned: true }));
    expect(onEdit).toHaveBeenCalledTimes(2);

    const duplicateButton = screen.getByRole('button', { name: 'Duplicate application' });
    duplicateButton.focus();
    await user.keyboard(' ');
    expect(onDuplicate).toHaveBeenCalledWith('app-1');
    expect(onEdit).toHaveBeenCalledTimes(2);

    const deleteButton = screen.getByRole('button', { name: 'Delete Stanford University' });
    deleteButton.focus();
    await user.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledWith('app-1');
    expect(onEdit).toHaveBeenCalledTimes(2);
  });

  it('supports keyboard lift and drop on the dedicated drag handle without opening edit', async () => {
    const onEdit = vi.fn();
    const onDragEnd = vi.fn();

    renderInBoard(makeApp(), { onEdit, onDragEnd });

    const dragHandle = screen.getByRole('button', { name: 'Drag Stanford University' });
    dragHandle.focus();

    // Lift with Space on the drag handle, then drop with Space
    fireEvent.keyDown(dragHandle, { key: ' ', code: 'Space', keyCode: 32 });
    fireEvent.keyDown(dragHandle, { key: ' ', code: 'Space', keyCode: 32 });

    await waitFor(() => {
      expect(onDragEnd).toHaveBeenCalledTimes(1);
    });
    expect(onDragEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        draggableId: 'app-1',
        source: expect.objectContaining({ droppableId: ApplicationStatus.NotStarted, index: 0 }),
      }),
      expect.anything()
    );
    expect(onEdit).not.toHaveBeenCalled();
  });
});
