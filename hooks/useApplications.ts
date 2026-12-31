import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Application,
  FacultyContact,
  GlobalRecommender,
  Recommender,
  RecommenderStatus,
  ApplicationStatus,
  ProgramType,
  DocumentStatus,
  DocumentLoadStatus,
  RecoverySnapshot,
  LoadDocumentResult,
} from '../types';
import { useDebounce } from './useDebounce';
import { CURRENT_DATA_VERSION, migrateData } from '../utils/dataMigration';
import { createDefaultApplication, ensureApplicationDefaults } from '../utils/applicationDefaults';
import { syncGlobalRecommenderLinks } from '../utils/recommenderUtils';
import { useUndoRedo } from './useUndoRedo';
import { getStorageItem } from '../utils/browserStorage';
import { getStorageAdapter } from '../utils/storageAdapter';
import { ToastType } from './useToast';
import {
  DuplicateStrategy,
  ImportTargetField,
  resolveMergeApplications,
} from '../utils/importParser';

export interface MergeApplicationsOptions {
  strategy?: DuplicateStrategy;
  matchById?: boolean;
  mappedFields?: Set<ImportTargetField>;
}

export interface MergeApplicationsSummary {
  added: number;
  updated: number;
  skipped: number;
}

export interface StorageRecoveryState {
  status: DocumentLoadStatus | null;
  isQuarantined: boolean;
  isRecoveryModalOpen: boolean;
  error: string | null;
  quarantinedSnapshot: RecoverySnapshot | null;
  snapshots: RecoverySnapshot[];
  loadedVersion: number;
  currentVersion: number;
  isNewerVersion: boolean;
  isBusy: boolean;
  restoreSnapshot: (snapshotId: string) => Promise<void>;
  exportSnapshot: (snapshotId: string) => Promise<void>;
  startFresh: () => Promise<void>;
  openRecoveryModal: () => void;
  dismissRecoveryModal: () => void;
  reloadDocument: () => Promise<void>;
}

const isNonRetryableSaveError = (error: unknown): boolean => {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /stale fingerprint|Conflict:|Version downgrade|Refusing to overwrite corrupt/i.test(message);
};

interface WorkspaceState {
  applications: Application[];
  recommenders: GlobalRecommender[];
}

const EMPTY_WORKSPACE: WorkspaceState = {
  applications: [],
  recommenders: [],
};

