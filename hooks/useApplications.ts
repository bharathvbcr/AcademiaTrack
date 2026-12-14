import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Application,
  FacultyContact,
  ApplicationStatus,
  ApplicationFeeWaiverStatus,
  TestStatus,
  ProgramType,
  DocumentStatus,
  DocumentLoadStatus,
  RecoverySnapshot,
  LoadDocumentResult,
} from '../types';
import { useDebounce } from './useDebounce';
import { CURRENT_DATA_VERSION } from '../utils/dataMigration';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { useUndoRedo } from './useUndoRedo';
import { getStorageItem } from '../utils/browserStorage';
import { getStorageAdapter } from '../utils/storageAdapter';
import { getDaysUntil } from '../utils/dateUtils';
import { ToastType } from './useToast';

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

export const useApplications = (showToast?: (type: ToastType, message: string, title?: string) => void) => {
  const { state: applications, setState: setApplications, undo, redo, canUndo, canRedo, reset } = useUndoRedo<Application[]>([]);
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
  const lastSavedApplicationsRef = useRef<Application[]>(applications);

  const debouncedApplications = useDebounce(applications, 1000);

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
        const normalized = result.document.applications.map(ensureApplicationDefaults);
        lastSavedApplicationsRef.current = normalized;
        reset(normalized);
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

  // Save data whenever debounced applications change
  useEffect(() => {
    if (!isLoaded) return;
    if (!canPersist) return;
    if (isQuarantinedRef.current) return;
    if (debouncedApplications !== applications) return;
    if (!hasUserMutatedRef.current && debouncedApplications === lastSavedApplicationsRef.current) return;

    let retryTimeoutId: ReturnType<typeof setTimeout> | undefined;

    const performSave = async () => {
      const adapter = getStorageAdapter();
      const result = await adapter.saveDocument({
        applications: debouncedApplications,
        envelope: envelopeRef.current,
        expectedFingerprint: fingerprintRef.current,
        loadedVersion: loadedVersionRef.current,
      });
      fingerprintRef.current = result.fingerprint;
      envelopeRef.current = result.envelope;
      loadedVersionRef.current = result.version;
      lastSavedApplicationsRef.current = debouncedApplications;
      setLoadedVersion(result.version);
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
  }, [applications, canPersist, debouncedApplications, isLoaded, showToast]);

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

  // Periodic deadline check
  // Keep a ref to applications for the interval to access the latest state without resetting
  const applicationsRef = React.useRef(applications);

  useEffect(() => {
    applicationsRef.current = applications;
  }, [applications]);

  // Periodic deadline check
  useEffect(() => {
    if (!isLoaded) return;

    // Check immediately on load
    checkDeadlines(applicationsRef.current);

    const interval = setInterval(() => {
      checkDeadlines(applicationsRef.current);
    }, 60 * 60 * 1000); // Check every hour

    return () => clearInterval(interval);
  }, [isLoaded]);

  // Remember which (application, deadline, threshold) reminders have already
  // fired so the hourly check doesn't re-notify for the whole day.
  const notifiedDeadlinesRef = React.useRef<Set<string>>(new Set());

  const checkDeadlines = (apps: Application[]) => {
    if (getStorageItem('deadline-notifications-enabled') === 'false') {
      return;
    }

    apps.forEach(app => {
      if (app.deadline && app.status !== ApplicationStatus.Submitted) {
        const diffDays = getDaysUntil(app.deadline);

        if (diffDays !== null && (diffDays === 7 || diffDays === 3 || diffDays === 1)) {
          const key = `${app.id}|${app.deadline}|${diffDays}`;
          if (notifiedDeadlinesRef.current.has(key)) {
            return;
          }
          notifiedDeadlinesRef.current.add(key);

          const timeString = diffDays === 7 ? '1 week' : `${diffDays} ${diffDays === 1 ? 'day' : 'days'}`;
          window.desktop?.showNotification(
            'Upcoming Deadline',
            `Application for ${app.universityName} is due in ${timeString}!`
          );
        }
      }
    });
  };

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
      const newApplication: Application = {
        id: crypto.randomUUID(),
        universityName: universityName,
        programName: 'N/A',
        programType: defaultProgramType,
        status: ApplicationStatus.NotStarted,
        facultyContacts: [contact],
        // Fill in other fields with default values
        department: '',
        location: '',
        isR1: false,
        universityRanking: '',
        departmentRanking: '',
        deadline: null,
        preferredDeadline: null,
        admissionTerm: null,
        admissionYear: null,
        applicationFee: 0,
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
        preferredFaculty: '',
        notes: '',
        reminders: [],
        customProgramType: '',
      };
      setApplications(apps => [...apps, ensureApplicationDefaults(newApplication)]);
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

  const importApplications = (newApps: Application[]) => {
    try {
      enablePersistenceIfAllowed();
      // Validate imported data
      if (!Array.isArray(newApps)) {
        throw new Error('Imported data must be an array of applications');
      }
      // Basic validation - ensure each app has required fields
      const validApps = newApps.filter((app, index) => {
        if (!app || typeof app !== 'object') return false;
        if (!app.id || !app.universityName || !app.programName) {
          const missing = [!app.id && 'id', !app.universityName && 'universityName', !app.programName && 'programName'].filter(Boolean).join(', ');
          console.warn(`Skipping invalid application at index ${index} - missing required fields: ${missing}`);
          return false;
        }
        return true;
      });
      if (validApps.length === 0 && newApps.length > 0) {
        throw new Error('No valid applications found in imported data');
      }
      reset(validApps.map(ensureApplicationDefaults));
    } catch (error) {
      console.error('Failed to import applications:', error);
      throw error instanceof Error ? error : new Error('Failed to import applications. Please check the data format.');
    }
  };

  const mergeApplications = (newApps: Application[]) => {
    try {
      enablePersistenceIfAllowed();
      if (!Array.isArray(newApps)) {
        throw new Error('Merged data must be an array of applications');
      }
      // Validate and normalize without mutating the caller's input array/objects.
      const validApps = newApps
        .filter((app, index) => {
          if (!app || typeof app !== 'object') return false;
          // For merge, we can be more lenient - just need university name
          if (!app.universityName) {
            console.warn('Skipping application without university name at index', index);
            return false;
          }
          return true;
        })
        .map(app => ensureApplicationDefaults({
          ...app,
          id: app.id || crypto.randomUUID(),
        }));
      setApplications(apps => [...apps, ...validApps]);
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
    addApplication,
    updateApplication,
    deleteApplication,
    deleteApplications,
    replaceApplications,
    duplicateApplication,
    addFacultyContact,
    importApplications,
    mergeApplications,
    undo,
    redo,
    canUndo,
    canRedo,
    storageRecovery,
  };
};
