import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ApplicationList from '../ApplicationList';
import { Application, ApplicationStatus, ApplicationFeeWaiverStatus, DocumentStatus, ProgramType, TestStatus } from '../../types';

const makeApp = (): Application => ({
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

    fireEvent.contextMenu(screen.getByRole('button', { name: /Application for Test University/i }));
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

    fireEvent.keyDown(screen.getByRole('button', { name: /Application for Test University/i }), { key: 'Delete' });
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

    fireEvent.contextMenu(screen.getAllByRole('button', { name: /Application for Test University/i })[0]);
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

    fireEvent.contextMenu(screen.getAllByRole('button', { name: /Application for Test University/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Rename university' }));
    expect(onRenameUniversity).toHaveBeenCalledTimes(2);

    fireEvent.contextMenu(screen.getAllByRole('button', { name: /Application for Test University/i })[0]);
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

  it('activates virtualization dynamically after mounting empty and respects the Disable button', () => {
    const apps = Array.from({ length: 100 }, (_, idx) => ({
      ...makeApp(),
      id: `app-${idx + 1}`,
      universityName: `University ${idx + 1}`,
      programName: `Program ${idx + 1}`,
    }));

    const { rerender, container } = render(
      <ApplicationList {...baseProps} applications={[]} />
    );
    expect(screen.getByText('No applications yet')).toBeInTheDocument();

    rerender(<ApplicationList {...baseProps} applications={apps} />);

    expect(screen.getByText('Virtual scrolling enabled (100 items)')).toBeInTheDocument();

    const virtualizedCards = screen.getAllByRole('button', { name: /Application for University/i });
    expect(virtualizedCards.length).toBeGreaterThan(0);
    expect(virtualizedCards.length).toBeLessThan(50);

    // Scroll container should rely on bounded Tailwind height classes rather than inline height: 100%
    const scrollContainer = container.querySelector('.h-\\[calc\\(100vh-200px\\)\\]') as HTMLElement | null;
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer?.style.height).toBe('');

    // Clicking Disable renders all 100 cards and keeps virtualization disabled on rerender
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Application for University/i })).toHaveLength(100);

    rerender(<ApplicationList {...baseProps} applications={apps.slice(0, 80)} />);
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Application for University/i })).toHaveLength(80);
  });

  it('re-enables virtualization when filters narrow to <= 50 items and later clear, and stays unvirtualized when grouped', () => {
    const apps = Array.from({ length: 60 }, (_, idx) => ({
      ...makeApp(),
      id: `app-${idx + 1}`,
      universityName: `University ${idx + 1}`,
      programName: `Program ${idx + 1}`,
    }));

    const { rerender } = render(<ApplicationList {...baseProps} applications={[]} />);

    rerender(<ApplicationList {...baseProps} applications={apps} />);
    expect(screen.getByText('Virtual scrolling enabled (60 items)')).toBeInTheDocument();

    // Narrow to <= 50 items
    rerender(<ApplicationList {...baseProps} applications={apps.slice(0, 10)} />);
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Application for University/i })).toHaveLength(10);

    // Clear filter back to > 50 items
    rerender(<ApplicationList {...baseProps} applications={apps} />);
    expect(screen.getByText('Virtual scrolling enabled (60 items)')).toBeInTheDocument();

    // Grouped by university stays unvirtualized
    rerender(<ApplicationList {...baseProps} groupByUniversity applications={apps} />);
    expect(screen.queryByText(/Virtual scrolling enabled/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Application for University/i })).toHaveLength(60);
  });

  it('clamps scroll offset when a scrolled virtualized list shrinks so rows do not render blank', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    try {
      const apps = Array.from({ length: 100 }, (_, idx) => ({
        ...makeApp(),
        id: `app-${idx + 1}`,
        universityName: `University ${idx + 1}`,
        programName: `Program ${idx + 1}`,
      }));

      const { rerender, container } = render(
        <ApplicationList {...baseProps} applications={apps} />
      );

      const scrollContainer = container.querySelector('.h-\\[calc\\(100vh-200px\\)\\]') as HTMLElement;
      expect(scrollContainer).not.toBeNull();

      // Scroll near the bottom of the 100-item grid
      Object.defineProperty(scrollContainer, 'scrollTop', { value: 12000, writable: true, configurable: true });
      fireEvent.scroll(scrollContainer);

      // Shrink list to 55 items (still virtualized, but total height is much smaller than 12000)
      rerender(<ApplicationList {...baseProps} applications={apps.slice(0, 55)} />);

      const renderedCards = screen.getAllByRole('button', { name: /Application for University/i });
      expect(renderedCards.length).toBeGreaterThan(0);
      expect(scrollContainer.scrollTop).toBeLessThan(12000);
    } finally {
      rafSpy.mockRestore();
    }
  });
});
