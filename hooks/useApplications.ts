import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Application, FacultyContact, ApplicationStatus, ApplicationFeeWaiverStatus, TestStatus, ProgramType, DocumentStatus } from '../types';
import { useDebounce } from './useDebounce';
import { migrateData, wrapInSchema } from '../utils/dataMigration';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { useUndoRedo } from './useUndoRedo';
import {
  clearCorruptStorageBackup,
  getCorruptBackupKey,
  getStorageItem,
  readJsonFromStorage,
  removeStorageItem,
  writeJsonToStorageOrThrow,
} from '../utils/browserStorage';
import { getDaysUntil } from '../utils/dateUtils';
import { ToastType } from './useToast';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'unsaved' | 'error';

const APPLICATIONS_STORAGE_KEY = 'phd-applications';

const isQuotaExceededError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
};

export const useApplications = (showToast?: (type: ToastType, message: string, title?: string) => void) => {
  const { state: applications, setState: setApplications, undo, redo, canUndo, canRedo, reset } = useUndoRedo<Application[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSaveError, setLastSaveError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [corruptBackupKey, setCorruptBackupKey] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [autoSaveEnabled, setAutoSaveEnabledState] = useState<boolean>(() => getStorageItem('auto-save-enabled') !== 'false');

  const debouncedApplications = useDebounce(applications, 1000);
  const applicationsRef = useRef(applications);
  const lastPersistedRef = useRef<Application[]>(applications);
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (retryTimeoutRef.current !== undefined) {
        clearTimeout(retryTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    applicationsRef.current = applications;
  }, [applications]);

  const loadFromStorageOnce = useCallback(async (): Promise<void> => {
    if (window.desktop) {
      const rawData = await window.desktop.loadData();
      if (!isMountedRef.current) return;
      if (rawData) {
        // Migrate data from any version to current version, then normalize
        // so legacy/partial records can't crash the UI on first render.
        const migratedData = migrateData(rawData);
        const normalized = migratedData.applications.map(ensureApplicationDefaults);
        lastPersistedRef.current = normalized;
        reset(normalized);
      } else {
        lastPersistedRef.current = applicationsRef.current;
      }
      setCorruptBackupKey(null);
    } else {
      // Fallback for web-only dev
      let detectedBackupKey: string | null = null;
      const saved = readJsonFromStorage<unknown>(APPLICATIONS_STORAGE_KEY, {
        onCorruptBackup: (backupKey) => {
          detectedBackupKey = backupKey;
        },
      });
      if (!isMountedRef.current) return;
      if (saved !== null) {
        // Migrate data from any version to current version, then normalize.
        const migratedData = migrateData(saved);
        const normalized = migratedData.applications.map(ensureApplicationDefaults);
        lastPersistedRef.current = normalized;
        reset(normalized);
      } else {
        lastPersistedRef.current = applicationsRef.current;
      }
      setCorruptBackupKey(detectedBackupKey);
    }

    if (isMountedRef.current) {
      setLoadError(null);
      setLastSaveError(null);
      setHasUnsavedChanges(false);
      setSaveStatus('idle');
      setCanPersist(true);
      setIsLoaded(true);
    }
  }, [reset]);

  // Load data on mount
  useEffect(() => {
    let cancelled = false;
    const loadApplications = async () => {
      let retries = 3;
      let lastError: unknown = null;
      while (retries > 0) {
        try {
          await loadFromStorageOnce();
          return; // Success, exit retry loop
        } catch (e) {
          lastError = e;
          console.error(`Failed to load applications (${4 - retries}/3):`, e);
          retries--;
          if (retries === 0) {
            console.error('Failed to load applications after retries, starting with empty state');
            if (!cancelled && isMountedRef.current) {
              setCanPersist(false);
              setLoadError(
                getErrorMessage(
                  lastError,
                  'Could not load your saved applications. Saving is paused to protect existing data.'
                )
              );
              setIsLoaded(true);
            }
            return;
          }
          // Wait before retry (exponential backoff)
          await new Promise(resolve => setTimeout(resolve, 1000 * (4 - retries)));
          if (cancelled || !isMountedRef.current) return;
        }
      }
    };
    loadApplications();
    return () => { cancelled = true; };
  }, [loadFromStorageOnce]);

  const retryLoad = useCallback(async (): Promise<boolean> => {
    try {
      await loadFromStorageOnce();
      return true;
    } catch (error) {
      console.error('Retry load applications failed:', error);
      if (isMountedRef.current) {
        setCanPersist(false);
        setLoadError(
          getErrorMessage(
            error,
            'Could not load your saved applications. Saving is paused to protect existing data.'
          )
        );
      }
      return false;
    }
  }, [loadFromStorageOnce]);

  const confirmStartFresh = useCallback(() => {
    setLoadError(null);
    setCanPersist(true);
  }, []);

  const persistApplications = useCallback(async (appsToSave: Application[]): Promise<{ ok: boolean; quotaExceeded: boolean }> => {
    if (isMountedRef.current) {
      setSaveStatus('saving');
    }

    const dataToSave = wrapInSchema(appsToSave);

    try {
      if (window.desktop) {
        await window.desktop.saveData(dataToSave);
        await window.desktop.autoBackup().catch(e => {
          console.error('Automatic backup failed:', e);
        });
      } else {
        writeJsonToStorageOrThrow(APPLICATIONS_STORAGE_KEY, dataToSave);
      }

      if (isMountedRef.current) {
        lastPersistedRef.current = appsToSave;
        setLastSaveError(null);
        setHasUnsavedChanges(false);
        setSaveStatus('saved');
      }
      return { ok: true, quotaExceeded: false };
    } catch (error) {
      console.error('Failed to save applications:', error);
      const quotaExceeded = !window.desktop && isQuotaExceededError(error);
      const message = quotaExceeded
        ? 'Storage is full. Your changes could not be saved. Consider exporting your data.'
        : getErrorMessage(error, 'Your changes could not be saved. Retry or export a JSON backup.');

      if (quotaExceeded) {
        showToast?.('error', message, 'Storage Full');
      }

      if (isMountedRef.current) {
        setLastSaveError(message);
        setHasUnsavedChanges(true);
        setSaveStatus('error');
      }
      return { ok: false, quotaExceeded };
    }
  }, [showToast]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (!canPersist) {
      return false;
    }
    if (retryTimeoutRef.current !== undefined) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = undefined;
    }
    const result = await persistApplications(applicationsRef.current);
    return result.ok;
  }, [canPersist, persistApplications]);

  const notifyAutoSaveChange = useCallback((enabled: boolean) => {
    setAutoSaveEnabledState(enabled);
  }, []);

  const downloadCorruptBackup = useCallback((): boolean => {
    const key = corruptBackupKey ?? getCorruptBackupKey(APPLICATIONS_STORAGE_KEY);
    const raw = getStorageItem(key);
    if (raw === null) {
      setCorruptBackupKey(null);
      return false;
    }

    const filename = `phd-applications-corrupt-backup-${new Date().toISOString().split('T')[0]}.json`;
    const link = document.createElement('a');
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } else {
      link.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(raw));
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    return true;
  }, [corruptBackupKey]);

  const dismissCorruptBackup = useCallback(() => {
    if (corruptBackupKey) {
      removeStorageItem(corruptBackupKey);
    } else {
      clearCorruptStorageBackup(APPLICATIONS_STORAGE_KEY);
    }
    setCorruptBackupKey(null);
  }, [corruptBackupKey]);

  // Track unsaved changes immediately when in-memory applications diverge from last persisted snapshot
  useEffect(() => {
    if (!isLoaded) return;

    if (applications !== lastPersistedRef.current) {
      setHasUnsavedChanges(true);
      setSaveStatus(prev => (prev === 'error' || prev === 'saving' ? prev : 'unsaved'));
    } else {
      setHasUnsavedChanges(false);
      setSaveStatus(prev => (prev === 'unsaved' ? 'saved' : prev));
    }
  }, [applications, isLoaded]);

  // Save data whenever debounced applications change
  useEffect(() => {
    if (!isLoaded) return;
    if (!canPersist) return;
    if (debouncedApplications !== applications) return;
    if (debouncedApplications === lastPersistedRef.current) return;

    let cancelled = false;

    const saveData = async () => {
      if (!autoSaveEnabled || getStorageItem('auto-save-enabled') === 'false') {
        if (isMountedRef.current) {
          setHasUnsavedChanges(true);
          setSaveStatus(prev => (prev === 'error' ? prev : 'unsaved'));
        }
        return;
      }

      const result = await persistApplications(debouncedApplications);
      if (cancelled || result.ok || result.quotaExceeded) {
        return;
      }

      // Retry once after a short delay for transient non-quota errors
      retryTimeoutRef.current = setTimeout(() => {
        retryTimeoutRef.current = undefined;
        if (cancelled || !isMountedRef.current) return;
        if (!autoSaveEnabled || getStorageItem('auto-save-enabled') === 'false') return;
        void persistApplications(debouncedApplications);
      }, 1000);
    };

    void saveData();

    // Clear a pending retry if deps change or the component unmounts, so the
    // retry can't fire against stale data after this effect is torn down.
    return () => {
      cancelled = true;
      if (retryTimeoutRef.current !== undefined) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = undefined;
      }
    };
  }, [applications, autoSaveEnabled, canPersist, debouncedApplications, isLoaded, persistApplications]);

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
      const newApplication = { ...app, id: crypto.randomUUID() };
      setApplications(apps => [...apps, newApplication]);
    } catch (error) {
      console.error('Failed to add application:', error);
      throw new Error('Failed to add application. Please try again.');
    }
  };

  const updateApplication = (updatedApp: Application) => {
    try {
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
    saveStatus,
    lastSaveError,
    loadError,
    corruptBackupKey,
    hasUnsavedChanges,
    autoSaveEnabled,
    saveNow,
    retryLoad,
    confirmStartFresh,
    downloadCorruptBackup,
    dismissCorruptBackup,
    notifyAutoSaveChange,
  };
};
