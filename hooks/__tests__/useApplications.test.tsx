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
});
