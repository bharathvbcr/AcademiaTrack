import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_VALIDATION_RULES,
  useDataValidation,
} from '../useDataValidation';
import * as dateUtils from '../../utils/dateUtils';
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
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  status: ApplicationStatus.InProgress,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline: '2099-12-15',
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'https://gradadmissions.mit.edu/apply',
  documents: {
    cv: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
    statementOfPurpose: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
    transcripts: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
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
  ...overrides,
});

describe('useDataValidation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps defaultRules, callbacks, and memoized outputs referentially stable across re-renders with the same applications', () => {
    const apps = [
      makeApplication({ id: 'app-1' }),
      makeApplication({ id: 'app-2', universityName: 'Stanford', programName: 'AI PhD' }),
    ];

    const { result, rerender } = renderHook(
      ({ applications }) => useDataValidation(applications),
      { initialProps: { applications: apps } }
    );

    const first = result.current;
    expect(first.defaultRules).toBe(DEFAULT_VALIDATION_RULES);

    rerender({ applications: apps });

    const second = result.current;
    expect(second.defaultRules).toBe(first.defaultRules);
    expect(second.validateApplication).toBe(first.validateApplication);
    expect(second.validateAll).toBe(first.validateAll);
    expect(second.detectDuplicates).toBe(first.detectDuplicates);
    expect(second.getCompletenessStats).toBe(first.getCompletenessStats);
    expect(second.validationResults).toBe(first.validationResults);
    expect(second.duplicates).toBe(first.duplicates);
    expect(second.completenessStats).toBe(first.completenessStats);
  });

  it('runs each validation rule once per application instead of twice and skips re-running on same-reference re-renders', () => {
    const getDaysUntilSpy = vi.spyOn(dateUtils, 'getDaysUntil');
    const apps = [
      makeApplication({ id: 'app-1', deadline: '2020-01-01' }),
      makeApplication({ id: 'app-2', universityName: 'Stanford', deadline: '2099-06-01' }),
      makeApplication({ id: 'app-3', universityName: 'CMU', deadline: '2021-05-01' }),
    ];

    const { rerender } = renderHook(
      ({ applications }) => useDataValidation(applications),
      { initialProps: { applications: apps } }
    );

    // Exactly 1 call per non-submitted application with a deadline (never 2 * N).
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);

    rerender({ applications: apps });
    rerender({ applications: apps });

    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);
  });

  it('computes accurate validation results, completeness stats, and duplicate groups', () => {
    const apps = [
      // Missing universityName (error) + missing department (75% complete -> incomplete)
      makeApplication({
        id: 'app-1',
        universityName: '',
        department: '',
        deadline: '2099-12-01',
      }),
      // Past deadline + invalid URL + negative fee (warnings), 100% complete
      makeApplication({
        id: 'app-2',
        universityName: 'Stanford',
        programName: 'CS PhD',
        deadline: '2020-01-01',
        portalLink: 'not-a-valid-url',
        applicationFee: -10,
      }),
      // Duplicate of app-2 (case-insensitive)
      makeApplication({
        id: 'app-3',
        universityName: 'stanford',
        programName: 'cs phd',
        deadline: '2099-12-01',
      }),
      // Submitted with unsubmitted required document (error), 100% complete
      makeApplication({
        id: 'app-4',
        universityName: 'CMU',
        programName: 'ML PhD',
        status: ApplicationStatus.Submitted,
        documents: {
          ...makeApplication().documents,
          cv: { required: true, status: DocumentStatus.Drafting, submitted: null },
        },
      }),
    ];

    const { result } = renderHook(() => useDataValidation(apps));

    expect(result.current.validationResults).toHaveLength(4);
    expect(result.current.validationResults[0].errors.map(e => e.id)).toEqual(['university-name-required']);
    expect(result.current.validationResults[0].completeness).toBe(50);
    expect(result.current.validationResults[1].warnings.map(w => w.id)).toEqual([
      'deadline-past-warning',
      'portal-link-format',
      'fee-positive',
    ]);
    expect(result.current.validationResults[3].errors.map(e => e.id)).toEqual(['submitted-docs-required']);

    expect(result.current.duplicates).toHaveLength(1);
    expect(result.current.duplicates[0].map(a => a.id)).toEqual(['app-2', 'app-3']);

    expect(result.current.completenessStats).toEqual({
      averageCompleteness: 88, // (50 + 100 + 100 + 100) / 4 = 87.5 -> 88
      incompleteCount: 1,
      errorCount: 2,
      warningCount: 1,
      totalApplications: 4,
    });
  });

  it('supports getCompletenessStats() with no arguments and with precomputed results', () => {
    const getDaysUntilSpy = vi.spyOn(dateUtils, 'getDaysUntil');
    const apps = [
      makeApplication({ id: 'app-1', deadline: '2020-01-01' }),
      makeApplication({ id: 'app-2', universityName: 'Berkeley', deadline: '2099-12-01' }),
    ];

    const { result } = renderHook(() => useDataValidation(apps));
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(2);

    // Passing precomputedResults must not trigger another validateAll() pass.
    const statsFromPrecomputed = result.current.getCompletenessStats(result.current.validationResults);
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(2);
    expect(statsFromPrecomputed).toEqual(result.current.completenessStats);

    // Omitting precomputedResults falls back to validateAll() for fresh stats.
    const statsFresh = result.current.getCompletenessStats();
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(4);
    expect(statsFresh).toEqual(result.current.completenessStats);
  });

  it('handles empty applications arrays and recomputes when applications change immutably', () => {
    const { result, rerender } = renderHook(
      ({ applications }) => useDataValidation(applications),
      { initialProps: { applications: [] as Application[] } }
    );

    expect(result.current.validationResults).toEqual([]);
    expect(result.current.duplicates).toEqual([]);
    expect(result.current.completenessStats).toEqual({
      averageCompleteness: 0,
      incompleteCount: 0,
      errorCount: 0,
      warningCount: 0,
      totalApplications: 0,
    });

    const updatedApps = [makeApplication({ id: 'app-new', universityName: '', department: '' })];
    rerender({ applications: updatedApps });

    expect(result.current.validationResults).toHaveLength(1);
    expect(result.current.completenessStats).toEqual({
      averageCompleteness: 50,
      incompleteCount: 1,
      errorCount: 1,
      warningCount: 0,
      totalApplications: 1,
    });
  });
});
