import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSortAndFilter } from '../useSortAndFilter';
import { emptyApplication } from '../useApplicationForm';
import { Application } from '../../types';

const makeApp = (id: string, deadline: string | null): Application => ({
  ...emptyApplication,
  id,
  universityName: `University ${id}`,
  programName: 'CS',
  deadline,
});

describe('useSortAndFilter deadline handling', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('excludes applications with empty or invalid deadlines from active deadline filters', () => {
    vi.setSystemTime(new Date(2026, 5, 30, 23, 30, 0)); // 2026-06-30 local

    const apps = [
      makeApp('today', '2026-06-30'),
      makeApp('next-week', '2026-07-05'),
      makeApp('overdue', '2026-06-25'),
      makeApp('invalid', 'not-a-date'),
      makeApp('missing', null),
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
      makeApp('invalid', 'invalid-date'),
      makeApp('later', '2026-12-15'),
      makeApp('missing', null),
      makeApp('iso-legacy', '2026-11-01T00:00:00.000Z'),
      makeApp('earlier', '2026-10-15'),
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
});
