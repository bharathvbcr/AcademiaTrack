import { render, renderHook, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import DashboardSummary from '../../components/DashboardSummary';
import { useDataValidation } from '../useDataValidation';
import { useAdvancedAnalytics } from '../useAdvancedAnalytics';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { TERMINAL_STATUSES } from '../../constants';

const formatDateOffset = (days: number): string => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const makeApp = (id: string, status: ApplicationStatus, deadline: string | null): Application => ({
  id,
  universityName: `University ${id}`,
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  status,
  department: 'CS',
  location: 'USA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline,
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
  facultyContacts: [],
  notes: '',
  reminders: [],
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  gre: { status: TestStatus.NotApplicable },
});

describe('Shared terminal status filtering', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('excludes all TERMINAL_STATUSES consistently in DashboardSummary, useDataValidation, and useAdvancedAnalytics', () => {
    const inThreeDays = formatDateOffset(3);
    const threeDaysAgo = formatDateOffset(-3);

    const upcomingApps: Application[] = [
      makeApp('active', ApplicationStatus.InProgress, inThreeDays),
      makeApp('submitted', ApplicationStatus.Submitted, inThreeDays),
      ...TERMINAL_STATUSES.map((status, idx) => makeApp(`closed-${idx}`, status, inThreeDays)),
    ];

    // 1. DashboardSummary: only the single active application counts in Deadlines (14 Days)
    render(<DashboardSummary applications={upcomingApps} viewMode="list" />);
    const deadlinesCard = screen.getByText('Deadlines (14 Days)').closest('div');
    expect(deadlinesCard).toHaveTextContent('1');

    // 2. useAdvancedAnalytics: only the single active application counts as urgent
    const { result: analyticsResult } = renderHook(() => useAdvancedAnalytics(upcomingApps));
    expect(analyticsResult.current.deadlineUrgency).toEqual({ urgent: 1, upcoming: 0 });

    // 3. useDataValidation: past deadlines only warn for non-submitted, non-terminal statuses
    const pastApps: Application[] = [
      makeApp('active-past', ApplicationStatus.InProgress, threeDaysAgo),
      makeApp('submitted-past', ApplicationStatus.Submitted, threeDaysAgo),
      ...TERMINAL_STATUSES.map((status, idx) => makeApp(`closed-past-${idx}`, status, threeDaysAgo)),
    ];
    const { result: validationResult } = renderHook(() => useDataValidation(pastApps));
    const results = validationResult.current.validateAll();
    const flaggedIds = results
      .filter(r => r.warnings.some(w => w.id === 'deadline-past-warning'))
      .map(r => r.applicationId);

    expect(flaggedIds).toEqual(['active-past']);
  });
});
