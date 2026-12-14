import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  WorkspaceStoreProvider,
  createWorkspaceStore,
  useWorkspaceSelector,
  useWorkspaceActions,
  selectFilteredAndSortedApplications,
  DEFAULT_FILTERS,
  DEFAULT_SORT_CONFIG,
} from '../WorkspaceStoreContext';
import ColumnConfigModal from '../../components/ColumnConfigModal';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';
import { Application, FacultyContactStatus, RecommenderStatus } from '../../types';

const makeApp = (overrides: Partial<Application>): Application =>
  ensureApplicationDefaults({
    id: overrides.id || 'app-1',
    universityName: overrides.universityName || 'Stanford University',
    programName: overrides.programName || 'Computer Science',
    ...overrides,
  } as Application);

describe('WorkspaceStoreContext', () => {
  it('propagates column visibility changes from ColumnConfigModal immediately via the store', () => {
    const store = createWorkspaceStore({ viewMode: 'list' });

    const LiveColumnObserver: React.FC = () => {
      const cols = useWorkspaceSelector(s => s.viewStates.list?.visibleColumns);
      return <div data-testid="visible-cols">{(cols || []).join(',')}</div>;
    };

    const onClose = vi.fn();
    render(
      <WorkspaceStoreProvider store={store}>
        <LiveColumnObserver />
        <ColumnConfigModal isOpen={true} onClose={onClose} viewMode="list" />
      </WorkspaceStoreProvider>
    );

    // Toggle Application Fee on
    fireEvent.click(screen.getByText('Application Fee'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onClose).toHaveBeenCalled();
    expect(screen.getByTestId('visible-cols').textContent).toContain('applicationFee');
  });

  it('automatically clears selection mode and selectedIds when switching away from list view', () => {
    const store = createWorkspaceStore({
      viewMode: 'list',
      isSelectionMode: true,
      selectedIds: new Set(['app-1', 'app-2']),
    });

    expect(store.getState().isSelectionMode).toBe(true);
    expect(store.getState().selectedIds.size).toBe(2);

    store.dispatch({ type: 'SET_VIEW_MODE', viewMode: 'kanban' });

    expect(store.getState().viewMode).toBe('kanban');
    expect(store.getState().isSelectionMode).toBe(false);
    expect(store.getState().selectedIds.size).toBe(0);
  });

  it('does not re-render unrelated subscribers when searchQuery updates', () => {
    const store = createWorkspaceStore({ viewMode: 'list' });
    const unrelatedRenderCount = vi.fn();

    const UnrelatedSubscriber: React.FC = () => {
      const viewMode = useWorkspaceSelector(s => s.viewMode);
      unrelatedRenderCount(viewMode);
      return <div data-testid="view-mode">{viewMode}</div>;
    };

    const SearchDriver: React.FC = () => {
      const query = useWorkspaceSelector(s => s.searchQuery);
      const { setSearchQuery } = useWorkspaceActions();
      return (
        <input
          aria-label="Search input"
          value={query}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      );
    };

    render(
      <WorkspaceStoreProvider store={store}>
        <UnrelatedSubscriber />
        <SearchDriver />
      </WorkspaceStoreProvider>
    );

    expect(unrelatedRenderCount).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Search input'), { target: { value: 'MIT' } });
    fireEvent.change(screen.getByLabelText('Search input'), { target: { value: 'MIT PhD' } });

    expect(unrelatedRenderCount).toHaveBeenCalledTimes(1);
    expect(store.getState().searchQuery).toBe('MIT PhD');
  });

  it('filters applications by faculty and recommender names in the unified selector', () => {
    const apps = [
      makeApp({
        id: 'a1',
        universityName: 'MIT',
        facultyContacts: [
          {
            id: 'f1',
            name: 'Prof. Ada Lovelace',
            website: '',
            email: 'ada@mit.edu',
            researchArea: 'Compilers',
            contactStatus: FacultyContactStatus.Emailed,
            contactDate: null,
            interviewDate: null,
            interviewNotes: '',
            questions: '',
            answers: '',
          },
        ],
      }),
      makeApp({
        id: 'a2',
        universityName: 'ETH Zurich',
        recommenders: [
          {
            id: 'r1',
            name: 'Dr. Grace Hopper',
            title: 'Professor',
            email: 'grace@uni.edu',
            relationship: 'Advisor',
            status: RecommenderStatus.Submitted,
            dateRequested: null,
            dateSubmitted: null,
            notes: '',
          },
        ],
      }),
    ];

    const byFaculty = selectFilteredAndSortedApplications(apps, {
      searchQuery: 'Lovelace',
      sortConfig: DEFAULT_SORT_CONFIG,
      filters: DEFAULT_FILTERS,
      activeFilter: null,
    });
    expect(byFaculty.map(a => a.id)).toEqual(['a1']);

    const byRecommender = selectFilteredAndSortedApplications(apps, {
      searchQuery: 'Hopper',
      sortConfig: DEFAULT_SORT_CONFIG,
      filters: DEFAULT_FILTERS,
      activeFilter: null,
    });
    expect(byRecommender.map(a => a.id)).toEqual(['a2']);
  });

  it('synchronizes useLocalStorage updates across components in the same tab', () => {
    const Writer: React.FC = () => {
      const [, setValue] = useLocalStorage('sync-test-key', 'initial');
      return <button onClick={() => setValue('updated')}>Update</button>;
    };
    const Reader: React.FC = () => {
      const [value] = useLocalStorage('sync-test-key', 'initial');
      return <div data-testid="reader">{value}</div>;
    };

    render(
      <>
        <Writer />
        <Reader />
      </>
    );

    expect(screen.getByTestId('reader')).toHaveTextContent('initial');
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(screen.getByTestId('reader')).toHaveTextContent('updated');
  });
});
