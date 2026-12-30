import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline: '2026-06-15',
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  status: ApplicationStatus.InProgress,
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
  facultyContacts: [],
  notes: '',
  reminders: [],
  tags: [],
  isPinned: false,
  ...overrides,
});

describe('useSortAndFilter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('excludes applications with empty or invalid deadlines from active deadline filters', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 30, 23, 30, 0)); // 2026-06-30 local

    const apps = [
      makeApp({ id: 'today', deadline: '2026-06-30' }),
      makeApp({ id: 'next-week', deadline: '2026-07-05' }),
      makeApp({ id: 'overdue', deadline: '2026-06-25' }),
      makeApp({ id: 'invalid', deadline: 'not-a-date' }),
      makeApp({ id: 'missing', deadline: null }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));

    act(() => {
      result.current.setFilters(prev => ({ ...prev, deadlineRange: 'week' }));
    });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'today',
      'next-week',
    ]);

    act(() => {
      result.current.setFilters(prev => ({ ...prev, deadlineRange: 'overdue' }));
    });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['overdue']);
  });

  it('sorts deadlines via local date parsing and places empty/invalid deadlines at the bottom', () => {
    const apps = [
      makeApp({ id: 'invalid', deadline: 'invalid-date' }),
      makeApp({ id: 'later', deadline: '2026-12-15' }),
      makeApp({ id: 'missing', deadline: null }),
      makeApp({ id: 'iso-legacy', deadline: '2026-11-01T00:00:00.000Z' }),
      makeApp({ id: 'earlier', deadline: '2026-10-15' }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));

    // Default sort is deadline ascending
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'earlier',
      'iso-legacy',
      'later',
      'invalid',
      'missing',
    ]);

    // Toggle to descending: valid deadlines reverse, empty/invalid stay at the bottom
    act(() => {
      result.current.requestSort('deadline');
    });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'later',
      'iso-legacy',
      'earlier',
      'invalid',
      'missing',
    ]);
  });

  it('searches across university, program, location, notes, and faculty contacts', () => {
    const apps = [
      makeApp({
        id: '1',
        universityName: 'MIT',
        programName: 'CS PhD',
        location: 'Cambridge, MA',
        notes: 'Strong robotics lab',
      }),
      makeApp({
        id: '2',
        universityName: 'Stanford',
        programName: 'AI MS',
        location: 'Palo Alto, CA',
        facultyContacts: [
          {
            id: 'f1',
            name: 'Fei-Fei Li',
            website: '',
            email: 'feifei@stanford.edu',
            researchArea: 'Computer Vision',
            contactStatus: FacultyContactStatus.NotContacted,
            contactDate: null,
            interviewDate: null,
          },
        ],
      }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));
    expect(result.current.hasActiveFilters).toBe(false);

    act(() => result.current.setSearchQuery('robotics'));
    expect(result.current.hasActiveFilters).toBe(true);
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['1']);

    act(() => result.current.setSearchQuery('palo alto'));
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['2']);

    act(() => result.current.setSearchQuery('fei-fei'));
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['2']);

    act(() => result.current.setSearchQuery('computer vision'));
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['2']);

    act(() => result.current.setSearchQuery('nonexistent'));
    expect(result.current.filteredAndSortedApplications).toEqual([]);
  });

  it('filters by status, programType, tags, feeMax, and deadlineRange', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0)); // 2026-06-10

    const apps = [
      makeApp({
        id: 'overdue',
        status: ApplicationStatus.InProgress,
        programType: ProgramType.PhD,
        tags: ['reach', 'ai'],
        applicationFee: 100,
        deadline: '2026-06-08', // -2 days
      }),
      makeApp({
        id: 'this-week',
        status: ApplicationStatus.Submitted,
        programType: ProgramType.Masters,
        tags: ['target'],
        applicationFee: 50,
        deadline: '2026-06-15', // +5 days
      }),
      makeApp({
        id: 'this-month',
        status: ApplicationStatus.InProgress,
        programType: ProgramType.PhD,
        tags: ['safety'],
        applicationFee: 0,
        deadline: '2026-06-30', // +20 days
      }),
      makeApp({
        id: 'no-deadline',
        status: ApplicationStatus.NotStarted,
        programType: ProgramType.PhD,
        tags: ['reach'],
        applicationFee: 25,
        deadline: null,
      }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));

    act(() =>
      result.current.setFilters(f => ({ ...f, status: ApplicationStatus.Submitted }))
    );
    expect(result.current.hasActiveFilters).toBe(true);
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['this-week']);

    act(() =>
      result.current.setFilters({
        status: 'all',
        programType: ProgramType.Masters,
        deadlineRange: 'all',
        tags: [],
        feeMax: null,
      })
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['this-week']);

    act(() =>
      result.current.setFilters({
        status: 'all',
        programType: 'all',
        deadlineRange: 'all',
        tags: ['ai', 'safety'],
        feeMax: null,
      })
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'overdue',
      'this-month',
    ]);

    act(() =>
      result.current.setFilters({
        status: 'all',
        programType: 'all',
        deadlineRange: 'all',
        tags: [],
        feeMax: 50,
      })
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'this-week',
      'this-month',
      'no-deadline',
    ]);

    act(() =>
      result.current.setFilters({
        status: 'all',
        programType: 'all',
        deadlineRange: 'overdue',
        tags: [],
        feeMax: null,
      })
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['overdue']);

    act(() =>
      result.current.setFilters(f => ({ ...f, deadlineRange: 'week' }))
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual(['this-week']);

    act(() =>
      result.current.setFilters(f => ({ ...f, deadlineRange: 'month' }))
    );
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'this-week',
      'this-month',
    ]);
  });

  it('keeps pinned applications first and toggles sort keys and directions', () => {
    const apps = [
      makeApp({
        id: 'c-late',
        universityName: 'Cornell',
        status: ApplicationStatus.Submitted,
        deadline: '2026-12-20',
        isPinned: false,
      }),
      makeApp({
        id: 'a-none',
        universityName: 'Amherst',
        status: ApplicationStatus.NotStarted,
        deadline: null,
        isPinned: false,
      }),
      makeApp({
        id: 'z-pinned',
        universityName: 'Zurich ETH',
        status: ApplicationStatus.Accepted,
        deadline: '2026-12-31',
        isPinned: true,
      }),
      makeApp({
        id: 'b-early',
        universityName: 'Berkeley',
        status: ApplicationStatus.InProgress,
        deadline: '2026-12-01',
        isPinned: false,
      }),
      makeApp({
        id: 'm-pinned',
        universityName: 'MIT',
        status: ApplicationStatus.Interview,
        deadline: '2026-12-05',
        isPinned: true,
      }),
    ];

    const { result } = renderHook(() => useSortAndFilter(apps));

    expect(result.current.sortConfig).toEqual({ key: 'deadline', direction: 'ascending' });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'm-pinned',
      'z-pinned',
      'b-early',
      'c-late',
      'a-none',
    ]);

    act(() => result.current.requestSort('deadline'));
    expect(result.current.sortConfig).toEqual({ key: 'deadline', direction: 'descending' });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'z-pinned',
      'm-pinned',
      'c-late',
      'b-early',
      'a-none',
    ]);

    act(() => result.current.requestSort('universityName'));
    expect(result.current.sortConfig).toEqual({ key: 'universityName', direction: 'ascending' });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'm-pinned',
      'z-pinned',
      'a-none',
      'b-early',
      'c-late',
    ]);

    act(() => result.current.requestSort('universityName'));
    expect(result.current.sortConfig).toEqual({ key: 'universityName', direction: 'descending' });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'z-pinned',
      'm-pinned',
      'c-late',
      'b-early',
      'a-none',
    ]);

    act(() => result.current.requestSort('status'));
    expect(result.current.sortConfig).toEqual({ key: 'status', direction: 'ascending' });
    expect(result.current.filteredAndSortedApplications.map(a => a.id)).toEqual([
      'z-pinned',
      'm-pinned',
      'b-early',
      'a-none',
      'c-late',
    ]);
  });
});
