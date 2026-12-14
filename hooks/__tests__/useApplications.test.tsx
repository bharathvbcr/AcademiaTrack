import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApplications } from '../useApplications';
import { wrapInSchema } from '../../utils/dataMigration';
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
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete window.desktop;
    localStorage.clear();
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

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
      await Promise.resolve();
    });

    expect(loadData).toHaveBeenCalledTimes(3);
    expect(result.current.loadError).toBe('load failed');
    expect(saveData).not.toHaveBeenCalled();
    expect(autoBackup).not.toHaveBeenCalled();
  });

  it('keeps persistence locked on edits after a failed startup load until confirmStartFresh or retryLoad succeeds', async () => {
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
    expect(result.current.loadError).toBe('load failed');

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
      await Promise.resolve();
    });

    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(saveData).not.toHaveBeenCalled();
    expect(autoBackup).not.toHaveBeenCalled();

    // Manual saveNow also stays locked until user confirms Start Fresh or Retry Load succeeds
    let manualSaved = true;
    await act(async () => {
      manualSaved = await result.current.saveNow();
    });
    expect(manualSaved).toBe(false);
    expect(saveData).not.toHaveBeenCalled();

    // Explicit confirmStartFresh unlocks persistence and saves pending edits
    act(() => {
      result.current.confirmStartFresh();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(result.current.loadError).toBeNull();
    expect(saveData).toHaveBeenCalledTimes(1);
    expect(autoBackup).toHaveBeenCalledTimes(1);
    expect(result.current.saveStatus).toBe('saved');
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('recovers from a failed startup load when retryLoad succeeds', async () => {
    const loadData = vi
      .fn()
      .mockRejectedValueOnce(new Error('disk busy'))
      .mockRejectedValueOnce(new Error('disk busy'))
      .mockRejectedValueOnce(new Error('disk busy'))
      .mockResolvedValueOnce(
        wrapInSchema([{ ...createApplication(), id: 'loaded-1', universityName: 'Berkeley' }])
      );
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

    expect(result.current.loadError).toBe('disk busy');
    expect(result.current.applications).toHaveLength(0);

    let ok = false;
    await act(async () => {
      ok = await result.current.retryLoad();
    });

    expect(ok).toBe(true);
    expect(result.current.loadError).toBeNull();
    expect(result.current.applications).toHaveLength(1);
    expect(result.current.applications[0].universityName).toBe('Berkeley');
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(saveData).not.toHaveBeenCalled();
  });

  it('surfaces desktop write errors and clears error state when saveNow succeeds', async () => {
    const loadData = vi.fn().mockResolvedValue(null);
    const saveData = vi
      .fn()
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockRejectedValueOnce(new Error('EACCES: permission denied'))
      .mockResolvedValueOnce(undefined);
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
      await Promise.resolve();
    });

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(result.current.saveStatus).toBe('error');
    expect(result.current.lastSaveError).toContain('permission denied');
    expect(result.current.hasUnsavedChanges).toBe(true);

    // Let automatic retry also fail
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });
    expect(result.current.saveStatus).toBe('error');

    // Manual retry succeeds
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });

    expect(saved).toBe(true);
    expect(result.current.saveStatus).toBe('saved');
    expect(result.current.lastSaveError).toBeNull();
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('surfaces non-quota and QuotaExceededError web storage write failures', async () => {
    const showToast = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() => useApplications(showToast));

    await act(async () => {
      await Promise.resolve();
    });

    // Non-quota write failure (setItem throws SecurityError -> setStorageItem returns false -> writeJsonToStorageOrThrow throws)
    const setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError: storage blocked');
    });

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(result.current.saveStatus).toBe('error');
    expect(result.current.lastSaveError).toContain('Failed to write storage key');
    expect(result.current.hasUnsavedChanges).toBe(true);

    // QuotaExceededError
    setItemSpy.mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.saveNow();
    });

    expect(ok).toBe(false);
    expect(result.current.saveStatus).toBe('error');
    expect(result.current.lastSaveError).toContain('Storage is full');
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(showToast).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('Storage is full'),
      'Storage Full'
    );
  });

  it('supports manual saveNow when auto-save-enabled is false', async () => {
    localStorage.setItem('auto-save-enabled', 'false');

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.autoSaveEnabled).toBe(false);

    act(() => {
      result.current.addApplication(createApplication());
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
      await Promise.resolve();
    });

    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.saveStatus).toBe('unsaved');
    expect(localStorage.getItem('phd-applications')).toBeNull();

    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });

    expect(saved).toBe(true);
    expect(result.current.saveStatus).toBe('saved');
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(localStorage.getItem('phd-applications')).not.toBeNull();
  });

  it('detects corrupt storage backup on mount and allows dismissing it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('phd-applications', '{corrupt json');

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.corruptBackupKey).toBe('phd-applications__corrupt');
    expect(localStorage.getItem('phd-applications__corrupt')).toBe('{corrupt json');

    act(() => {
      result.current.dismissCorruptBackup();
    });

    expect(result.current.corruptBackupKey).toBeNull();
    expect(localStorage.getItem('phd-applications__corrupt')).toBeNull();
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
