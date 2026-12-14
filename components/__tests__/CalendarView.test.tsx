import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CalendarView from '../CalendarView';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'EECS',
  programType: ProgramType.PhD,
  department: 'Electrical Engineering and Computer Science',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.InProgress,
  deadline: null,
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
  tags: [],
  customFields: {},
  ...overrides,
});

describe('CalendarView', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders a semantic HTML table labelled by the month heading with weekday column headers', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 15, 12, 0, 0)); // April 15, 2026 (5-week month)

    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'April 2026' });
    expect(table).toBeInTheDocument();

    const heading = screen.getByRole('heading', { level: 2, name: 'April 2026' });
    expect(heading.id).toBeTruthy();
    expect(table).toHaveAttribute('aria-labelledby', heading.id);

    const headers = within(table).getAllByRole('columnheader');
    expect(headers).toHaveLength(7);

    const expectedWeekdays = [
      ['Sun', 'Sunday'],
      ['Mon', 'Monday'],
      ['Tue', 'Tuesday'],
      ['Wed', 'Wednesday'],
      ['Thu', 'Thursday'],
      ['Fri', 'Friday'],
      ['Sat', 'Saturday'],
    ];

    headers.forEach((header, idx) => {
      const [abbr, full] = expectedWeekdays[idx];
      expect(header).toHaveAttribute('scope', 'col');
      expect(header).toHaveAttribute('abbr', full);
      expect(header).toHaveAccessibleName(full);
      expect(within(header).getByText(abbr)).toHaveAttribute('aria-hidden', 'true');
    });

    // 1 header row + 5 week rows = 6 rows, 35 day cells
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(within(table).getAllByRole('cell')).toHaveLength(35);
  });

  it('renders all 6 week rows (42 cells) for a 6-week month and 4 week rows (28 cells) for a 4-week month', () => {
    vi.useFakeTimers();
    // May 2026: May 1 is Friday, 31 days -> Apr 26 to Jun 6 = 42 days (6 weeks)
    vi.setSystemTime(new Date(2026, 4, 15, 12, 0, 0));

    const { unmount } = render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    const mayTable = screen.getByRole('table', { name: 'May 2026' });
    expect(within(mayTable).getAllByRole('row')).toHaveLength(7); // 1 header + 6 weeks
    expect(within(mayTable).getAllByRole('cell')).toHaveLength(42);
    unmount();

    // February 2026: Feb 1 is Sunday, 28 days -> Feb 1 to Feb 28 = 28 days (4 weeks)
    vi.setSystemTime(new Date(2026, 1, 10, 12, 0, 0));
    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    const febTable = screen.getByRole('table', { name: 'February 2026' });
    expect(within(febTable).getAllByRole('row')).toHaveLength(5); // 1 header + 4 weeks
    expect(within(febTable).getAllByRole('cell')).toHaveLength(28);
  });

  it('marks only today with aria-current="date" and omits aria-label on day cells', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 15, 12, 0, 0)); // April 15, 2026

    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    const table = screen.getByRole('table', { name: 'April 2026' });
    const cells = within(table).getAllByRole('cell');
    cells.forEach((cell) => {
      expect(cell).not.toHaveAttribute('aria-label');
    });

    const timeElements = table.querySelectorAll('time');
    expect(timeElements).toHaveLength(35);

    const currentTimes = Array.from(timeElements).filter(
      (el) => el.getAttribute('aria-current') === 'date'
    );
    expect(currentTimes).toHaveLength(1);
    expect(currentTimes[0]).toHaveAttribute('datetime', '2026-04-15');
    expect(currentTimes[0]).toHaveTextContent('Wednesday, April 15, 2026');
  });

  it('renders deadline and interview buttons with matching accessible names and invokes onEdit', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 15, 12, 0, 0)); // April 2026

    const onEdit = vi.fn();
    const deadlineApp = makeApp({
      id: 'app-deadline',
      universityName: 'Stanford University',
      deadline: '2026-04-20',
    });
    const interviewApp = makeApp({
      id: 'app-interview',
      universityName: 'MIT',
      facultyContacts: [
        {
          id: 'fc-1',
          name: 'Dr. Ada Lovelace',
          website: '',
          email: 'ada@mit.edu',
          researchArea: 'Algorithms',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: '2026-04-01',
          interviewDate: '2026-04-22',
        },
      ],
    });

    render(<CalendarView applications={[deadlineApp, interviewApp]} onEdit={onEdit} />);

    const deadlineButton = screen.getByRole('button', { name: 'Deadline: Stanford University' });
    const interviewButton = screen.getByRole('button', { name: 'Interview: Dr. Ada Lovelace (MIT)' });

    expect(deadlineButton).toHaveTextContent('Deadline: Stanford University');
    expect(interviewButton).toHaveTextContent('Interview: Dr. Ada Lovelace (MIT)');

    fireEvent.click(deadlineButton);
    expect(onEdit).toHaveBeenNthCalledWith(1, deadlineApp);

    fireEvent.click(interviewButton);
    expect(onEdit).toHaveBeenNthCalledWith(2, interviewApp);
  });

  it('supports navigating to previous, next, and current months', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 15, 12, 0, 0)); // April 2026

    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    expect(screen.getByRole('table', { name: 'April 2026' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('table', { name: 'May 2026' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'May 2026' })).getAllByRole('row')).toHaveLength(7);

    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('table', { name: 'March 2026' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('table', { name: 'April 2026' })).toBeInTheDocument();
  });
});
