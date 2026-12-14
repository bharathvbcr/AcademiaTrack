import { renderHook, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSortAndFilter } from '../useSortAndFilter';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  status: ApplicationStatus.InProgress,
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
  applicationFee: 75,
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
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: [
    {
      id: 'fac-1',
      name: 'Prof. Ada Lovelace',
      website: '',
      email: 'ada@mit.edu',
      researchArea: 'Quantum Compilers',
      contactStatus: FacultyContactStatus.Emailed,
      contactDate: null,
      interviewDate: null,
    },
  ],
  recommenders: [],
  reminders: [],
  notes: 'Strong robotics lab fit',
  tags: ['Dream School', 'Funded'],
  customFields: {},
  ...overrides,
});

describe('useSortAndFilter', () => {
  it('matches across university, program, department, location, notes, tags, and faculty fields', () => {
    const mit = makeApp();
    const stanford = makeApp({
      id: 'app-2',
      universityName: 'Stanford University',
      programName: 'Electrical Engineering',
      department: 'EE',
      location: 'Palo Alto, CA',
      notes: 'Great photonics group',
      tags: ['West Coast'],
      facultyContacts: [],
    });

    const { result } = renderHook(() => useSortAndFilter([mit, stanford]));

    const queriesThatMatchOnlyMit = [
      'mit',
      'computer science',
      'eecs',
      'cambridge',
      'robotics lab',
      'dream school',
      'ada lovelace',
      'quantum compilers',
    ];

    for (const q of queriesThatMatchOnlyMit) {
      act(() => {
        result.current.setSearchQuery(q);
      });
      expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-1']);
    }
  });

  it('uses exact substring matching without false 2-character prefix matches', () => {
    const apps = [
      makeApp({ id: 'app-1', universityName: 'Cornell University', programName: 'Computer Science' }),
      makeApp({ id: 'app-2', universityName: 'Columbia University', programName: 'Physics', department: 'Physics', notes: '', tags: [], facultyContacts: [] }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));

    act(() => {
      result.current.setSearchQuery('cornell');
    });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-1']);

    act(() => {
      result.current.setSearchQuery('columbia');
    });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-2']);
  });

  it('reflects added, edited, and deleted applications immediately without stale results', () => {
    const initial = [makeApp({ id: 'app-1', universityName: 'MIT', notes: 'initial' })];
    const { result, rerender } = renderHook(({ apps }) => useSortAndFilter(apps), {
      initialProps: { apps: initial },
    });

    act(() => {
      result.current.setSearchQuery('berkeley');
    });
    expect(result.current.filteredAndSortedApplications).toHaveLength(0);

    // Add matching application while search is active
    const added = [...initial, makeApp({ id: 'app-2', universityName: 'UC Berkeley' })];
    rerender({ apps: added });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-2']);

    // Edit application so it no longer matches
    const edited = [
      initial[0],
      makeApp({ id: 'app-2', universityName: 'Caltech', notes: 'edited' }),
    ];
    rerender({ apps: edited });
    expect(result.current.filteredAndSortedApplications).toHaveLength(0);

    // Edit first application so it matches
    const editedMatch = [
      makeApp({ id: 'app-1', universityName: 'MIT', notes: 'collaborates with Berkeley' }),
      edited[1],
    ];
    rerender({ apps: editedMatch });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-1']);

    // Delete matching application
    rerender({ apps: [edited[1]] });
    expect(result.current.filteredAndSortedApplications).toHaveLength(0);
  });

  it('keeps pinned applications sorted first', () => {
    const apps = [
      makeApp({ id: 'app-1', universityName: 'Alpha University', deadline: '2026-11-01', isPinned: false }),
      makeApp({ id: 'app-2', universityName: 'Zeta University', deadline: '2026-12-30', isPinned: true }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['app-2', 'app-1']);
  });
});
