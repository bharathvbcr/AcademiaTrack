import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { ApplicationStatus } from '../types';
import { STATUS_COLORS, STATUS_LABELS } from '../constants';
import {
  buildDefaultStatusConfig,
  KanbanStatusConfig,
  useKanbanConfig,
} from '../hooks/useKanbanConfig';

export const NEUTRAL_STATUS_COLOR = 'bg-zinc-500/15 text-zinc-300 border border-zinc-500/30';
export const ORPHANED_CUSTOM_STATUS_LABEL = 'Custom Status';

const isBuiltInStatus = (statusId: string): statusId is ApplicationStatus =>
  Object.prototype.hasOwnProperty.call(STATUS_LABELS, statusId);

export interface StatusRegistryContextType {
  statuses: KanbanStatusConfig[];
  statusConfig: KanbanStatusConfig[];
  customStatuses: KanbanStatusConfig[];
  getStatusById: (statusId: ApplicationStatus | string) => KanbanStatusConfig | undefined;
  getStatusLabel: (statusId: ApplicationStatus | string) => string;
  getStatusColor: (statusId: ApplicationStatus | string) => string;
  isCustomStatus: (statusId: ApplicationStatus | string) => boolean;
  addCustomStatus: (name: string, color: string) => string;
  updateStatus: (id: string, updates: Partial<KanbanStatusConfig>) => void;
  deleteStatus: (id: string) => void;
  reorderStatuses: (statusIds: string[]) => void;
  toggleStatusVisibility: (id: string) => void;
}

const buildLookupHelpers = (orderedStatuses: KanbanStatusConfig[]) => {
  const byId = new Map<string, KanbanStatusConfig>();
  orderedStatuses.forEach(item => {
    byId.set(item.id, item);
    byId.set(item.status, item);
  });

  const getStatusById = (statusId: ApplicationStatus | string): KanbanStatusConfig | undefined =>
    byId.get(statusId);

  const getStatusLabel = (statusId: ApplicationStatus | string): string => {
    const configured = byId.get(statusId);
    if (configured?.name) {
      return configured.name;
    }
    if (isBuiltInStatus(statusId)) {
      return STATUS_LABELS[statusId];
    }
    if (typeof statusId === 'string' && statusId.startsWith('custom-')) {
      return ORPHANED_CUSTOM_STATUS_LABEL;
    }
    return statusId || ORPHANED_CUSTOM_STATUS_LABEL;
  };

  const getStatusColor = (statusId: ApplicationStatus | string): string => {
    const configured = byId.get(statusId);
    if (configured?.color) {
      return configured.color;
    }
    if (isBuiltInStatus(statusId)) {
      return STATUS_COLORS[statusId];
    }
    return NEUTRAL_STATUS_COLOR;
  };

  const isCustomStatus = (statusId: ApplicationStatus | string): boolean => {
    const configured = byId.get(statusId);
    if (configured) {
      return Boolean(configured.isCustom);
    }
    if (isBuiltInStatus(statusId)) {
      return false;
    }
    return typeof statusId === 'string' && statusId.startsWith('custom-');
  };

  return { getStatusById, getStatusLabel, getStatusColor, isCustomStatus };
};

const defaultStatuses = buildDefaultStatusConfig();
const defaultHelpers = buildLookupHelpers(defaultStatuses);

const fallbackContextValue: StatusRegistryContextType = {
  statuses: defaultStatuses,
  statusConfig: defaultStatuses,
  customStatuses: [],
  ...defaultHelpers,
  addCustomStatus: () => '',
  updateStatus: () => {},
  deleteStatus: () => {},
  reorderStatuses: () => {},
  toggleStatusVisibility: () => {},
};

const StatusRegistryContext = createContext<StatusRegistryContextType | undefined>(undefined);

export const useStatusRegistryState = (): StatusRegistryContextType => {
  const {
    statusConfig,
    customStatuses,
    addCustomStatus,
    updateStatus,
    deleteStatus,
    reorderStatuses,
    toggleStatusVisibility,
  } = useKanbanConfig();

  const statuses = useMemo(
    () => [...statusConfig].sort((a, b) => a.order - b.order),
    [statusConfig]
  );

  const lookup = useMemo(() => buildLookupHelpers(statuses), [statuses]);

  const getStatusById = useCallback(
    (statusId: ApplicationStatus | string) => lookup.getStatusById(statusId),
    [lookup]
  );

  const getStatusLabel = useCallback(
    (statusId: ApplicationStatus | string) => lookup.getStatusLabel(statusId),
    [lookup]
  );

  const getStatusColor = useCallback(
    (statusId: ApplicationStatus | string) => lookup.getStatusColor(statusId),
    [lookup]
  );

  const isCustomStatus = useCallback(
    (statusId: ApplicationStatus | string) => lookup.isCustomStatus(statusId),
    [lookup]
  );

  return useMemo(
    () => ({
      statuses,
      statusConfig: statuses,
      customStatuses,
      getStatusById,
      getStatusLabel,
      getStatusColor,
      isCustomStatus,
      addCustomStatus,
      updateStatus,
      deleteStatus,
      reorderStatuses,
      toggleStatusVisibility,
    }),
    [
      statuses,
      customStatuses,
      getStatusById,
      getStatusLabel,
      getStatusColor,
      isCustomStatus,
      addCustomStatus,
      updateStatus,
      deleteStatus,
      reorderStatuses,
      toggleStatusVisibility,
    ]
  );
};

const ManagedStatusRegistryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const value = useStatusRegistryState();
  return (
    <StatusRegistryContext.Provider value={value}>
      {children}
    </StatusRegistryContext.Provider>
  );
};

export const StatusRegistryProvider: React.FC<{
  value?: StatusRegistryContextType;
  children: React.ReactNode;
}> = ({ value, children }) => {
  if (value) {
    return (
      <StatusRegistryContext.Provider value={value}>
        {children}
      </StatusRegistryContext.Provider>
    );
  }
  return <ManagedStatusRegistryProvider>{children}</ManagedStatusRegistryProvider>;
};

export const useStatusRegistryContext = (): StatusRegistryContextType => {
  const context = useContext(StatusRegistryContext);
  return context ?? fallbackContextValue;
};
