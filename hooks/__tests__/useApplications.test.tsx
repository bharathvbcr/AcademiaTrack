import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApplications } from '../useApplications';
import {
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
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
});
