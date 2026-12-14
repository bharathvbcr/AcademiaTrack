import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useApplicationForm } from '../useApplicationForm';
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

describe('useApplicationForm', () => {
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
});
