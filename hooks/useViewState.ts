import { useLocalStorage } from './useLocalStorage';
import { SortConfig } from './useSortAndFilter';
import { FilterState } from './useSortAndFilter';
import { useOptionalWorkspaceSelector, useOptionalWorkspaceStore } from '../contexts/WorkspaceStoreContext';

export type ViewMode = 'list' | 'kanban' | 'calendar' | 'budget' | 'faculty' | 'recommenders' | 'timeline';

export interface ViewState {
  sortConfig: SortConfig;
  filters: FilterState;
  searchQuery: string;
  columnWidths?: { [key: string]: number };
  visibleColumns?: string[];
  columnOrder?: string[];
}

export interface ViewPreset {
  id: string;
  name: string;
  viewMode: ViewMode;
  state: ViewState;
  createdAt: number;
  updatedAt: number;
}

export const useViewState = (viewMode: ViewMode) => {
  const store = useOptionalWorkspaceStore();
  const storeViewStates = useOptionalWorkspaceSelector(s => s.viewStates, {});
  const storeViewPresets = useOptionalWorkspaceSelector(s => s.viewPresets, []);

  const [localViewStates, setLocalViewStates] = useLocalStorage<{ [key in ViewMode]?: ViewState }>('view-states', {});
  const [localViewPresets, setLocalViewPresets] = useLocalStorage<ViewPreset[]>('view-presets', []);

  const viewStates = store ? storeViewStates : localViewStates;
  const viewPresets = store ? storeViewPresets : localViewPresets;

  const getViewState = (): ViewState | undefined => {
    return viewStates[viewMode];
  };

  const saveViewState = (state: Partial<ViewState>) => {
    if (store) {
      store.dispatch({ type: 'SAVE_VIEW_STATE', viewMode, state });
      return;
    }
    setLocalViewStates(prev => ({
      ...prev,
      [viewMode]: {
        ...prev[viewMode],
        ...state,
      } as ViewState,
    }));
  };

  const resetViewState = () => {
    if (store) {
      store.dispatch({ type: 'RESET_VIEW_STATE', viewMode });
      return;
    }
    setLocalViewStates(prev => {
      const newStates = { ...prev };
      delete newStates[viewMode];
      return newStates;
    });
  };

  const savePreset = (name: string, state: ViewState): string => {
    const preset: ViewPreset = {
      id: crypto.randomUUID(),
      name,
      viewMode,
      state,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (store) {
      store.dispatch({ type: 'SAVE_VIEW_PRESET', preset });
    } else {
      setLocalViewPresets(prev => [...prev, preset]);
    }
    return preset.id;
  };

  const loadPreset = (presetId: string): boolean => {
    const preset = viewPresets.find(p => p.id === presetId);
    if (preset && preset.viewMode === viewMode) {
      saveViewState(preset.state);
      return true;
    }
    return false;
  };

  const deletePreset = (presetId: string) => {
    if (store) {
      store.dispatch({ type: 'DELETE_VIEW_PRESET', presetId });
      return;
    }
    setLocalViewPresets(prev => prev.filter(p => p.id !== presetId));
  };

  const updatePreset = (presetId: string, updates: Partial<ViewPreset>) => {
    if (store) {
      store.dispatch({ type: 'UPDATE_VIEW_PRESET', presetId, updates });
      return;
    }
    setLocalViewPresets(prev =>
      prev.map(p => (p.id === presetId ? { ...p, ...updates, updatedAt: Date.now() } : p))
    );
  };

  const getPresetsForView = (): ViewPreset[] => {
    return viewPresets.filter(p => p.viewMode === viewMode);
  };

  return {
    getViewState,
    saveViewState,
    resetViewState,
    savePreset,
    loadPreset,
    deletePreset,
    updatePreset,
    getPresetsForView,
    allPresets: viewPresets,
  };
};