export const useApplications = (showToast?: (type: ToastType, message: string, title?: string) => void) => {
  const {
    state: workspace,
    setState: setWorkspace,
    undo,
    redo,
    canUndo,
    canRedo,
    reset,
  } = useUndoRedo<WorkspaceState>(EMPTY_WORKSPACE);
  const { applications, recommenders } = workspace;
  const [isLoaded, setIsLoaded] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [loadStatus, setLoadStatus] = useState<DocumentLoadStatus | null>(null);
  const [loadedVersion, setLoadedVersion] = useState<number>(CURRENT_DATA_VERSION);
  const [quarantineError, setQuarantineError] = useState<string | null>(null);
  const [quarantinedSnapshot, setQuarantinedSnapshot] = useState<RecoverySnapshot | null>(null);
  const [recoverySnapshots, setRecoverySnapshots] = useState<RecoverySnapshot[]>([]);
  const [isRecoveryModalOpen, setIsRecoveryModalOpen] = useState(false);
  const [isRecoveryBusy, setIsRecoveryBusy] = useState(false);

  const fingerprintRef = useRef<string>('absent');
  const envelopeRef = useRef<Record<string, unknown> | null>(null);
  const loadedVersionRef = useRef<number>(CURRENT_DATA_VERSION);
  const isQuarantinedRef = useRef<boolean>(false);
  const hasUserMutatedRef = useRef<boolean>(false);
  const lastSavedWorkspaceRef = useRef<WorkspaceState>(workspace);
  // Settles when the newest queued save does. Never rejects.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const debouncedWorkspace = useDebounce(workspace, 1000);

  const setApplications = React.useCallback(
    (updater: Application[] | ((prevApps: Application[]) => Application[])) => {
      setWorkspace(prev => {
        const nextApps = typeof updater === 'function' ? updater(prev.applications) : updater;
        if (nextApps === prev.applications) return prev;
        return {
          applications: nextApps,
          recommenders: syncGlobalRecommenderLinks(nextApps, prev.recommenders),
        };
      });
    },
    [setWorkspace]
  );

  const applyLoadedResult = useCallback(
    (result: LoadDocumentResult) => {
      fingerprintRef.current = result.fingerprint;
      envelopeRef.current = result.envelope;
      loadedVersionRef.current = result.loadedVersion;
      setLoadStatus(result.status);
      setLoadedVersion(result.loadedVersion);

      if (result.status === 'quarantined') {
        isQuarantinedRef.current = true;
        setCanPersist(false);
        setQuarantineError(result.error ?? 'Stored application data could not be loaded.');
        setQuarantinedSnapshot(result.quarantinedSnapshot ?? null);
        setRecoverySnapshots(result.recoverySnapshots ?? []);
        setIsRecoveryModalOpen(true);
        return;
      }

      isQuarantinedRef.current = false;
      setQuarantineError(null);
      setQuarantinedSnapshot(null);
      setRecoverySnapshots([]);
      setIsRecoveryModalOpen(false);

      if (result.document && (result.status !== 'empty' || !hasUserMutatedRef.current)) {
        const normalizedApps = result.document.applications.map(ensureApplicationDefaults);
        const syncedRecommenders = syncGlobalRecommenderLinks(
          normalizedApps,
          Array.isArray(result.document.recommenders)
            ? (result.document.recommenders as GlobalRecommender[])
            : []
        );
        const nextWorkspace: WorkspaceState = {
          applications: normalizedApps,
          recommenders: syncedRecommenders,
        };
        lastSavedWorkspaceRef.current = nextWorkspace;
        reset(nextWorkspace);
      }
      setCanPersist(true);
    },
    [reset]
  );

  // Load data on mount
  useEffect(() => {
    let isMounted = true;
    const loadApplications = async () => {
      let retries = 3;
      while (retries > 0) {
        try {
          const adapter = getStorageAdapter();
          const result = await adapter.loadDocument();
          if (isMounted) {
            applyLoadedResult(result);
            setIsLoaded(true);
          }
          return;
        } catch (e) {
          console.error(`Failed to load applications (${4 - retries}/3):`, e);
          retries--;
          if (retries === 0) {
            console.error('Failed to load applications after retries, starting with empty state');
            if (isMounted) setIsLoaded(true);
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 1000 * (4 - retries)));
        }
      }
    };
    loadApplications();
    return () => { isMounted = false; };
  }, [applyLoadedResult]);

  // Save data whenever debounced workspace changes
  useEffect(() => {
    if (!isLoaded) return;
    if (!canPersist) return;
    if (isQuarantinedRef.current) return;
    if (debouncedWorkspace !== workspace) return;
    if (!hasUserMutatedRef.current && debouncedWorkspace === lastSavedWorkspaceRef.current) return;

    let retryTimeoutId: ReturnType<typeof setTimeout> | undefined;

    const writeWorkspace = async () => {
      // The document may have been quarantined while this save was queued.
      if (isQuarantinedRef.current) return;
      const adapter = getStorageAdapter();
      const result = await adapter.saveDocument({
        applications: debouncedWorkspace.applications,
        envelope: {
          ...(envelopeRef.current ?? {}),
          recommenders: debouncedWorkspace.recommenders,
        },
        expectedFingerprint: fingerprintRef.current,
        loadedVersion: loadedVersionRef.current,
      });
      fingerprintRef.current = result.fingerprint;
      envelopeRef.current = result.envelope;
      loadedVersionRef.current = result.version;
      lastSavedWorkspaceRef.current = debouncedWorkspace;
      setLoadedVersion(result.version);
    };

    // One save at a time: each write needs the fingerprint the previous one returned,
    // or an edit made during a slow save is rejected as an external change.
    const performSave = (): Promise<void> => {
      const save = saveQueueRef.current.then(writeWorkspace);
      saveQueueRef.current = save.catch(() => {});
      return save;
    };

    const handleSaveError = (error: unknown) => {
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        showToast?.('error', 'Storage is full. Your changes could not be saved. Consider exporting your data.', 'Storage Full');
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (/stale fingerprint|Conflict:/i.test(message)) {
        showToast?.('error', 'Your data file was modified externally. Reload to avoid overwriting external changes.', 'Save Conflict');
        return;
      }
      if (/Version downgrade/i.test(message)) {
        showToast?.('error', message, 'Version Conflict');
        return;
      }
      console.error('Failed to save applications:', error);
    };

    const saveData = async () => {
      try {
        if (getStorageItem('auto-save-enabled') === 'false') {
          return;
        }
        await performSave();
      } catch (error) {
        if (isNonRetryableSaveError(error)) {
          handleSaveError(error);
          return;
        }
        console.error('Failed to save applications:', error);
        retryTimeoutId = setTimeout(() => {
          if (isQuarantinedRef.current) return;
          performSave().catch(retryError => {
            handleSaveError(retryError);
          });
        }, 1000);
      }
    };

    saveData();

    return () => {
      if (retryTimeoutId !== undefined) clearTimeout(retryTimeoutId);
    };
  }, [workspace, canPersist, debouncedWorkspace, isLoaded, showToast]);

  const enablePersistenceIfAllowed = useCallback(() => {
    hasUserMutatedRef.current = true;
    if (!isQuarantinedRef.current) {
      setCanPersist(true);
    }
  }, []);

  const restoreSnapshot = useCallback(
    async (snapshotId: string) => {
      setIsRecoveryBusy(true);
      try {
        const adapter = getStorageAdapter();
        const result = await adapter.restoreRecoverySnapshot(snapshotId);
        hasUserMutatedRef.current = false;
        applyLoadedResult(result);
        showToast?.('success', 'Backup restored successfully.', 'Recovery Complete');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        showToast?.('error', message, 'Restore Failed');
        throw error;
      } finally {
        setIsRecoveryBusy(false);
      }
    },
    [applyLoadedResult, showToast]
  );

  const exportSnapshot = useCallback(
    async (snapshotId: string) => {
      try {
        const adapter = getStorageAdapter();
        const raw = await adapter.readRecoverySnapshot(snapshotId);
        const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = snapshotId.endsWith('.json') ? snapshotId : `${snapshotId}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast?.('success', `Exported ${link.download}`, 'Snapshot Exported');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        showToast?.('error', message, 'Export Failed');
        throw error;
      }
    },
    [showToast]
  );

  const startFresh = useCallback(async () => {
    setIsRecoveryBusy(true);
    try {
      const adapter = getStorageAdapter();
      const result = await adapter.startFresh(fingerprintRef.current);
      hasUserMutatedRef.current = false;
      applyLoadedResult(result);
      showToast?.('info', 'Started with a fresh empty workspace. Quarantined files remain preserved.', 'Workspace Reset');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast?.('error', message, 'Reset Failed');
      throw error;
    } finally {
      setIsRecoveryBusy(false);
    }
  }, [applyLoadedResult, showToast]);

  const reloadDocument = useCallback(async () => {
    setIsRecoveryBusy(true);
    try {
      const adapter = getStorageAdapter();
      const result = await adapter.loadDocument();
      hasUserMutatedRef.current = false;
      applyLoadedResult(result);
    } finally {
      setIsRecoveryBusy(false);
    }
  }, [applyLoadedResult]);

  const openRecoveryModal = useCallback(() => {
    setIsRecoveryModalOpen(true);
    getStorageAdapter()
      .listRecoverySnapshots()
      .then(setRecoverySnapshots)
      .catch(error => console.error('Failed to refresh recovery snapshots:', error));
  }, []);

  const dismissRecoveryModal = useCallback(() => {
    setIsRecoveryModalOpen(false);
  }, []);

  // Deadline, offer-decision, reminder, and interview notifications are now
  // scheduled natively by the Tauri Rust service (`src-tauri/src/scheduler.rs`)
  // and surfaced in the in-app Alert Center (`hooks/useAlerts.ts`).

  const addApplication = (app: Omit<Application, 'id'>) => {
    try {
      enablePersistenceIfAllowed();
      const newApplication = { ...app, id: crypto.randomUUID() };
      setApplications(apps => [...apps, newApplication]);
    } catch (error) {
      console.error('Failed to add application:', error);
      throw new Error('Failed to add application. Please try again.');
    }
  };

  const updateApplication = (updatedApp: Application) => {
    try {
      enablePersistenceIfAllowed();
      setApplications(apps => {
        const index = apps.findIndex(app => app.id === updatedApp.id);
        if (index === -1) {
          console.warn(`Application with id ${updatedApp.id} not found for update`);
          return apps;
        }
        return apps.map(app => app.id === updatedApp.id ? updatedApp : app);
      });
    } catch (error) {
      console.error('Failed to update application:', error);
      throw new Error('Failed to update application. Please try again.');
    }
  };

  const deleteApplications = (ids: string[]): number => {
    try {
      const idSet = new Set(ids);
      const removed = applications.filter(app => idSet.has(app.id)).length;
      if (removed === 0) {
        if (ids.length > 0) {
          console.warn('No applications found for deletion');
        }
        return 0;
      }
      enablePersistenceIfAllowed();
      // One history entry so undo restores the whole set, including a university.
      setApplications(apps => {
        const next = apps.filter(app => !idSet.has(app.id));
        return next.length === apps.length ? apps : next;
      });
      return removed;
    } catch (error) {
      console.error('Failed to delete application:', error);
      throw new Error('Failed to delete application. Please try again.');
    }
  };

  const deleteApplication = (id: string) => {
    deleteApplications([id]);
  };

  const replaceApplications = (updated: Application[]): number => {
    const byId = new Map(updated.map(app => [app.id, app]));
    const changed = applications.filter(app => {
      const next = byId.get(app.id);
      return next !== undefined && next !== app;
    }).length;
    if (changed === 0) return 0;
    enablePersistenceIfAllowed();
    // One history entry so undo restores every program in the batch.
    setApplications(apps => {
      let didChange = false;
      const next = apps.map(app => {
        const replacement = byId.get(app.id);
        if (!replacement || replacement === app) return app;
        didChange = true;
        return replacement;
      });
      return didChange ? next : apps;
    });
    return changed;
  };

  const duplicateApplication = (id: string) => {
    const appToDuplicate = applications.find(app => app.id === id);
    if (!appToDuplicate) return;

    // Deep copy to avoid reference issues. Defaults first so a sparse row has documents.
    const newApp = ensureApplicationDefaults(JSON.parse(JSON.stringify(appToDuplicate)));

    enablePersistenceIfAllowed();
    newApp.id = crypto.randomUUID();
    newApp.universityName = `${newApp.universityName} (Copy)`;
    newApp.status = ApplicationStatus.NotStarted;

    // Reset document statuses
    Object.keys(newApp.documents).forEach(key => {
      const docKey = key as keyof typeof newApp.documents;
      if (newApp.documents[docKey]) {
        newApp.documents[docKey].status = DocumentStatus.NotStarted;
        newApp.documents[docKey].submitted = null;
      }
    });

    setApplications(apps => [...apps, newApp]);
    window.desktop?.showNotification('Success', 'Application duplicated successfully');
  };

  const addFacultyContact = (contact: FacultyContact, universityName: string, isNewUniversity: boolean, defaultProgramType: ProgramType) => {
    enablePersistenceIfAllowed();
    if (isNewUniversity) {
      const newApplication = createDefaultApplication({
        id: crypto.randomUUID(),
        universityName,
        programName: 'N/A',
        programType: defaultProgramType,
        status: ApplicationStatus.NotStarted,
        facultyContacts: [contact],
      });
      setApplications(apps => [...apps, newApplication]);
    } else {
      // Case-insensitive search for existing application
      const appToUpdate = applications.find(app => app.universityName.toLowerCase() === universityName.toLowerCase());
      if (appToUpdate) {
        const updatedApp = {
          ...appToUpdate,
          facultyContacts: [...appToUpdate.facultyContacts, contact],
        };
        setApplications(apps => apps.map(app => app.id === updatedApp.id ? updatedApp : app));
      } else {
        if (window.desktop) {
          window.desktop.showNotification('Error', `Could not find an application for "${universityName}". Please add an application for this university first.`);
        } else {
          console.warn(`Could not find an application for "${universityName}".`);
        }
      }
    }
  };

  const addGlobalRecommender = (
    recommender: Omit<GlobalRecommender, 'id' | 'applicationIds'> & { applicationIds?: string[] }
  ): GlobalRecommender => {
    enablePersistenceIfAllowed();
    const created: GlobalRecommender = {
      ...recommender,
      id: crypto.randomUUID(),
      applicationIds: recommender.applicationIds ?? [],
    };
    setWorkspace(prev => ({
      ...prev,
      recommenders: [...prev.recommenders, created],
    }));
    return created;
  };

  const updateGlobalRecommender = (updated: GlobalRecommender) => {
    enablePersistenceIfAllowed();
    setWorkspace(prev => {
      const exists = prev.recommenders.some(r => r.id === updated.id);
      if (!exists) return prev;

      const nextApps = prev.applications.map(app => {
        if (!app.recommenders || app.recommenders.length === 0) return app;
        let changed = false;
        const nextRecs = app.recommenders.map(rec => {
          if (rec.globalRecommenderId !== updated.id) return rec;
          changed = true;
          return {
            ...rec,
            name: updated.name,
            title: updated.title,
            email: updated.email,
            relationship: updated.relationship,
          };
        });
        return changed ? { ...app, recommenders: nextRecs } : app;
      });

      const nextRecommenders = syncGlobalRecommenderLinks(
        nextApps,
        prev.recommenders.map(r => (r.id === updated.id ? { ...updated } : r))
      );

      return {
        applications: nextApps,
        recommenders: nextRecommenders,
      };
    });
  };

  const deleteGlobalRecommender = (id: string, mode: 'unlink' | 'remove' = 'unlink') => {
    enablePersistenceIfAllowed();
    setWorkspace(prev => {
      if (!prev.recommenders.some(r => r.id === id)) return prev;

      const nextApps = prev.applications.map(app => {
        if (!app.recommenders || app.recommenders.length === 0) return app;
        const hasMatch = app.recommenders.some(r => r.globalRecommenderId === id);
        if (!hasMatch) return app;

        if (mode === 'remove') {
          return {
            ...app,
            recommenders: app.recommenders.filter(r => r.globalRecommenderId !== id),
          };
        }

        return {
          ...app,
          recommenders: app.recommenders.map(r => {
            if (r.globalRecommenderId !== id) return r;
            const { globalRecommenderId: _removed, ...rest } = r;
            return rest;
          }),
        };
      });

      return {
        applications: nextApps,
        recommenders: prev.recommenders.filter(r => r.id !== id),
      };
    });
  };

  const assignGlobalRecommenderToApplications = (
    globalRecommenderId: string,
    applicationIds: string[]
  ): number => {
    const globalRec = recommenders.find(r => r.id === globalRecommenderId);
    if (!globalRec || applicationIds.length === 0) return 0;

    const targetIds = new Set(applicationIds);
    const normalizedEmail = globalRec.email.trim().toLowerCase();
    const assignedCount = applications.filter(app => {
      if (!targetIds.has(app.id)) return false;
      const existingRecs = app.recommenders || [];
      return !existingRecs.some(
        r =>
          r.globalRecommenderId === globalRecommenderId ||
          (normalizedEmail && r.email.trim().toLowerCase() === normalizedEmail)
      );
    }).length;

    if (assignedCount === 0) return 0;

    enablePersistenceIfAllowed();
    setWorkspace(prev => {
      const currentGlobal = prev.recommenders.find(r => r.id === globalRecommenderId);
      if (!currentGlobal) return prev;

      let changedAny = false;
      const nextApps = prev.applications.map(app => {
        if (!targetIds.has(app.id)) return app;
        const existingRecs = app.recommenders || [];
        const alreadyAssigned = existingRecs.some(
          r =>
            r.globalRecommenderId === globalRecommenderId ||
            (normalizedEmail && r.email.trim().toLowerCase() === normalizedEmail)
        );
        if (alreadyAssigned) return app;

        changedAny = true;
        const newEntry: Recommender = {
          id: crypto.randomUUID(),
          globalRecommenderId: currentGlobal.id,
          name: currentGlobal.name,
          title: currentGlobal.title,
          email: currentGlobal.email,
          relationship: currentGlobal.relationship,
          status: RecommenderStatus.NotStarted,
          dateRequested: null,
          dateSubmitted: null,
          lastRemindedDate: null,
          portalLink: '',
          ferpaWaiver: 'Unknown',
          notes: '',
        };
        return {
          ...app,
          recommenders: [...existingRecs, newEntry],
        };
      });

      if (!changedAny) return prev;

      return {
        applications: nextApps,
        recommenders: syncGlobalRecommenderLinks(nextApps, prev.recommenders),
      };
    });

    return assignedCount;
  };

  const importApplications = (newApps: Application[]) => {
    try {
      enablePersistenceIfAllowed();
      // Validate imported data
      if (!Array.isArray(newApps)) {
        throw new Error('Imported data must be an array of applications');
      }
      // Relaxed validation: require a non-empty universityName; id and programName are defaulted cleanly.
      const validApps = newApps
        .filter((app, index) => {
          if (!app || typeof app !== 'object') return false;
          if (typeof app.universityName !== 'string' || !app.universityName.trim()) {
            console.warn(`Skipping invalid application at index ${index} - missing required field: universityName`);
            return false;
          }
          return true;
        })
        .map(app => ensureApplicationDefaults({
          ...app,
          id: typeof app.id === 'string' && app.id.trim() ? app.id.trim() : crypto.randomUUID(),
        }));
      if (validApps.length === 0 && newApps.length > 0) {
        throw new Error('No valid applications found in imported data');
      }
      const migrated = migrateData({
        version: 3,
        applications: validApps.map(ensureApplicationDefaults),
        lastUpdated: new Date().toISOString(),
      });
      // Push one atomic state update through setWorkspace so full undo history is preserved.
      setWorkspace({
        applications: migrated.applications.map(ensureApplicationDefaults),
        recommenders: syncGlobalRecommenderLinks(migrated.applications, migrated.recommenders),
      });
    } catch (error) {
      console.error('Failed to import applications:', error);
      throw error instanceof Error ? error : new Error('Failed to import applications. Please check the data format.');
    }
  };

  const mergeApplications = (
    newApps: Application[],
    options?: MergeApplicationsOptions
  ): MergeApplicationsSummary => {
    try {
      enablePersistenceIfAllowed();
      if (!Array.isArray(newApps)) {
        throw new Error('Merged data must be an array of applications');
      }
      // Validate and normalize without mutating the caller's input array/objects.
      const validApps = newApps
        .filter((app, index) => {
          if (!app || typeof app !== 'object') return false;
          if (typeof app.universityName !== 'string' || !app.universityName.trim()) {
            console.warn('Skipping application without university name at index', index);
            return false;
          }
          return true;
        })
        .map(app => ensureApplicationDefaults({
          ...app,
          id: typeof app.id === 'string' && app.id.trim() ? app.id.trim() : crypto.randomUUID(),
        }));

      const strategy = options?.strategy ?? 'keep';
      const matchById = options?.matchById ?? false;
      const mappedFields = options?.mappedFields;

      const summary = resolveMergeApplications(
        applications,
        validApps,
        strategy,
        matchById,
        mappedFields
      );

      setApplications(apps =>
        resolveMergeApplications(apps, validApps, strategy, matchById, mappedFields).nextApplications
      );

      return {
        added: summary.added,
        updated: summary.updated,
        skipped: summary.skipped,
      };
    } catch (error) {
      console.error('Failed to merge applications:', error);
      throw error instanceof Error ? error : new Error('Failed to merge applications. Please check the data format.');
    }
  };

  const storageRecovery: StorageRecoveryState = {
    status: loadStatus,
    isQuarantined: loadStatus === 'quarantined',
    isRecoveryModalOpen,
    error: quarantineError,
    quarantinedSnapshot,
    snapshots: recoverySnapshots,
    loadedVersion,
    currentVersion: CURRENT_DATA_VERSION,
    isNewerVersion: loadedVersion > CURRENT_DATA_VERSION,
    isBusy: isRecoveryBusy,
    restoreSnapshot,
    exportSnapshot,
    startFresh,
    openRecoveryModal,
    dismissRecoveryModal,
    reloadDocument,
  };

  return {
    applications,
    recommenders,
    isLoaded,
    addApplication,
    updateApplication,
    deleteApplication,
    deleteApplications,
    replaceApplications,
    duplicateApplication,
    addFacultyContact,
    addGlobalRecommender,
    updateGlobalRecommender,
    deleteGlobalRecommender,
    assignGlobalRecommenderToApplications,
    importApplications,
    mergeApplications,
    undo,
    redo,
    canUndo,
    canRedo,
    storageRecovery,
  };
};
