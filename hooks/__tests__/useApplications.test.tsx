import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApplications } from '../useApplications';
import {
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types/enums';

const createApplication = () => ({
  universityName: 'MIT',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  status: ApplicationStatus.NotStarted,
  department: 'CS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline: null,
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

describe('useApplications', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    delete window.desktop;
  });

  it('does not autosave an empty overwrite after repeated startup load failures', async () => {
    const loadData = vi.fn().mockRejectedValue(new Error('load failed'));
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    vi.spyOn(console, 'error').mockImplementation(() => {});

    renderHook(() => useApplications());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
      await Promise.resolve();
    });

    expect(loadData).toHaveBeenCalledTimes(3);
    expect(saveData).not.toHaveBeenCalled();
    expect(autoBackup).not.toHaveBeenCalled();
  });

  it('re-enables autosave after an explicit user mutation following a failed startup load', async () => {
    const loadData = vi.fn().mockRejectedValue(new Error('load failed'));
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
      await Promise.resolve();
    });

    expect(loadData).toHaveBeenCalledTimes(3);

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    expect(autoBackup).toHaveBeenCalledTimes(1);
  });

  it('loads and migrates legacy v0 desktop data with normalized defaults', async () => {
    const legacyApps = [
      { id: 'legacy-1', universityName: 'Berkeley', programName: 'EECS PhD' },
    ];
    const loadData = vi.fn().mockResolvedValue(legacyApps);
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(loadData).toHaveBeenCalledTimes(1);
    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0]).toMatchObject({
      id: 'legacy-1',
      universityName: 'Berkeley',
      programName: 'EECS PhD',
      isPinned: false,
      statusHistory: [],
      status: ApplicationStatus.NotStarted,
      programType: ProgramType.PhD,
    });
    expect(result.current.applications[0].documents.cv.required).toBe(true);
  });

  it('skips saving when auto-save-enabled is set to false', async () => {
    localStorage.setItem('auto-save-enabled', 'false');
    const loadData = vi.fn().mockResolvedValue(null);
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
      await Promise.resolve();
    });

    expect(saveData).not.toHaveBeenCalled();
    expect(autoBackup).not.toHaveBeenCalled();
  });

  it('retries desktop save once after 1000ms when initial save fails', async () => {
    const loadData = vi.fn().mockResolvedValue(null);
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Clear initial empty-state save calls if any
    saveData.mockReset();
    autoBackup.mockClear();
    saveData
      .mockRejectedValueOnce(new Error('disk busy'))
      .mockResolvedValueOnce(undefined);

    act(() => {
      result.current.addApplication(createApplication());
    });

    // Trigger debounced save (1000ms) -> initial attempt rejects
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Failed to save applications:', expect.any(Error));

    // Trigger retry timer (1000ms) -> second attempt succeeds and runs autoBackup
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(2);
    expect(autoBackup).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending save retry timer when unmounted before retry fires', async () => {
    const loadData = vi.fn().mockResolvedValue(null);
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result, unmount } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    saveData.mockClear();
    saveData.mockRejectedValue(new Error('disk busy'));

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);
  });

  it('logs autoBackup errors without crashing or retrying saveData', async () => {
    const loadData = vi.fn().mockResolvedValue(null);
    const saveData = vi.fn().mockResolvedValue(undefined);
    const autoBackup = vi.fn().mockRejectedValue(new Error('backup dir read-only'));

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      showNotification: vi.fn(),
    } as any;

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    saveData.mockClear();
    autoBackup.mockClear();

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    expect(autoBackup).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Automatic backup failed:', expect.any(Error));
  });

  it('shows a Storage Full toast on web QuotaExceededError without retrying', async () => {
    const showToast = vi.fn();
    const setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const { result } = renderHook(() => useApplications(showToast));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    showToast.mockClear();
    setItemSpy.mockClear();

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
      await Promise.resolve();
    });

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      'error',
      'Storage is full. Your changes could not be saved. Consider exporting your data.',
      'Storage Full'
    );
    expect(setItemSpy).toHaveBeenCalledTimes(1);
  });

  it('notifies for 1, 3, and 7 day deadlines and deduplicates across hourly checks', async () => {
    vi.setSystemTime(new Date(2026, 5, 1, 9, 0, 0)); // 2026-06-01 09:00 local

    const showNotification = vi.fn();
    const loadData = vi.fn().mockResolvedValue({
      version: 3,
      lastUpdated: '2026-06-01T00:00:00.000Z',
      applications: [
        { ...createApplication(), id: 'a1', universityName: 'MIT', deadline: '2026-06-02' }, // 1 day
        { ...createApplication(), id: 'a3', universityName: 'Stanford', deadline: '2026-06-04' }, // 3 days
        { ...createApplication(), id: 'a7', universityName: 'CMU', deadline: '2026-06-08' }, // 7 days
        { ...createApplication(), id: 'a2', universityName: 'Yale', deadline: '2026-06-03' }, // 2 days (ignored)
        {
          ...createApplication(),
          id: 'sub',
          universityName: 'Harvard',
          deadline: '2026-06-02',
          status: ApplicationStatus.Submitted, // submitted (ignored)
        },
      ],
    });

    window.desktop = {
      loadData,
      saveData: vi.fn().mockResolvedValue(undefined),
      autoBackup: vi.fn().mockResolvedValue({ success: true }),
      showNotification,
    } as any;

    renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(showNotification).toHaveBeenCalledTimes(3);
    expect(showNotification).toHaveBeenCalledWith(
      'Upcoming Deadline',
      'Application for MIT is due in 1 day!'
    );
    expect(showNotification).toHaveBeenCalledWith(
      'Upcoming Deadline',
      'Application for Stanford is due in 3 days!'
    );
    expect(showNotification).toHaveBeenCalledWith(
      'Upcoming Deadline',
      'Application for CMU is due in 1 week!'
    );

    // Advance 1 hour: hourly check runs again, but already-notified deadlines must be deduplicated
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      await Promise.resolve();
    });

    expect(showNotification).toHaveBeenCalledTimes(3);
  });

  it('suppresses deadline notifications when deadline-notifications-enabled is false', async () => {
    vi.setSystemTime(new Date(2026, 5, 1, 9, 0, 0));
    localStorage.setItem('deadline-notifications-enabled', 'false');

    const showNotification = vi.fn();
    const loadData = vi.fn().mockResolvedValue({
      version: 3,
      lastUpdated: '2026-06-01T00:00:00.000Z',
      applications: [
        { ...createApplication(), id: 'a1', universityName: 'MIT', deadline: '2026-06-02' },
      ],
    });

    window.desktop = {
      loadData,
      saveData: vi.fn().mockResolvedValue(undefined),
      autoBackup: vi.fn().mockResolvedValue({ success: true }),
      showNotification,
    } as any;

    renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(showNotification).not.toHaveBeenCalled();
  });

  it('validates and normalizes records in importApplications', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    expect(() => {
      act(() => {
        result.current.importApplications('not-an-array' as any);
      });
    }).toThrow('Imported data must be an array of applications');

    expect(() => {
      act(() => {
        result.current.importApplications([
          { id: '', universityName: 'MIT', programName: 'CS' } as any,
          { id: '2', universityName: '', programName: 'CS' } as any,
          { id: '3', universityName: 'MIT', programName: '' } as any,
        ]);
      });
    }).toThrow('No valid applications found in imported data');

    act(() => {
      result.current.importApplications([
        { id: 'valid-1', universityName: 'Princeton', programName: 'CS PhD' } as any,
        { id: 'invalid-no-program', universityName: 'Cornell' } as any,
      ]);
    });

    expect(warnSpy).toHaveBeenCalled();
    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0]).toMatchObject({
      id: 'valid-1',
      universityName: 'Princeton',
      programName: 'CS PhD',
      status: ApplicationStatus.NotStarted,
      applicationFee: 0,
    });
  });

  it('validates, appends, and assigns ids without mutating input in mergeApplications', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications());

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'Existing U' });
    });

    expect(() => {
      act(() => {
        result.current.mergeApplications(null as any);
      });
    }).toThrow('Merged data must be an array of applications');

    const inputItem: any = { universityName: 'Caltech', programName: 'Physics' };
    const inputList: any[] = [
      inputItem,
      { programName: 'Missing Uni' },
      null,
    ];

    act(() => {
      result.current.mergeApplications(inputList);
    });

    expect(warnSpy).toHaveBeenCalled();
    expect(result.current.applications).toHaveLength(2);
    expect(result.current.applications[1].universityName).toBe('Caltech');
    expect(result.current.applications[1].id).toBeTruthy();
    // Caller input object must not have been mutated
    expect(inputItem.id).toBeUndefined();
  });

  it('removes every program at a university in one undo step', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford', programName: 'CS' });
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford', programName: 'EE' });
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS' });
    });

    const stanfordIds = result.current.applications
      .filter(app => app.universityName === 'Stanford')
      .map(app => app.id);

    let removed = 0;
    act(() => {
      removed = result.current.deleteApplications(stanfordIds);
    });

    expect(removed).toBe(2);
    expect(result.current.applications.map(app => app.universityName)).toEqual(['MIT']);

    act(() => {
      result.current.undo();
    });

    expect(result.current.applications.filter(app => app.universityName === 'Stanford')).toHaveLength(2);
    expect(result.current.applications).toHaveLength(3);
  });

  it('renames every program at a university in one undo step and ignores an unchanged batch', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford', programName: 'CS' });
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford', programName: 'EE' });
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS' });
    });

    const unchanged = result.current.replaceApplications([result.current.applications[0]]);
    expect(unchanged).toBe(0);

    const renamed = result.current.applications
      .filter(app => app.universityName === 'Stanford')
      .map(app => ({ ...app, universityName: 'Leland Stanford' }));

    let changed = 0;
    act(() => {
      changed = result.current.replaceApplications(renamed);
    });

    expect(changed).toBe(2);
    expect(result.current.applications.map(app => app.universityName)).toEqual(['Leland Stanford', 'Leland Stanford', 'MIT']);

    act(() => {
      result.current.undo();
    });

    expect(result.current.applications.map(app => app.universityName)).toEqual(['Stanford', 'Stanford', 'MIT']);
  });

  it('creates a canonical default application when addFacultyContact adds a new university', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());
    const contact = {
      id: 'fac-new',
      name: 'Prof. Turing',
      website: 'https://example.edu/turing',
      email: 'turing@example.edu',
      researchArea: 'Theory',
      contactStatus: FacultyContactStatus.Emailed,
      contactDate: '2025-10-15',
      interviewDate: null,
    };

    act(() => {
      result.current.addFacultyContact(contact, 'Princeton', true, ProgramType.Masters);
    });

    expect(result.current.applications).toHaveLength(1);
    const created = result.current.applications[0];
    expect(created.id).toBeTruthy();
    expect(created.universityName).toBe('Princeton');
    expect(created.programName).toBe('N/A');
    expect(created.programType).toBe(ProgramType.Masters);
    expect(created.status).toBe(ApplicationStatus.NotStarted);
    expect(created.facultyContacts).toEqual([contact]);
    expect(created.feeWaiverStatus).toBe(ApplicationFeeWaiverStatus.NotRequested);
    expect(created.documents.cv).toEqual({
      required: true,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
    expect(created.documents.lor1).toEqual({
      required: false,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
    expect(created.gre).toEqual({ status: TestStatus.NotApplicable });
    expect(created.englishTest).toEqual({ type: 'Not Required', status: TestStatus.NotApplicable });
    expect(created.recommenders).toEqual([]);
    expect(created.scholarships).toEqual([]);
    expect(created.tags).toEqual([]);
    expect(created.statusHistory).toEqual([]);
    expect(created.essays).toEqual([]);
    expect(created.customFields).toEqual({});
    expect(created.isPinned).toBe(false);
    expect(created.financialOffer?.received).toBe(false);
  });

  it('blocks persistence during quarantined startup even after mutations until resolved via restore or startFresh', async () => {
    localStorage.clear();
    const validDoc = {
      version: 4,
      lastUpdated: '2026-01-01T00:00:00Z',
      applications: [{ ...createApplication(), id: 'saved-1', universityName: 'Berkeley' }],
      recommenders: [],
    };
    localStorage.setItem('phd-applications__auto-backup', JSON.stringify(validDoc));
    localStorage.setItem('phd-applications', '{broken json');

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.storageRecovery.isQuarantined).toBe(true);
    expect(result.current.storageRecovery.isRecoveryModalOpen).toBe(true);
    expect(result.current.storageRecovery.snapshots.some(s => s.id === 'phd-applications__auto-backup' && s.valid)).toBe(true);

    // Mutations must NOT overwrite the corrupt file or auto-backup while quarantined
    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
    });

    expect(localStorage.getItem('phd-applications')).toBe('{broken json');
    expect(localStorage.getItem('phd-applications__auto-backup')).toBe(JSON.stringify(validDoc));

    // Resolving via restore recovers data and unlocks persistence
    await act(async () => {
      await result.current.storageRecovery.restoreSnapshot('phd-applications__auto-backup');
    });

    expect(result.current.storageRecovery.isQuarantined).toBe(false);
    expect(result.current.storageRecovery.isRecoveryModalOpen).toBe(false);
    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0].universityName).toBe('Berkeley');
  });

  it('preserves newer-version envelope, extra root keys, and unknown application fields when editing via desktopBridge', async () => {
    const loadDocument = vi.fn().mockResolvedValue({
      status: 'newer_version',
      document: {
        version: 5,
        workspaceId: 'ws-future',
        lastUpdated: '2026-01-01T00:00:00Z',
        applications: [
          { ...createApplication(), id: 'app-v5', universityName: 'Caltech', futureField: 'keep-me' },
        ],
        recommenders: [],
      },
      envelope: {
        version: 5,
        workspaceId: 'ws-future',
        lastUpdated: '2026-01-01T00:00:00Z',
      },
      fingerprint: 'fp-v5-1',
      loadedVersion: 5,
      currentVersion: 4,
    });
    const saveDocument = vi.fn().mockResolvedValue({
      fingerprint: 'fp-v5-2',
      version: 5,
      lastUpdated: '2026-01-02T00:00:00Z',
      envelope: {
        version: 5,
        workspaceId: 'ws-future',
        lastUpdated: '2026-01-02T00:00:00Z',
      },
    });
    const autoBackup = vi.fn().mockResolvedValue({ success: true });

    window.desktop = {
      loadDocument,
      saveDocument,
      autoBackup,
      loadData: vi.fn(),
      saveData: vi.fn(),
      showNotification: vi.fn(),
    } as any;

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.storageRecovery.isNewerVersion).toBe(true);
    expect(result.current.storageRecovery.loadedVersion).toBe(5);
    expect(result.current.applications).toHaveLength(1);

    act(() => {
      result.current.updateApplication({
        ...result.current.applications[0],
        notes: 'Updated notes',
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(saveDocument).toHaveBeenCalledTimes(1);
    const saveArg = saveDocument.mock.calls[0][0];
    expect(saveArg.expectedFingerprint).toBe('fp-v5-1');
    expect(saveArg.loadedVersion).toBe(5);
    expect(saveArg.envelope).toMatchObject({ version: 5, workspaceId: 'ws-future' });
    expect(saveArg.applications[0].notes).toBe('Updated notes');
    expect((saveArg.applications[0] as any).futureField).toBe('keep-me');
  });

  it('migrates v3 localStorage payload to v4 and persists recommenders alongside applications', async () => {
    localStorage.clear();
    localStorage.setItem(
      'phd-applications',
      JSON.stringify({
        version: 3,
        lastUpdated: '2026-01-01T00:00:00Z',
        applications: [
          {
            ...createApplication(),
            id: 'app-1',
            universityName: 'MIT',
            recommenders: [
              {
                id: 'r-1',
                name: 'Prof. Ada',
                title: 'Professor',
                email: 'ada@mit.edu',
                relationship: 'Advisor',
                status: 'Requested',
                dateRequested: '2026-10-01',
                dateSubmitted: null,
                notes: '',
              },
            ],
          },
          {
            ...createApplication(),
            id: 'app-2',
            universityName: 'Stanford',
            recommenders: [
              {
                id: 'r-2',
                name: 'Prof. Ada',
                title: 'Professor',
                email: 'ADA@MIT.EDU',
                relationship: 'Advisor',
                status: 'Not Started',
                dateRequested: null,
                dateSubmitted: null,
                notes: '',
              },
            ],
          },
        ],
      })
    );

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.recommenders).toHaveLength(1);
    expect(result.current.recommenders[0].applicationIds).toEqual(['app-1', 'app-2']);
    expect(result.current.applications[0].recommenders?.[0].globalRecommenderId).toBe(
      result.current.recommenders[0].id
    );
    expect(result.current.applications[1].recommenders?.[0].globalRecommenderId).toBe(
      result.current.recommenders[0].id
    );
  });

  it('updates a global recommender across all linked apps and undoes in one step', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    let globalId = '';
    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS' });
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford', programName: 'CS' });
      const created = result.current.addGlobalRecommender({
        name: 'Dr. Grace Hopper',
        title: 'Associate Professor',
        institution: 'Yale',
        email: 'grace@yale.edu',
        relationship: 'Advisor',
        notes: '',
      });
      globalId = created.id;
    });

    const appIds = result.current.applications.map(a => a.id);
    let assigned = 0;
    act(() => {
      assigned = result.current.assignGlobalRecommenderToApplications(globalId, appIds);
    });
    expect(assigned).toBe(2);
    expect(result.current.recommenders[0].applicationIds).toEqual(appIds);

    // Edit global contact — should propagate to both apps immediately
    act(() => {
      result.current.updateGlobalRecommender({
        ...result.current.recommenders[0],
        title: 'Full Professor',
        email: 'hopper@yale.edu',
      });
    });

    expect(result.current.applications[0].recommenders?.[0].title).toBe('Full Professor');
    expect(result.current.applications[0].recommenders?.[0].email).toBe('hopper@yale.edu');
    expect(result.current.applications[1].recommenders?.[0].title).toBe('Full Professor');
    expect(result.current.applications[1].recommenders?.[0].email).toBe('hopper@yale.edu');

    // Undo in a single step
    act(() => {
      result.current.undo();
    });

    expect(result.current.recommenders[0].title).toBe('Associate Professor');
    expect(result.current.applications[0].recommenders?.[0].email).toBe('grace@yale.edu');
    expect(result.current.applications[1].recommenders?.[0].email).toBe('grace@yale.edu');
  });

  it('supports deleting a global recommender by unlinking or removing inline entries cleanly', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    let globalId = '';
    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS' });
      const created = result.current.addGlobalRecommender({
        name: 'Dr. Alan Turing',
        title: 'Professor',
        institution: 'Cambridge',
        email: 'alan@cam.ac.uk',
        relationship: 'Mentor',
        notes: '',
      });
      globalId = created.id;
    });

    act(() => {
      result.current.assignGlobalRecommenderToApplications(globalId, [result.current.applications[0].id]);
    });

    // Unlink mode keeps inline recommender but clears globalRecommenderId
    act(() => {
      result.current.deleteGlobalRecommender(globalId, 'unlink');
    });
    expect(result.current.recommenders).toHaveLength(0);
    expect(result.current.applications[0].recommenders).toHaveLength(1);
    expect(result.current.applications[0].recommenders?.[0].globalRecommenderId).toBeUndefined();

    // Undo restores link, then test remove mode
    act(() => {
      result.current.undo();
    });
    expect(result.current.recommenders).toHaveLength(1);
    expect(result.current.applications[0].recommenders?.[0].globalRecommenderId).toBe(globalId);

    act(() => {
      result.current.deleteGlobalRecommender(globalId, 'remove');
    });
    expect(result.current.recommenders).toHaveLength(0);
    expect(result.current.applications[0].recommenders).toHaveLength(0);
  });

  it('preserves undo history on Replace all (importApplications) and accepts rows without programName', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS PhD' });
    });

    expect(result.current.applications).toHaveLength(1);

    act(() => {
      result.current.importApplications([
        { ...createApplication(), id: '', universityName: 'Oxford', programName: '' } as any,
      ]);
    });

    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0].universityName).toBe('Oxford');
    expect(result.current.applications[0].programName).toBe('General');
    expect(result.current.canUndo).toBe(true);

    act(() => {
      result.current.undo();
    });

    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0].universityName).toBe('MIT');
  });

  it('supports skip, update, and keep duplicate strategies in mergeApplications with single-step undo', () => {
    localStorage.clear();
    const { result } = renderHook(() => useApplications());

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'MIT', programName: 'CS PhD', status: ApplicationStatus.NotStarted });
    });

    const incoming = [
      { ...createApplication(), id: 'new-1', universityName: 'MIT', programName: 'CS PhD', status: ApplicationStatus.Submitted },
      { ...createApplication(), id: 'new-2', universityName: 'CMU', programName: 'ML PhD', status: ApplicationStatus.InProgress },
    ];

    let summary = { added: 0, updated: 0, skipped: 0 };
    act(() => {
      summary = result.current.mergeApplications(incoming, { strategy: 'skip' });
    });
    expect(summary).toEqual({ added: 1, updated: 0, skipped: 1 });
    expect(result.current.applications).toHaveLength(2);
    expect(result.current.applications[0].status).toBe(ApplicationStatus.NotStarted);

    act(() => {
      result.current.undo();
    });
    expect(result.current.applications).toHaveLength(1);

    act(() => {
      summary = result.current.mergeApplications(incoming, { strategy: 'update' });
    });
    expect(summary).toEqual({ added: 1, updated: 1, skipped: 0 });
    expect(result.current.applications).toHaveLength(2);
    expect(result.current.applications[0].status).toBe(ApplicationStatus.Submitted);

    act(() => {
      result.current.undo();
    });
    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0].status).toBe(ApplicationStatus.NotStarted);

    act(() => {
      summary = result.current.mergeApplications(incoming, { strategy: 'keep' });
    });
    expect(summary).toEqual({ added: 2, updated: 0, skipped: 0 });
    expect(result.current.applications).toHaveLength(3);
  });
});
