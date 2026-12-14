import React from 'react';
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

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'Stanford',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'Stanford, CA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.InProgress,
  deadline: '2026-05-15',
  preferredDeadline: null,
  decisionDeadline: undefined,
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
  ...overrides,
});

describe('CalendarView', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses auto-rows-fr so six-week months render all 42 cells without grid-rows-5 clipping', () => {
    vi.useFakeTimers();
    // May 2026 starts on Friday and has 31 days => spans 6 calendar weeks (42 cells)
    vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));

    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    const grid = screen.getByRole('grid', { name: 'Calendar' });
    expect(grid.className).toContain('auto-rows-fr');
    expect(grid.className).not.toContain('grid-rows-5');

    const cells = within(grid).getAllByRole('gridcell');
    expect(cells).toHaveLength(42);
    expect(screen.getByRole('gridcell', { name: 'Sunday, May 31, 2026' })).toBeInTheDocument();
  });

  it('renders out-of-month day numbers with muted text instead of text-[#f4f4f5]', () => {
    vi.useFakeTimers();
    // May 2026: April 30, 2026 is out-of-month; May 12, 2026 is in-month (not today)
    vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));

    render(<CalendarView applications={[]} onEdit={vi.fn()} />);

    const outOfMonthCell = screen.getByRole('gridcell', { name: 'Thursday, April 30, 2026' });
    const outOfMonthDayLabel = within(outOfMonthCell).getByText('30');
    expect(outOfMonthDayLabel.className).toContain('text-[#a1a1aa]');
    expect(outOfMonthDayLabel.className).not.toContain('text-[#f4f4f5]');

    const inMonthCell = screen.getByRole('gridcell', { name: 'Tuesday, May 12, 2026' });
    const inMonthDayLabel = within(inMonthCell).getByText('12');
    expect(inMonthDayLabel.className).toContain('text-[#f4f4f5]');
  });

  it('indexes deadline, preferredDeadline, decisionDeadline, interviews, and incomplete reminders with ISO normalization', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));

    const app = makeApplication({
      universityName: 'MIT',
      deadline: '2026-05-15T23:59:00.000Z',
      preferredDeadline: '2026-05-05',
      decisionDeadline: '2026-05-25T17:00:00Z',
      facultyContacts: [
        {
          id: 'fc-1',
          name: 'Dr. Hopper',
          website: '',
          email: 'hopper@mit.edu',
          researchArea: 'Systems',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: null,
          interviewDate: '2026-05-18T14:00:00.000Z',
        },
      ],
      reminders: [
        { id: 'rem-1', text: 'Submit SOP', date: '2026-05-12T09:00:00Z', completed: false },
        { id: 'rem-2', text: 'Completed task', date: '2026-05-13', completed: true },
        { id: 'rem-3', text: 'Missing date', date: '', completed: false },
        { id: 'rem-4', text: 'Null date', date: null as unknown as string, completed: false },
      ],
    });

    const onEdit = vi.fn();
    render(<CalendarView applications={[app]} onEdit={onEdit} />);

    const deadlineBtn = within(screen.getByRole('gridcell', { name: 'Friday, May 15, 2026' }))
      .getByRole('button', { name: 'Deadline: MIT' });
    expect(deadlineBtn).toBeInTheDocument();

    const preferredBtn = within(screen.getByRole('gridcell', { name: 'Tuesday, May 5, 2026' }))
      .getByRole('button', { name: 'Preferred Deadline: MIT' });
    expect(preferredBtn).toBeInTheDocument();

    const decisionBtn = within(screen.getByRole('gridcell', { name: 'Monday, May 25, 2026' }))
      .getByRole('button', { name: 'Decision Deadline: MIT' });
    expect(decisionBtn).toBeInTheDocument();

    const interviewBtn = within(screen.getByRole('gridcell', { name: 'Monday, May 18, 2026' }))
      .getByRole('button', { name: 'Interview: Dr. Hopper (MIT)' });
    expect(interviewBtn).toBeInTheDocument();

    const reminderBtn = within(screen.getByRole('gridcell', { name: 'Tuesday, May 12, 2026' }))
      .getByRole('button', { name: 'Reminder: Submit SOP (MIT)' });
    expect(reminderBtn).toBeInTheDocument();

    // Completed and empty/null-date reminders are excluded
    expect(screen.queryByText(/Completed task/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Missing date/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Null date/)).not.toBeInTheDocument();

    fireEvent.click(reminderBtn);
    expect(onEdit).toHaveBeenCalledWith(app);
  });
});
