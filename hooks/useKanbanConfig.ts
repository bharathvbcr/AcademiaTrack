import { useCallback, useEffect, useMemo } from 'react';
import { useLocalStorage } from './useLocalStorage';
import { ApplicationStatus } from '../types';
import { STATUS_OPTIONS, STATUS_COLORS, STATUS_LABELS } from '../constants';

export interface KanbanStatusConfig {
  id: string;
  name: string;
  status: ApplicationStatus | string; // Can be custom status
  color: string;
  order: number;
  isCustom?: boolean; // True for user-created statuses
}

export const buildDefaultStatusConfig = (): KanbanStatusConfig[] =>
  STATUS_OPTIONS.map((status, index) => ({
    id: status,
    name: STATUS_LABELS[status],
    status: status,
    color: STATUS_COLORS[status],
    order: index,
    isCustom: false,
  }));

export const useKanbanConfig = () => {
  const [customStatuses, setCustomStatuses] = useLocalStorage<KanbanStatusConfig[]>('kanban-custom-statuses', []);
  const [statusConfig, setStatusConfig] = useLocalStorage<KanbanStatusConfig[]>('kanban-status-config', []);

  // Persist the default config once, in an effect — never write state during
  // render (which resolvedStatusConfig is computed from).
  useEffect(() => {
    if (statusConfig.length === 0) {
      setStatusConfig(buildDefaultStatusConfig());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusConfig.length]);

  // Pure derived config: returns the persisted config, or computed defaults until the
  // effect above has stored them.
  const resolvedStatusConfig = useMemo<KanbanStatusConfig[]>(
    () => (statusConfig.length === 0 ? buildDefaultStatusConfig() : statusConfig),
    [statusConfig]
  );

  const addCustomStatus = useCallback((name: string, color: string): string => {
    const customId = `custom-${crypto.randomUUID()}`;
    const base = statusConfig.length === 0 ? buildDefaultStatusConfig() : statusConfig;
    const maxOrder = Math.max(...base.map(s => s.order), -1);
    const newStatus: KanbanStatusConfig = {
      id: customId,
      name,
      status: customId,
      color,
      order: maxOrder + 1,
      isCustom: true,
    };
    setCustomStatuses(prevCustom => [...prevCustom, newStatus]);
    setStatusConfig(prev => {
      const current = prev.length === 0 ? buildDefaultStatusConfig() : prev;
      return [...current, newStatus].sort((a, b) => a.order - b.order);
    });
    return customId;
  }, [setCustomStatuses, setStatusConfig, statusConfig]);

  const updateStatus = useCallback((id: string, updates: Partial<KanbanStatusConfig>) => {
    const base = statusConfig.length === 0 ? buildDefaultStatusConfig() : statusConfig;
    const target = base.find(s => s.id === id);
    if (target?.isCustom || updates.isCustom) {
      setCustomStatuses(prevCustom => prevCustom.map(s => s.id === id ? { ...s, ...updates } : s));
    }
    setStatusConfig(prev => {
      const current = prev.length === 0 ? buildDefaultStatusConfig() : prev;
      return current.map(s => s.id === id ? { ...s, ...updates } : s);
    });
  }, [setCustomStatuses, setStatusConfig, statusConfig]);

  const deleteStatus = useCallback((id: string) => {
    const base = statusConfig.length === 0 ? buildDefaultStatusConfig() : statusConfig;
    const target = base.find(s => s.id === id);
    if (target?.isCustom) {
      setCustomStatuses(prevCustom => prevCustom.filter(s => s.id !== id));
    }
    setStatusConfig(prev => {
      const current = prev.length === 0 ? buildDefaultStatusConfig() : prev;
      return current.filter(s => s.id !== id);
    });
  }, [setCustomStatuses, setStatusConfig, statusConfig]);

  const reorderStatuses = useCallback((statusIds: string[]) => {
    setStatusConfig(prev => {
      const base = prev.length === 0 ? buildDefaultStatusConfig() : prev;
      const statusMap = new Map(base.map(s => [s.id, s]));
      return statusIds.map((id, index) => {
        const status = statusMap.get(id);
        return status ? { ...status, order: index } : null;
      }).filter((s): s is KanbanStatusConfig => s !== null);
    });
  }, [setStatusConfig]);

  const toggleStatusVisibility = useCallback((id: string) => {
    // For now, we'll just remove from config (can be restored later)
    // In a full implementation, we'd add a `visible` property
    const status = resolvedStatusConfig.find(s => s.id === id);
    if (status) {
      // Toggle by removing/adding
      const isVisible = statusConfig.some(s => s.id === id);
      if (isVisible) {
        setStatusConfig(prev => prev.filter(s => s.id !== id));
      } else {
        // Restore from defaults or custom
        const toRestore = status.isCustom
          ? customStatuses.find(s => s.id === id)
          : STATUS_OPTIONS.findIndex(s => s === status.status) >= 0
            ? {
                id: status.status,
                name: STATUS_LABELS[status.status as ApplicationStatus],
                status: status.status,
                color: STATUS_COLORS[status.status as ApplicationStatus],
                order: status.order,
                isCustom: false,
              }
            : null;
        if (toRestore) {
          setStatusConfig(prev => [...prev, toRestore].sort((a, b) => a.order - b.order));
        }
      }
    }
  }, [customStatuses, resolvedStatusConfig, setStatusConfig, statusConfig]);

  return {
    statusConfig: resolvedStatusConfig,
    customStatuses,
    addCustomStatus,
    updateStatus,
    deleteStatus,
    reorderStatuses,
    toggleStatusVisibility,
  };
};
