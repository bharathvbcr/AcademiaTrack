import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Application, FacultyContact, ApplicationStatus, ApplicationFeeWaiverStatus, TestStatus, ProgramType, DocumentStatus, PersistenceState } from '../types';
import { useDebounce } from './useDebounce';
import { migrateData, wrapInSchema } from '../utils/dataMigration';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { useUndoRedo } from './useUndoRedo';
import { useLocalStorage } from './useLocalStorage';
import { getStorageItem, readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';
import { getDaysUntil } from '../utils/dateUtils';
import { ToastType } from './useToast';
import { DESKTOP_BRIDGE_READY_EVENT } from '../lib/desktopBridge';

export const useApplications = (showToast?: (type: ToastType, message: string, title?: string) => void) => {
  const { state: applications, setState: setApplications, undo, redo, canUndo, canRedo, reset } = useUndoRedo<Application[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [autoSaveEnabled] = useLocalStorage<boolean>('auto-save-enabled', true);
  const [persistenceStatus, setPersistenceStatus] = useState<PersistenceState>('idle');
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Used only for browser-only localStorage mode; desktop mode enqueues immediately into Rust PersistenceActor.
  const debouncedApplications = useDebounce(applications, 300);

  const applicationsRef = useRef(applications);
  const lastPersistedAppsRef = useRef<Application[]>(applications);
  const revisionRef = useRef(0);
  const lastStatusRevisionRef = useRef(0);
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  const canPersistRef = useRef(canPersist);
  const isLoadedRef = useRef(isLoaded);

  useEffect(() => {
    applicationsRef.current = applications;
  }, [applications]);

  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    autoSaveEnabledRef.current = autoSaveEnabled;
  }, [autoSaveEnabled]);

  useEffect(() => {
    canPersistRef.current = canPersist;
  }, [canPersist]);

  useEffect(() => {
    isLoadedRef.current = isLoaded;
  }, [isLoaded]);

  // Load data on mount
  useEffect(() => {
    let isMounted = true;
    const loadApplications = async () => {
      let retries = 3;
      while (retries > 0) {
        try {
          if (window.desktop) {
            const rawData = await window.desktop.loadData();
            if (rawData && isMounted) {
              // Migrate data from any version to current version, then normalize
              // so legacy/partial records can't crash the UI on first render.
              const migratedData = migrateData(rawData);
              const normalized = migratedData.applications.map(ensureApplicationDefaults);
              lastPersistedAppsRef.current = normalized;
              reset(normalized);
            }
          } else {
            // Fallback for web-only dev
            const saved = readJsonFromStorage<unknown>('phd-applications');
            if (saved !== null && isMounted) {
              // Migrate data from any version to current version, then normalize.
              const migratedData = migrateData(saved);
              const normalized = migratedData.applications.map(ensureApplicationDefaults);
              lastPersistedAppsRef.current = normalized;
              reset(normalized);
            }
          }
          if (isMounted) {
            setCanPersist(true);
            setIsLoaded(true);
          }
          return; // Success, exit retry loop
        } catch (e) {
          console.error(`Failed to load applications (${4 - retries}/3):`, e);
          retries--;
          if (retries === 0) {
            console.error('Failed to load applications after retries, starting with empty state');
            if (isMounted) setIsLoaded(true);
            return;
          }
          // Wait before retry (exponential backoff)
          await new Promise(resolve => setTimeout(resolve, 1000 * (4 - retries)));
        }
      }
    };
    loadApplications();
    return () => { isMounted = false; };
  }, []);

  // Subscribe to native Rust PersistenceActor status and error events
  useEffect(() => {
    let unsubStatus: (() => void) | undefined;
    let unsubError: (() => void) | undefined;

    const attachListeners = () => {
      unsubStatus?.();
      unsubError?.();
      unsubStatus = window.desktop?.onPersistenceStatus?.(event => {
        if (event.revision > 0 && event.revision < lastStatusRevisionRef.current) {
          return;
        }
        if (event.revision > 0) {
          lastStatusRevisionRef.current = event.revision;
        }
        setPersistenceStatus(event.status);
        if (event.status === 'saved') {
          setPersistenceError(null);
          if (event.revision === 0 || event.revision >= revisionRef.current) {
            setHasUnsavedChanges(false);
          }
        } else if (event.status === 'error') {
          setPersistenceError(event.error ?? 'Failed to save changes.');
          setHasUnsavedChanges(true);
        } else if (event.status === 'backup_error') {
          setPersistenceError(event.error ?? 'Automatic backup failed.');
        }
      });

      unsubError = window.desktop?.onPersistenceError?.(event => {
        setPersistenceError(event.message);
        if (event.operation === 'backup') {
          setPersistenceStatus('backup_error');
          showToast?.('error', event.message, 'Automatic Backup Failed');
        } else {
          setPersistenceStatus('error');
          setHasUnsavedChanges(true);
          showToast?.('error', event.message, 'Save Failed');
        }
      });
    };

    attachListeners();
    window.addEventListener(DESKTOP_BRIDGE_READY_EVENT, attachListeners);
    return () => {
      window.removeEventListener(DESKTOP_BRIDGE_READY_EVENT, attachListeners);
      unsubStatus?.();
      unsubError?.();
    };
  }, [showToast]);

  const persistSnapshot = useCallback(async (appsToSave: Application[], flushImmediately = false): Promise<boolean> => {
    const dataToSave = wrapInSchema(appsToSave);

    if (window.desktop) {
      const nextRevision = ++revisionRef.current;
      const hasNativeActorEvents = typeof window.desktop.onPersistenceStatus === 'function';
      setPersistenceStatus('saving');
      setPersistenceError(null);
      try {
        await window.desktop.saveData(dataToSave, hasNativeActorEvents ? nextRevision : undefined);
        lastPersistedAppsRef.current = appsToSave;
        if (hasNativeActorEvents) {
          if (flushImmediately && window.desktop.flushPersistence) {
            await window.desktop.flushPersistence();
          }
        } else {
          // Fallback for minimal desktop mocks without Rust PersistenceActor event stream
          if (window.desktop.autoBackup) {
            await window.desktop.autoBackup().catch(e => {
              console.error('Automatic backup failed:', e);
              const message = e instanceof Error ? e.message : 'Automatic backup failed';
              setPersistenceStatus('backup_error');
              setPersistenceError(message);
              showToast?.('error', message, 'Automatic Backup Failed');
            });
          }
          setHasUnsavedChanges(false);
          setPersistenceStatus(prev => (prev === 'backup_error' ? prev : 'saved'));
        }
        return true;
      } catch (error) {
        console.error('Failed to save applications:', error);
        const message = error instanceof Error ? error.message : 'Failed to save changes.';
        setPersistenceStatus('error');
        setPersistenceError(message);
        setHasUnsavedChanges(true);
        showToast?.('error', message, 'Save Failed');
        return false;
      }
    }

    // Browser-only dev fallback: synchronous localStorage write
    setPersistenceStatus('saving');
    setPersistenceError(null);
    try {
      writeJsonToStorageOrThrow('phd-applications', dataToSave);
      lastPersistedAppsRef.current = appsToSave;
      setHasUnsavedChanges(false);
      setPersistenceStatus('saved');
      return true;
    } catch (e) {
      console.error('Failed to save applications to localStorage:', e);
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        const message = 'Storage is full. Your changes could not be saved. Consider exporting your data.';
        setPersistenceStatus('error');
        setPersistenceError(message);
        setHasUnsavedChanges(true);
        showToast?.('error', message, 'Storage Full');
        return false;
      }
      const message = e instanceof Error ? e.message : 'Failed to save changes.';
      setPersistenceStatus('error');
      setPersistenceError(message);
      setHasUnsavedChanges(true);
      showToast?.('error', message, 'Save Failed');
      return false;
    }
  }, [showToast]);

  // Desktop mode: enqueue immediately to Rust PersistenceActor when auto-save is enabled,
  // or stage in dirty draft state when auto-save is disabled.
  useEffect(() => {
    if (!isLoaded || !canPersist) return;
    if (applications === lastPersistedAppsRef.current) return;

    setHasUnsavedChanges(true);

    if (!autoSaveEnabled) {
      setPersistenceStatus(prev => (prev === 'error' || prev === 'backup_error' ? prev : 'dirty'));
      return;
    }

    if (window.desktop) {
      void persistSnapshot(applications);
    }
  }, [applications, autoSaveEnabled, canPersist, isLoaded, persistSnapshot]);

  // Browser-only dev mode: debounced localStorage fallback when auto-save is enabled
  useEffect(() => {
    if (!isLoaded || !canPersist) return;
    if (window.desktop) return;
    if (!autoSaveEnabled) return;
    if (debouncedApplications !== applications) return;
    if (debouncedApplications === lastPersistedAppsRef.current) return;

    void persistSnapshot(debouncedApplications);
  }, [applications, autoSaveEnabled, canPersist, debouncedApplications, isLoaded, persistSnapshot]);

  // Browser-only beforeunload flush (auto-save) or dirty-close warning (manual save)
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isLoadedRef.current || !canPersistRef.current) return;
      if (!hasUnsavedChangesRef.current) return;

      if (!window.desktop) {
        if (autoSaveEnabledRef.current) {
          try {
            writeJsonToStorageOrThrow('phd-applications', wrapInSchema(applicationsRef.current));
            lastPersistedAppsRef.current = applicationsRef.current;
            hasUnsavedChangesRef.current = false;
          } catch (error) {
            console.error('Failed to flush applications on beforeunload:', error);
          }
          return;
        }
        event.preventDefault();
        event.returnValue = '';
      } else if (!autoSaveEnabledRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    setCanPersist(true);
    return persistSnapshot(applicationsRef.current, true);
  }, [persistSnapshot]);

  const retrySave = useCallback(async (): Promise<boolean> => {
    if (window.desktop?.retryPersistence) {
      setPersistenceStatus('saving');
      setPersistenceError(null);
      try {
        const retried = await window.desktop.retryPersistence();
        if (retried) {
          return true;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Retry failed.';
        setPersistenceStatus('error');
        setPersistenceError(message);
        showToast?.('error', message, 'Retry Failed');
        return false;
      }
    }
    return persistSnapshot(applicationsRef.current, true);
  }, [persistSnapshot, showToast]);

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
      setCanPersist(true);
      const newApplication = { ...app, id: crypto.randomUUID() };
      setApplications(apps => [...apps, newApplication]);
    } catch (error) {
      console.error('Failed to add application:', error);
      throw new Error('Failed to add application. Please try again.');
    }
  };

  const updateApplication = (updatedApp: Application) => {
    try {
      setCanPersist(true);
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
      setCanPersist(true);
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
    setCanPersist(true);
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

    setCanPersist(true);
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
    setCanPersist(true);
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
      setCanPersist(true);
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
      setCanPersist(true);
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
    persistenceStatus,
    persistenceError,
    hasUnsavedChanges,
    autoSaveEnabled,
    saveNow,
    retrySave,
  };
};
