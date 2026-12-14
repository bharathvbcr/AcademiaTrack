import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApplications } from '../useApplications';
import { useApplicationForm } from '../useApplicationForm';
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

  it('tracks revision across saves, updates state on onDataRestored, and discards stale saves', async () => {
    let restoreListener: ((data: unknown) => void) | undefined;
    const loadData = vi.fn().mockResolvedValue({
      version: 3,
      revision: 4,
      applications: [{ ...createApplication(), id: 'initial-1', universityName: 'MIT' }],
      lastUpdated: '2026-12-14T00:00:00Z',
    });
    const saveData = vi.fn().mockResolvedValue(5);
    const autoBackup = vi.fn().mockResolvedValue({ success: true });
    const onDataRestored = vi.fn((cb: (data: unknown) => void) => {
      restoreListener = cb;
      return () => {
        restoreListener = undefined;
      };
    });

    window.desktop = {
      loadData,
      saveData,
      autoBackup,
      onDataRestored,
      showNotification: vi.fn(),
    } as any;

    const { result } = renderHook(() => useApplications());

    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(1100);
    });

    // Initial load should not trigger a redundant save.
    expect(saveData).not.toHaveBeenCalled();
    expect(result.current.applications).toHaveLength(1);

    // Edit application -> debounced save sends expectedRevision = 4 and advances to 5.
    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'Stanford' });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(1);
    expect(saveData).toHaveBeenLastCalledWith(expect.objectContaining({ version: 3 }), 4);

    // Backend emits data-restored with revision 6 -> state replaced, no redundant save.
    act(() => {
      restoreListener?.({
        version: 3,
        revision: 6,
        applications: [{ ...createApplication(), id: 'restored-1', universityName: 'Berkeley' }],
        lastUpdated: '2026-12-14T01:00:00Z',
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
      await Promise.resolve();
    });

    expect(result.current.applications.map(a => a.universityName)).toEqual(['Berkeley']);
    expect(saveData).toHaveBeenCalledTimes(1);

    // Next edit uses restored revision 6; if backend rejects as stale, it is not retried.
    saveData.mockRejectedValueOnce(new Error('Stale revision: expected 6, current is 7'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    act(() => {
      result.current.addApplication({ ...createApplication(), universityName: 'CMU' });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
      await Promise.resolve();
    });

    expect(saveData).toHaveBeenCalledTimes(2);
    expect(saveData).toHaveBeenLastCalledWith(expect.objectContaining({ version: 3 }), 6);
  });

  it('detaching documents in useApplicationForm does not immediately delete files on disk', () => {
    const deleteDocument = vi.fn().mockResolvedValue({ success: true });
    window.desktop = {
      deleteDocument,
    } as any;

    const appWithFiles = {
      ...createApplication(),
      id: 'app-1',
      documents: {
        ...createApplication().documents,
        cv: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01', filePath: '/data/documents/app-1/cv.pdf' },
      },
      essays: [
        {
          id: 'essay-1',
          type: 'SOP' as const,
          name: 'SOP',
          status: 'Drafting' as const,
          drafts: [
            { id: 'draft-1', version: 1, date: '2026-01-01', wordCount: 500, notes: '', filePath: '/data/documents/app-1/essay.pdf' },
          ],
        },
      ],
    };

    const { result } = renderHook(() => useApplicationForm(true, appWithFiles));

    act(() => {
      result.current.handleRemoveFile('cv');
      result.current.handleRemoveEssayDraftFile('essay-1', 'draft-1', '/data/documents/app-1/essay.pdf');
    });

    expect(deleteDocument).not.toHaveBeenCalled();
    expect(result.current.appData.documents.cv.filePath).toBeUndefined();
    expect(result.current.appData.essays?.[0].drafts[0].filePath).toBeUndefined();
  });
});
