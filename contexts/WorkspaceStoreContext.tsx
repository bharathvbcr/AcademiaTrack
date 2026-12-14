import React, { createContext, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import { Application, SharedExamCosts } from '../types';
import { DEFAULT_SHARED_EXAM_COSTS } from '../constants';
import { readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';
import { normalizeSharedExamCosts } from '../utils/dataMigration';
import { getDaysUntil } from '../utils/dateUtils';
import type { ViewMode, ViewPreset, ViewState } from '../hooks/useViewState';
import type { FilterState, SortConfig, SortKey } from '../hooks/useSortAndFilter';
import type { FilterCondition, FilterGroup, SavedFilter } from '../hooks/useAdvancedFilter';
import type { ParsedSearchQuery, SearchField, SearchQuery } from '../hooks/useAdvancedSearch';

export const DEFAULT_FILTERS: FilterState = {
  status: 'all',
  programType: 'all',
  deadlineRange: 'all',
  tags: [],
  feeMax: null,
};

export const DEFAULT_SORT_CONFIG: SortConfig = {
  key: 'deadline',
  direction: 'ascending',
};

export interface WorkspaceState {
  viewMode: ViewMode;
  viewStates: { [key in ViewMode]?: ViewState };
  viewPresets: ViewPreset[];
  searchQuery: string;
  sortConfig: SortConfig;
  filters: FilterState;
  activeFilter: FilterGroup | null;
  savedFilters: SavedFilter[];
  savedSearches: SearchQuery[];
  searchHistory: string[];
  isSelectionMode: boolean;
  selectedIds: Set<string>;
  sharedExamCosts: SharedExamCosts;
}

export type WorkspaceAction =
  | { type: 'SET_VIEW_MODE'; viewMode: ViewMode }
  | { type: 'SAVE_VIEW_STATE'; viewMode: ViewMode; state: Partial<ViewState> }
  | { type: 'RESET_VIEW_STATE'; viewMode: ViewMode }
  | { type: 'SAVE_VIEW_PRESET'; preset: ViewPreset }
  | { type: 'DELETE_VIEW_PRESET'; presetId: string }
  | { type: 'UPDATE_VIEW_PRESET'; presetId: string; updates: Partial<ViewPreset> }
  | { type: 'SET_SEARCH_QUERY'; query: string }
  | { type: 'ADD_SEARCH_HISTORY'; query: string }
  | { type: 'SAVE_SEARCH'; search: SearchQuery }
  | { type: 'RECORD_SEARCH_USE'; id: string }
  | { type: 'DELETE_SEARCH'; id: string }
  | { type: 'REQUEST_SORT'; key: SortKey }
  | { type: 'SET_SORT_CONFIG'; sortConfig: SortConfig }
  | { type: 'SET_FILTERS'; filters: FilterState }
  | { type: 'SET_ACTIVE_FILTER'; filter: FilterGroup | null }
  | { type: 'SAVE_FILTER'; savedFilter: SavedFilter }
  | { type: 'RECORD_FILTER_USE'; id: string }
  | { type: 'DELETE_FILTER'; id: string }
  | { type: 'TOGGLE_SELECTION_MODE' }
  | { type: 'SET_SELECTION_MODE'; enabled: boolean }
  | { type: 'TOGGLE_SELECTION'; id: string }
  | { type: 'SELECT_ALL'; ids: string[] }
  | { type: 'CLEAR_SELECTION' }
  | { type: 'SET_SHARED_EXAM_COSTS'; costs: SharedExamCosts };

function persistSafely(key: string, value: unknown): void {
  try {
    writeJsonToStorageOrThrow(key, value);
  } catch (error) {
    console.error(`Failed to persist workspace key "${key}":`, error);
  }
}

export function createInitialWorkspaceState(): WorkspaceState {
  const savedViewMode = readJsonFromStorage<ViewMode>('view-mode');
  const validModes: ViewMode[] = ['list', 'kanban', 'calendar', 'budget', 'faculty', 'recommenders', 'timeline'];
  const viewMode: ViewMode = savedViewMode && validModes.includes(savedViewMode) ? savedViewMode : 'list';

  return {
    viewMode,
    viewStates: readJsonFromStorage<{ [key in ViewMode]?: ViewState }>('view-states') ?? {},
    viewPresets: readJsonFromStorage<ViewPreset[]>('view-presets') ?? [],
    searchQuery: '',
    sortConfig: { ...DEFAULT_SORT_CONFIG },
    filters: { ...DEFAULT_FILTERS },
    activeFilter: null,
    savedFilters: readJsonFromStorage<SavedFilter[]>('saved-filters') ?? [],
    savedSearches: readJsonFromStorage<SearchQuery[]>('saved-searches') ?? [],
    searchHistory: readJsonFromStorage<string[]>('search-history') ?? [],
    isSelectionMode: false,
    selectedIds: new Set<string>(),
    sharedExamCosts: normalizeSharedExamCosts(readJsonFromStorage<SharedExamCosts>('shared-exam-costs') ?? DEFAULT_SHARED_EXAM_COSTS),
  };
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'SET_VIEW_MODE': {
      if (state.viewMode === action.viewMode) {
        return state;
      }
      persistSafely('view-mode', action.viewMode);
      const leavingList = action.viewMode !== 'list';
      return {
        ...state,
        viewMode: action.viewMode,
        isSelectionMode: leavingList ? false : state.isSelectionMode,
        selectedIds: leavingList && state.selectedIds.size > 0 ? new Set<string>() : state.selectedIds,
      };
    }

    case 'SAVE_VIEW_STATE': {
      const nextViewStates = {
        ...state.viewStates,
        [action.viewMode]: {
          ...state.viewStates[action.viewMode],
          ...action.state,
        } as ViewState,
      };
      persistSafely('view-states', nextViewStates);
      return { ...state, viewStates: nextViewStates };
    }

    case 'RESET_VIEW_STATE': {
      const nextViewStates = { ...state.viewStates };
      delete nextViewStates[action.viewMode];
      persistSafely('view-states', nextViewStates);
      return { ...state, viewStates: nextViewStates };
    }

    case 'SAVE_VIEW_PRESET': {
      const nextPresets = [...state.viewPresets, action.preset];
      persistSafely('view-presets', nextPresets);
      return { ...state, viewPresets: nextPresets };
    }

    case 'DELETE_VIEW_PRESET': {
      const nextPresets = state.viewPresets.filter(p => p.id !== action.presetId);
      persistSafely('view-presets', nextPresets);
      return { ...state, viewPresets: nextPresets };
    }

    case 'UPDATE_VIEW_PRESET': {
      const nextPresets = state.viewPresets.map(p =>
        p.id === action.presetId ? { ...p, ...action.updates, updatedAt: Date.now() } : p
      );
      persistSafely('view-presets', nextPresets);
      return { ...state, viewPresets: nextPresets };
    }

    case 'SET_SEARCH_QUERY': {
      if (state.searchQuery === action.query) return state;
      return { ...state, searchQuery: action.query };
    }

    case 'ADD_SEARCH_HISTORY': {
      const trimmed = action.query.trim();
      if (!trimmed || state.searchHistory.includes(trimmed)) return state;
      const nextHistory = [trimmed, ...state.searchHistory.slice(0, 9)];
      persistSafely('search-history', nextHistory);
      return { ...state, searchHistory: nextHistory };
    }

    case 'SAVE_SEARCH': {
      const nextSaved = [...state.savedSearches, action.search];
      persistSafely('saved-searches', nextSaved);
      return { ...state, savedSearches: nextSaved };
    }

    case 'RECORD_SEARCH_USE': {
      const nextSaved = state.savedSearches.map(s =>
        s.id === action.id ? { ...s, lastUsed: new Date().toISOString(), useCount: s.useCount + 1 } : s
      );
      persistSafely('saved-searches', nextSaved);
      return { ...state, savedSearches: nextSaved };
    }

    case 'DELETE_SEARCH': {
      const nextSaved = state.savedSearches.filter(s => s.id !== action.id);
      persistSafely('saved-searches', nextSaved);
      return { ...state, savedSearches: nextSaved };
    }

    case 'REQUEST_SORT': {
      const direction: 'ascending' | 'descending' =
        state.sortConfig.key === action.key && state.sortConfig.direction === 'ascending'
          ? 'descending'
          : 'ascending';
      return {
        ...state,
        sortConfig: { key: action.key, direction },
      };
    }

    case 'SET_SORT_CONFIG': {
      return { ...state, sortConfig: action.sortConfig };
    }

    case 'SET_FILTERS': {
      return { ...state, filters: action.filters };
    }

    case 'SET_ACTIVE_FILTER': {
      return { ...state, activeFilter: action.filter };
    }

    case 'SAVE_FILTER': {
      const nextSaved = [...state.savedFilters, action.savedFilter];
      persistSafely('saved-filters', nextSaved);
      return { ...state, savedFilters: nextSaved };
    }

    case 'RECORD_FILTER_USE': {
      const nextSaved = state.savedFilters.map(f =>
        f.id === action.id ? { ...f, lastUsed: new Date().toISOString() } : f
      );
      persistSafely('saved-filters', nextSaved);
      return { ...state, savedFilters: nextSaved };
    }

    case 'DELETE_FILTER': {
      const nextSaved = state.savedFilters.filter(f => f.id !== action.id);
      persistSafely('saved-filters', nextSaved);
      return { ...state, savedFilters: nextSaved };
    }

    case 'TOGGLE_SELECTION_MODE': {
      const nextMode = !state.isSelectionMode;
      return {
        ...state,
        isSelectionMode: nextMode,
        selectedIds: nextMode ? state.selectedIds : new Set<string>(),
      };
    }

    case 'SET_SELECTION_MODE': {
      if (state.isSelectionMode === action.enabled) return state;
      return {
        ...state,
        isSelectionMode: action.enabled,
        selectedIds: action.enabled ? state.selectedIds : new Set<string>(),
      };
    }

    case 'TOGGLE_SELECTION': {
      const nextSet = new Set(state.selectedIds);
      if (nextSet.has(action.id)) {
        nextSet.delete(action.id);
      } else {
        nextSet.add(action.id);
      }
      return { ...state, selectedIds: nextSet };
    }

    case 'SELECT_ALL': {
      return { ...state, selectedIds: new Set(action.ids) };
    }

    case 'CLEAR_SELECTION': {
      if (state.selectedIds.size === 0) return state;
      return { ...state, selectedIds: new Set<string>() };
    }

    case 'SET_SHARED_EXAM_COSTS': {
      const normalized = normalizeSharedExamCosts(action.costs);
      persistSafely('shared-exam-costs', normalized);
      return { ...state, sharedExamCosts: normalized };
    }

    default:
      return state;
  }
}

export interface WorkspaceStore {
  getState: () => WorkspaceState;
  dispatch: (action: WorkspaceAction) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createWorkspaceStore(initialState?: Partial<WorkspaceState>): WorkspaceStore {
  let state: WorkspaceState = {
    ...createInitialWorkspaceState(),
    ...initialState,
  };
  const listeners = new Set<() => void>();

  return {
    getState: () => state,
    dispatch: (action: WorkspaceAction) => {
      const nextState = workspaceReducer(state, action);
      if (nextState !== state) {
        state = nextState;
        listeners.forEach(listener => listener());
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// --- Pure query & filter evaluation helpers ---

function searchInField(
  fieldValue: string | null | undefined,
  searchValue: string,
  operator: ParsedSearchQuery['operator'] = 'contains',
  fuzzy?: boolean,
): boolean {
  if (!fieldValue) return false;
  const lowerField = fieldValue.toLowerCase();

  if (fuzzy) {
    return (
      lowerField.includes(searchValue) ||
      searchValue.split('').every(char => lowerField.includes(char))
    );
  }

  switch (operator) {
    case 'equals':
      return lowerField === searchValue;
    case 'startsWith':
      return lowerField.startsWith(searchValue);
    case 'endsWith':
      return lowerField.endsWith(searchValue);
    case 'contains':
    default:
      return lowerField.includes(searchValue);
  }
}

export function parseWorkspaceSearchQuery(query: string): ParsedSearchQuery[] {
  if (!query.trim()) return [];

  const parts: ParsedSearchQuery[] = [];
  const tokens = query.trim().split(/\s+/);
  let currentPart: ParsedSearchQuery = { value: '' };

  tokens.forEach(token => {
    if (token.includes(':')) {
      const [field, ...valueParts] = token.split(':');
      const value = valueParts.join(':');
      if (currentPart.value) parts.push(currentPart);
      currentPart = { field: field as SearchField, value, operator: 'contains' };
    } else if (token.startsWith('-') && token.length > 1) {
      if (currentPart.value) parts.push(currentPart);
      currentPart = { value: token.substring(1), exclude: true, operator: 'contains' };
    } else if (token.startsWith('"') && token.endsWith('"') && token.length > 2) {
      if (currentPart.value) parts.push(currentPart);
      currentPart = { value: token.slice(1, -1), operator: 'equals' };
    } else if (token.startsWith('~') && token.length > 1) {
      if (currentPart.value) parts.push(currentPart);
      currentPart = { value: token.substring(1), fuzzy: true, operator: 'contains' };
    } else if (currentPart.value) {
      currentPart.value += ' ' + token;
    } else {
      currentPart.value = token;
    }
  });

  if (currentPart.value) parts.push(currentPart);
  return parts.length > 0 ? parts : [{ value: query, operator: 'contains' }];
}

function matchesSearchParts(app: Application, parsedQueries: ParsedSearchQuery[]): boolean {
  return parsedQueries.every(part => {
    const { field, value, operator, exclude, fuzzy } = part;
    const lowerValue = value.toLowerCase();
    let matches = false;

    if (field && field !== 'all') {
      switch (field) {
        case 'universityName':
          matches = searchInField(app.universityName, lowerValue, operator, fuzzy);
          break;
        case 'programName':
          matches = searchInField(app.programName, lowerValue, operator, fuzzy);
          break;
        case 'department':
          matches = searchInField(app.department, lowerValue, operator, fuzzy);
          break;
        case 'location':
          matches = searchInField(app.location, lowerValue, operator, fuzzy);
          break;
        case 'status':
          matches = searchInField(app.status, lowerValue, operator, fuzzy);
          break;
        case 'tags':
          matches = app.tags?.some(tag => searchInField(tag, lowerValue, operator, fuzzy)) || false;
          break;
        case 'notes':
          matches = searchInField(app.notes, lowerValue, operator, fuzzy);
          break;
        case 'faculty':
          matches =
            app.facultyContacts?.some(
              f =>
                searchInField(f.name, lowerValue, operator, fuzzy) ||
                searchInField(f.researchArea, lowerValue, operator, fuzzy)
            ) || false;
          break;
        case 'recommender':
          matches =
            app.recommenders?.some(r => searchInField(r.name, lowerValue, operator, fuzzy)) || false;
          break;
      }
    } else {
      matches =
        searchInField(app.universityName, lowerValue, operator, fuzzy) ||
        searchInField(app.programName, lowerValue, operator, fuzzy) ||
        searchInField(app.department, lowerValue, operator, fuzzy) ||
        searchInField(app.location, lowerValue, operator, fuzzy) ||
        searchInField(app.notes, lowerValue, operator, fuzzy) ||
        app.tags?.some(tag => searchInField(tag, lowerValue, operator, fuzzy)) ||
        app.facultyContacts?.some(
          f =>
            searchInField(f.name, lowerValue, operator, fuzzy) ||
            searchInField(f.researchArea, lowerValue, operator, fuzzy)
        ) ||
        app.recommenders?.some(r => searchInField(r.name, lowerValue, operator, fuzzy)) ||
        false;
    }

    return exclude ? !matches : matches;
  });
}

function evaluateFilterCondition(app: Application, condition: FilterCondition): boolean {
  const { field, operator, value } = condition;

  switch (field) {
    case 'status':
      if (operator === 'equals') return app.status === value;
      if (operator === 'in') return Array.isArray(value) && value.includes(app.status);
      if (operator === 'notIn') return Array.isArray(value) && !value.includes(app.status);
      break;
    case 'programType':
      if (operator === 'equals') return app.programType === value;
      if (operator === 'in') return Array.isArray(value) && value.includes(app.programType);
      break;
    case 'deadline': {
      if (!app.deadline) return operator === 'equals' && value === null;
      const diffDays = getDaysUntil(app.deadline) ?? 0;
      if (operator === 'lessThan') return diffDays < value;
      if (operator === 'greaterThan') return diffDays > value;
      if (operator === 'between') {
        const [min, max] = value;
        return diffDays >= min && diffDays <= max;
      }
      break;
    }
    case 'tags':
      if (operator === 'contains') return app.tags?.includes(value) || false;
      if (operator === 'in') return Array.isArray(value) && value.some(tag => app.tags?.includes(tag));
      break;
    case 'fee':
      if (operator === 'lessThan') return app.applicationFee < value;
      if (operator === 'greaterThan') return app.applicationFee > value;
      if (operator === 'between') {
        const [min, max] = value;
        return app.applicationFee >= min && app.applicationFee <= max;
      }
      break;
    case 'universityName':
    case 'programName':
    case 'department':
    case 'location': {
      const fieldValue = app[field]?.toLowerCase() || '';
      const searchValue = String(value).toLowerCase();
      if (operator === 'contains') return fieldValue.includes(searchValue);
      if (operator === 'equals') return fieldValue === searchValue;
      break;
    }
    case 'documentStatus': {
      const docType = value?.type;
      const docStatus = value?.status;
      const doc = app.documents[docType as keyof typeof app.documents];
      if (!doc) return false;
      if (operator === 'equals') return doc.status === docStatus;
      if (operator === 'in') return Array.isArray(docStatus) && docStatus.includes(doc.status);
      break;
    }
    case 'facultyContactStatus':
      if (operator === 'equals') return app.facultyContacts?.some(f => f.contactStatus === value) || false;
      if (operator === 'in') return app.facultyContacts?.some(f => Array.isArray(value) && value.includes(f.contactStatus)) || false;
      break;
    case 'recommenderStatus':
      if (operator === 'equals') return app.recommenders?.some(r => r.status === value) || false;
      if (operator === 'in') return app.recommenders?.some(r => Array.isArray(value) && value.includes(r.status)) || false;
      break;
    case 'hasFinancialOffer':
      if (operator === 'equals') return (app.financialOffer?.received || false) === value;
      break;
    case 'admissionChance':
      if (!app.admissionChance) return false;
      if (operator === 'greaterThan') return app.admissionChance > value;
      if (operator === 'lessThan') return app.admissionChance < value;
      if (operator === 'between') {
        const [min, max] = value;
        return app.admissionChance >= min && app.admissionChance <= max;
      }
      break;
    case 'isR1':
      if (operator === 'equals') return app.isR1 === value;
      break;
  }

  return false;
}

export function evaluateFilterGroup(app: Application, filter: FilterGroup): boolean {
  const conditionResults = filter.conditions.map(cond => evaluateFilterCondition(app, cond));
  const groupResults = filter.groups?.map(group => evaluateFilterGroup(app, group)) || [];
  const results = [...conditionResults, ...groupResults];

  if (filter.operator === 'AND') return results.every(Boolean);
  if (filter.operator === 'OR') return results.some(Boolean);
  if (filter.operator === 'NOT') return !results.some(Boolean);
  return true;
}

export function selectFilteredAndSortedApplications(
  applications: Application[],
  criteria: {
    searchQuery: string;
    sortConfig: SortConfig;
    filters: FilterState;
    activeFilter: FilterGroup | null;
  },
): Application[] {
  const { searchQuery, sortConfig, filters, activeFilter } = criteria;
  const parsedSearch = parseWorkspaceSearchQuery(searchQuery);

  const filtered = applications.filter(app => {
    if (activeFilter && !evaluateFilterGroup(app, activeFilter)) {
      return false;
    }

    if (parsedSearch.length > 0 && !matchesSearchParts(app, parsedSearch)) {
      return false;
    }

    if (filters.status !== 'all' && app.status !== filters.status) return false;
    if (filters.programType !== 'all' && app.programType !== filters.programType) return false;
    if (filters.tags.length > 0 && !filters.tags.some(tag => app.tags?.includes(tag))) return false;
    if (filters.feeMax !== null && app.applicationFee > filters.feeMax) return false;

    if (filters.deadlineRange !== 'all') {
      if (!app.deadline) return false;
      const diffDays = getDaysUntil(app.deadline) ?? 0;
      if (filters.deadlineRange === 'overdue' && diffDays >= 0) return false;
      if (filters.deadlineRange === 'week' && (diffDays < 0 || diffDays > 7)) return false;
      if (filters.deadlineRange === 'month' && (diffDays < 0 || diffDays > 30)) return false;
    }

    return true;
  });

  const sortableItems = [...filtered];
  if (sortConfig.key) {
    sortableItems.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;

      const valA = a[sortConfig.key];
      const valB = b[sortConfig.key];

      let comparison = 0;
      if (sortConfig.key === 'deadline') {
        const dateA = valA ? new Date(valA as string).getTime() : (sortConfig.direction === 'ascending' ? Infinity : -Infinity);
        const dateB = valB ? new Date(valB as string).getTime() : (sortConfig.direction === 'ascending' ? Infinity : -Infinity);
        comparison = dateA - dateB;
      } else {
        const strA = String(valA || '');
        const strB = String(valB || '');
        if (strA > strB) comparison = 1;
        else if (strA < strB) comparison = -1;
      }

      return sortConfig.direction === 'ascending' ? comparison : -comparison;
    });
  }

  return sortableItems;
}

// --- React Context + Granular Selector Hooks ---

const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

export const WorkspaceStoreProvider: React.FC<{
  store?: WorkspaceStore;
  initialState?: Partial<WorkspaceState>;
  children: React.ReactNode;
}> = ({ store: providedStore, initialState, children }) => {
  const storeRef = useRef<WorkspaceStore | null>(providedStore ?? null);
  if (!storeRef.current) {
    storeRef.current = createWorkspaceStore(initialState);
  }

  return (
    <WorkspaceStoreContext.Provider value={storeRef.current}>
      {children}
    </WorkspaceStoreContext.Provider>
  );
};

export function useOptionalWorkspaceStore(): WorkspaceStore | null {
  return useContext(WorkspaceStoreContext);
}

export function useWorkspaceStore(): WorkspaceStore {
  const store = useContext(WorkspaceStoreContext);
  if (!store) {
    throw new Error('useWorkspaceStore must be used within a WorkspaceStoreProvider');
  }
  return store;
}

export function useWorkspaceSelector<T>(selector: (state: WorkspaceState) => T): T {
  const store = useWorkspaceStore();
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}

export function useOptionalWorkspaceSelector<T>(
  selector: (state: WorkspaceState) => T,
  fallback: T,
): T {
  const store = useContext(WorkspaceStoreContext);
  const subscribe = store ? store.subscribe : () => () => {};
  const getSnapshot = store ? () => selector(store.getState()) : () => fallback;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useWorkspaceActions() {
  const store = useWorkspaceStore();

  return useMemo(() => ({
    setViewMode: (viewMode: ViewMode) => store.dispatch({ type: 'SET_VIEW_MODE', viewMode }),
    saveViewState: (viewMode: ViewMode, state: Partial<ViewState>) =>
      store.dispatch({ type: 'SAVE_VIEW_STATE', viewMode, state }),
    resetViewState: (viewMode: ViewMode) => store.dispatch({ type: 'RESET_VIEW_STATE', viewMode }),
    saveViewPreset: (viewMode: ViewMode, name: string, state: ViewState): string => {
      const preset: ViewPreset = {
        id: crypto.randomUUID(),
        name,
        viewMode,
        state,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.dispatch({ type: 'SAVE_VIEW_PRESET', preset });
      return preset.id;
    },
    loadViewPreset: (viewMode: ViewMode, presetId: string): boolean => {
      const preset = store.getState().viewPresets.find(p => p.id === presetId);
      if (preset && preset.viewMode === viewMode) {
        store.dispatch({ type: 'SAVE_VIEW_STATE', viewMode, state: preset.state });
        if (preset.state.sortConfig) {
          store.dispatch({ type: 'SET_SORT_CONFIG', sortConfig: preset.state.sortConfig });
        }
        if (typeof preset.state.searchQuery === 'string') {
          store.dispatch({ type: 'SET_SEARCH_QUERY', query: preset.state.searchQuery });
        }
        return true;
      }
      return false;
    },
    deleteViewPreset: (presetId: string) => store.dispatch({ type: 'DELETE_VIEW_PRESET', presetId }),
    updateViewPreset: (presetId: string, updates: Partial<ViewPreset>) =>
      store.dispatch({ type: 'UPDATE_VIEW_PRESET', presetId, updates }),
    setSearchQuery: (query: string) => store.dispatch({ type: 'SET_SEARCH_QUERY', query }),
    addSearchHistory: (query: string) => store.dispatch({ type: 'ADD_SEARCH_HISTORY', query }),
    saveSearch: (name: string, query: string): string => {
      const newSearch: SearchQuery = {
        id: crypto.randomUUID(),
        name,
        query,
        createdAt: new Date().toISOString(),
        useCount: 0,
      };
      store.dispatch({ type: 'SAVE_SEARCH', search: newSearch });
      return newSearch.id;
    },
    loadSearch: (id: string): string | null => {
      const saved = store.getState().savedSearches.find(s => s.id === id);
      if (!saved) return null;
      store.dispatch({ type: 'RECORD_SEARCH_USE', id });
      store.dispatch({ type: 'SET_SEARCH_QUERY', query: saved.query });
      return saved.query;
    },
    deleteSearch: (id: string) => store.dispatch({ type: 'DELETE_SEARCH', id }),
    requestSort: (key: SortKey) => store.dispatch({ type: 'REQUEST_SORT', key }),
    setSortConfig: (sortConfig: SortConfig) => store.dispatch({ type: 'SET_SORT_CONFIG', sortConfig }),
    setFilters: (filters: FilterState) => store.dispatch({ type: 'SET_FILTERS', filters }),
    setActiveFilter: (filter: FilterGroup | null) => store.dispatch({ type: 'SET_ACTIVE_FILTER', filter }),
    clearFilter: () => store.dispatch({ type: 'SET_ACTIVE_FILTER', filter: null }),
    saveFilter: (name: string, filter: FilterGroup): string => {
      const savedFilter: SavedFilter = {
        id: crypto.randomUUID(),
        name,
        filter,
        createdAt: new Date().toISOString(),
      };
      store.dispatch({ type: 'SAVE_FILTER', savedFilter });
      return savedFilter.id;
    },
    loadFilter: (id: string): SavedFilter | null => {
      const found = store.getState().savedFilters.find(f => f.id === id);
      if (!found) return null;
      store.dispatch({ type: 'SET_ACTIVE_FILTER', filter: found.filter });
      store.dispatch({ type: 'RECORD_FILTER_USE', id });
      return found;
    },
    deleteFilter: (id: string) => store.dispatch({ type: 'DELETE_FILTER', id }),
    toggleSelectionMode: () => store.dispatch({ type: 'TOGGLE_SELECTION_MODE' }),
    setSelectionMode: (enabled: boolean) => store.dispatch({ type: 'SET_SELECTION_MODE', enabled }),
    toggleSelection: (id: string) => store.dispatch({ type: 'TOGGLE_SELECTION', id }),
    selectAll: (ids: string[]) => store.dispatch({ type: 'SELECT_ALL', ids }),
    clearSelection: () => store.dispatch({ type: 'CLEAR_SELECTION' }),
    setSharedExamCosts: (costs: SharedExamCosts) => store.dispatch({ type: 'SET_SHARED_EXAM_COSTS', costs }),
  }), [store]);
}
