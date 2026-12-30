import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  useApplicationForm,
  getApplicationDraftKey,
  clearApplicationDraft,
} from '../useApplicationForm';
import { createDefaultApplication } from '../../utils/applicationDefaults';
import {
  Application,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  RecommenderStatus,
  ScholarshipStatus,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application =>
  createDefaultApplication({
    id: 'app-123',
    universityName: 'MIT',
    programName: 'Computer Science',
    programType: ProgramType.PhD,
    ...overrides,
  });

describe('useApplicationForm', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('initializes with canonical defaults when opened for a new application', () => {
    const first = renderHook(() => useApplicationForm(true));
    const second = renderHook(() => useApplicationForm(true));

    expect(first.result.current.appData.status).toBe(ApplicationStatus.NotStarted);
    expect(first.result.current.appData.programType).toBe(ProgramType.PhD);
    expect(first.result.current.appData.documents.cv.required).toBe(true);
    expect(first.result.current.appData.documents.lor1.required).toBe(false);
    expect(first.result.current.appData.documents).not.toBe(second.result.current.appData.documents);
    expect(first.result.current.isFacultyOpen).toEqual([]);
    expect(first.result.current.isRecommenderOpen).toEqual([]);
    expect(first.result.current.isScholarshipOpen).toEqual([]);
  });

  it('normalizes legacy documents, preserves filePath/unknown keys, and migrates faculty contacts on edit', () => {
    const legacyApplication = {
      id: 'edit-1',
      universityName: 'MIT',
      programName: 'EECS',
      documents: {
        cv: true,
        statementOfPurpose: '2025-11-12',
        transcripts: {
          submitted: '2025-11-14',
          filePath: '/files/transcript.pdf',
          extraMeta: 'official',
        },
        lor1: true,
        lor2: false,
      },
      facultyContacts: [
        {
          id: 'fac-1',
          name: 'Prof. Ada',
          website: '',
          email: 'ada@mit.edu',
          researchArea: 'Systems',
          interviewDate: null,
        },
        {
          id: 'fac-2',
          name: 'Prof. Grace',
          website: '',
          email: 'grace@mit.edu',
          researchArea: 'Compilers',
          contactStatus: FacultyContactStatus.Replied,
          contactDate: '2025-10-01',
          interviewDate: null,
        },
      ],
      recommenders: [
        {
          id: 'rec-1',
          name: 'Dr. Smith',
          title: 'Professor',
          email: 'smith@example.edu',
          relationship: 'Advisor',
          status: RecommenderStatus.Requested,
          dateRequested: '2025-10-01',
          dateSubmitted: null,
          notes: '',
        },
      ],
      scholarships: [
        {
          id: 'sch-1',
          name: 'Fellowship',
          amount: 40000,
          duration: '1 year',
          deadline: null,
          status: ScholarshipStatus.Applied,
          link: '',
          notes: '',
        },
      ],
    } as unknown as Application;

    const { result } = renderHook(() => useApplicationForm(true, legacyApplication));

    expect(result.current.appData.documents.cv).toEqual({
      required: true,
      status: DocumentStatus.Submitted,
      submitted: null,
    });
    expect(result.current.appData.documents.statementOfPurpose).toEqual({
      required: true,
      status: DocumentStatus.Submitted,
      submitted: '2025-11-12',
    });
    expect(result.current.appData.documents.transcripts).toEqual({
      required: true,
      status: DocumentStatus.Submitted,
      submitted: '2025-11-14',
      filePath: '/files/transcript.pdf',
      extraMeta: 'official',
    });
    expect(result.current.appData.documents.lor1).toEqual({
      required: false,
      status: DocumentStatus.Submitted,
      submitted: null,
    });
    expect(result.current.appData.documents.lor2).toEqual({
      required: false,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
    expect(result.current.appData.documents.writingSample).toEqual({
      required: false,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });

    expect(result.current.appData.facultyContacts).toEqual([
      expect.objectContaining({
        id: 'fac-1',
        contactStatus: FacultyContactStatus.NotContacted,
        contactDate: null,
      }),
      expect.objectContaining({
        id: 'fac-2',
        contactStatus: FacultyContactStatus.Replied,
        contactDate: '2025-10-01',
      }),
    ]);

    expect(result.current.appData.gre).toEqual({ status: TestStatus.NotApplicable });
    expect(result.current.appData.englishTest).toEqual({
      type: 'Not Required',
      status: TestStatus.NotApplicable,
    });
    expect(result.current.appData.financialOffer?.received).toBe(false);
    expect(result.current.appData.tags).toEqual([]);
    expect(result.current.appData.essays).toEqual([]);
    expect(result.current.isFacultyOpen).toEqual([false, false]);
    expect(result.current.isRecommenderOpen).toEqual([false]);
    expect(result.current.isScholarshipOpen).toEqual([false]);
  });

  it('starts clean and marks form dirty when a field changes', () => {
    const { result } = renderHook(() => useApplicationForm(true));

    expect(result.current.isDirty).toBe(false);
    expect(result.current.hasDraft).toBe(false);

    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: 'Stanford University' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    const saved = window.sessionStorage.getItem(getApplicationDraftKey());
    expect(saved).not.toBeNull();
    expect(JSON.parse(saved!).universityName).toBe('Stanford University');

    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: '' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(false);
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();
  });

  it('scopes drafts by application id and restores them on reopen', () => {
    const app = makeApp();
    const key = getApplicationDraftKey(app.id);

    const { result, rerender } = renderHook(
      ({ isOpen, applicationToEdit }) => useApplicationForm(isOpen, applicationToEdit),
      { initialProps: { isOpen: true, applicationToEdit: app } }
    );

    expect(result.current.isDirty).toBe(false);

    act(() => {
      result.current.handleChange({
        target: { name: 'department', value: 'EECS' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    expect(window.sessionStorage.getItem(key)).toContain('EECS');
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();

    rerender({ isOpen: false, applicationToEdit: app });
    rerender({ isOpen: true, applicationToEdit: app });

    expect(result.current.hasDraft).toBe(true);
    expect(result.current.isDirty).toBe(true);
    expect(result.current.appData.department).toBe('EECS');
  });

  it('discardDraft restores baseline values and removes stored draft', () => {
    const app = makeApp({ department: 'CS' });
    const key = getApplicationDraftKey(app.id);

    const { result } = renderHook(() => useApplicationForm(true, app));

    act(() => {
      result.current.handleChange({
        target: { name: 'department', value: 'Physics' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDirty).toBe(true);
    expect(window.sessionStorage.getItem(key)).not.toBeNull();

    act(() => {
      result.current.discardDraft();
    });

    expect(result.current.isDirty).toBe(false);
    expect(result.current.hasDraft).toBe(false);
    expect(result.current.appData.department).toBe('CS');
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('clearDraft removes stored draft and prevents immediate re-persistence', () => {
    const key = getApplicationDraftKey();
    const { result } = renderHook(() => useApplicationForm(true));

    act(() => {
      result.current.handleChange({
        target: { name: 'universityName', value: 'Harvard' },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    expect(window.sessionStorage.getItem(key)).not.toBeNull();

    act(() => {
      result.current.clearDraft();
    });

    expect(result.current.hasDraft).toBe(false);
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('clearApplicationDraft removes draft for a specific application id', () => {
    const key = getApplicationDraftKey('app-999');
    window.sessionStorage.setItem(key, JSON.stringify({ universityName: 'Draft' }));

    clearApplicationDraft('app-999');
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('tolerates sessionStorage quota and security errors without breaking editing', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    try {
      const { result } = renderHook(() => useApplicationForm(true));
      act(() => {
        result.current.handleChange({
          target: { name: 'universityName', value: 'Caltech' },
        } as React.ChangeEvent<HTMLInputElement>);
      });

      expect(result.current.appData.universityName).toBe('Caltech');
      expect(result.current.isDirty).toBe(true);
    } finally {
      setItemSpy.mockRestore();
      getItemSpy.mockRestore();
    }
  });
});
