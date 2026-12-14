import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TimelineView from '../TimelineView';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'EECS PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.InProgress,
  deadline: '2024-03-01',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2024',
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
  reminders: [],
  notes: '',
  ...overrides,
});

describe('TimelineView', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('offsets background month grid lines and Today marker by SIDEBAR_WIDTH (200px) with leap-year math', () => {
    vi.useFakeTimers();
    // Feb 15, 2024 is in a leap year (29 days in Feb 2024)
    vi.setSystemTime(new Date(2024, 1, 15, 12, 0, 0));

    // Deadline 2024-03-01 => timelineStart = 2023-11-01 (Nov 2023), timelineEnd = 2024-04-30 (Apr 2024)
    // Months: Nov 2023 (0), Dec 2023 (1), Jan 2024 (2), Feb 2024 (3), Mar 2024 (4), Apr 2024 (5) => 6 months
    const app = makeApplication({ deadline: '2024-03-01' });
    const { container } = render(<TimelineView applications={[app]} onEdit={vi.fn()} />);

    // Background grid lines should start at SIDEBAR_WIDTH + (index + 1) * MONTH_WIDTH = 200 + 120 = 320px
    const gridLines = container.querySelectorAll('.border-r.border-\\[\\#27272a\\].w-px');
    expect(gridLines).toHaveLength(6);
    expect((gridLines[0] as HTMLElement).style.left).toBe('320px');
    expect((gridLines[5] as HTMLElement).style.left).toBe('920px');

    // Today marker on Feb 15, 2024:
    // monthOffset = 3 (Nov -> Feb), dayFraction = (15 - 1) / 29 = 14/29
    // todayX = (3 + 14 / 29) * 120; left = 200 + todayX
    const expectedLeft = 200 + (3 + 14 / 29) * 120;
    const todayBadge = screen.getByText('Today');
    const todayLine = todayBadge.parentElement as HTMLElement;
    expect(parseFloat(todayLine.style.left)).toBeCloseTo(expectedLeft, 4);
  });

  it('uses 28 days for non-leap-year February in getXPosition', () => {
    vi.useFakeTimers();
    // Feb 15, 2025 is in a non-leap year (28 days in Feb 2025)
    vi.setSystemTime(new Date(2025, 1, 15, 0, 0, 0));

    const app = makeApplication({ deadline: '2025-03-01' });
    render(<TimelineView applications={[app]} onEdit={vi.fn()} />);

    // monthOffset = 3 (Nov 2024 -> Feb 2025), dayFraction = 14 / 28 = 0.5
    // left = 200 + 3.5 * 120 = 620px
    const todayLine = screen.getByText('Today').parentElement as HTMLElement;
    expect(parseFloat(todayLine.style.left)).toBeCloseTo(620, 4);
  });

  it('hides the Today marker when today falls before minDate or after totalMonths * MONTH_WIDTH', () => {
    vi.useFakeTimers();
    const app = makeApplication({ deadline: '2025-06-15' });
    // timelineStart = Feb 2025, timelineEnd = Jul 2025

    // Before range (Jan 2025)
    vi.setSystemTime(new Date(2025, 0, 10, 0, 0, 0));
    const { rerender } = render(<TimelineView applications={[app]} onEdit={vi.fn()} />);
    expect(screen.queryByText('Today')).not.toBeInTheDocument();

    // After range (Sep 2025)
    vi.setSystemTime(new Date(2025, 8, 10, 0, 0, 0));
    rerender(<TimelineView applications={[app]} onEdit={vi.fn()} />);
    expect(screen.queryByText('Today')).not.toBeInTheDocument();
  });

  it('calls onEdit when clicking a timeline bar', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 1, 15, 0, 0, 0));

    const app = makeApplication({ deadline: '2025-03-01' });
    const onEdit = vi.fn();
    render(<TimelineView applications={[app]} onEdit={onEdit} />);

    const bar = screen.getByTitle(/Deadline:/);
    fireEvent.click(bar);
    expect(onEdit).toHaveBeenCalledWith(app);
  });
});
