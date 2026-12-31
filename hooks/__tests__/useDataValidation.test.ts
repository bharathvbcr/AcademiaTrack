import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDataValidation, ValidationRule } from '../useDataValidation';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeValidApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'https://apply.mit.edu',
  status: ApplicationStatus.InProgress,
  documents: {
    cv: { required: true, status: DocumentStatus.Submitted, submitted: '2026-11-01' },
    statementOfPurpose: { required: true, status: DocumentStatus.Submitted, submitted: '2026-11-01' },
    transcripts: { required: true, status: DocumentStatus.Submitted, submitted: '2026-11-01' },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: [],
  notes: '',
  reminders: [],
  admissionChance: 60,
  ...overrides,
});

describe('useDataValidation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('passes all default rules for a complete, valid application', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 10, 0, 0)); // 2026-06-01

    const app = makeValidApp();
    const { result } = renderHook(() => useDataValidation([app]));
    const validation = result.current.validateApplication(app);

    expect(validation.applicationId).toBe('app-1');
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);
    expect(validation.info).toEqual([]);
    expect(validation.completeness).toBe(100);
  });

  it('flags required field errors and submitted-documents cross-field errors', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 10, 0, 0));

    const brokenApp = makeValidApp({
      id: 'broken',
      universityName: '   ',
      programName: '',
      department: '',
      deadline: null,
      status: ApplicationStatus.Submitted,
      documents: {
        cv: { required: true, status: DocumentStatus.Drafting, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.Submitted, submitted: '2026-05-01' },
        transcripts: { required: true, status: DocumentStatus.Submitted, submitted: '2026-05-01' },
        lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
    });

    const { result } = renderHook(() => useDataValidation([brokenApp]));
    const validation = result.current.validateApplication(brokenApp);

    expect(validation.errors.map(e => e.id)).toEqual([
      'university-name-required',
      'program-name-required',
      'submitted-docs-required',
    ]);
    // Only universityName is non-empty string ('   '), so 1/4 = 25%
    expect(validation.completeness).toBe(25);
  });

  it('flags warnings for past deadline, invalid URL, out-of-range admission chance, and negative fee', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 10, 0, 0)); // 2026-06-10

    const warnApp = makeValidApp({
      id: 'warn-1',
      deadline: '2026-06-05', // past for non-submitted
      status: ApplicationStatus.InProgress,
      portalLink: 'not a url',
      admissionChance: 150,
      applicationFee: -10,
    });

    const submittedPastApp = makeValidApp({
      id: 'submitted-past',
      deadline: '2026-06-05',
      status: ApplicationStatus.Submitted, // past deadline is OK when submitted
      admissionChance: 0,
      applicationFee: 0,
    });

    const { result } = renderHook(() => useDataValidation([warnApp, submittedPastApp]));

    const warnResult = result.current.validateApplication(warnApp);
    expect(warnResult.errors).toEqual([]);
    expect(warnResult.warnings.map(w => w.id)).toEqual([
      'deadline-past-warning',
      'portal-link-format',
      'admission-chance-range',
      'fee-positive',
    ]);

    const submittedResult = result.current.validateApplication(submittedPastApp);
    expect(submittedResult.errors).toEqual([]);
    expect(submittedResult.warnings).toEqual([]);
  });

  it('supports custom validation rules including info severity', () => {
    const app = makeValidApp({ notes: '' });
    const customRules: ValidationRule[] = [
      {
        id: 'notes-recommended',
        field: 'notes',
        type: 'custom',
        message: 'Consider adding notes',
        validator: a => a.notes.trim().length > 0,
        severity: 'info',
      },
    ];

    const { result } = renderHook(() => useDataValidation([app]));
    const validation = result.current.validateApplication(app, customRules);

    expect(validation.info.map(i => i.id)).toEqual(['notes-recommended']);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);
  });

  it('detects duplicate university and program pairs case-insensitively', () => {
    const apps = [
      makeValidApp({ id: '1', universityName: 'Stanford', programName: 'CS PhD' }),
      makeValidApp({ id: '2', universityName: 'stanford', programName: 'cs phd' }),
      makeValidApp({ id: '3', universityName: 'Stanford', programName: 'EE PhD' }),
      makeValidApp({ id: '4', universityName: 'MIT', programName: 'CS PhD' }),
    ];

    const { result } = renderHook(() => useDataValidation(apps));
    const duplicates = result.current.detectDuplicates();

    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].map(a => a.id)).toEqual(['1', '2']);
  });

  it('computes aggregate completeness and issue statistics across applications', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 10, 0, 0));

    const emptyHook = renderHook(() => useDataValidation([]));
    expect(emptyHook.result.current.getCompletenessStats()).toEqual({
      averageCompleteness: 0,
      incompleteCount: 0,
      errorCount: 0,
      warningCount: 0,
      totalApplications: 0,
    });

    const apps = [
      makeValidApp({ id: '1' }), // 100%, 0 errors, 0 warnings
      makeValidApp({
        id: '2',
        department: '',
        deadline: null,
        applicationFee: -5, // 50%, 0 errors, 1 warning
      }),
      makeValidApp({
        id: '3',
        programName: '',
        department: '',
        deadline: null, // 25%, 1 error, 0 warnings
      }),
    ];

    const { result } = renderHook(() => useDataValidation(apps));
    expect(result.current.validateAll()).toHaveLength(3);
    expect(result.current.getCompletenessStats()).toEqual({
      averageCompleteness: 58, // Math.round((100 + 50 + 25) / 3)
      incompleteCount: 2,
      errorCount: 1,
      warningCount: 1,
      totalApplications: 3,
    });
  });
});
