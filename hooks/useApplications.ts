import React, { useState, useEffect } from 'react';
import { Application, FacultyContact, ApplicationStatus, ApplicationFeeWaiverStatus, TestStatus, ProgramType, DocumentStatus } from '../types';
import { useDebounce } from './useDebounce';
import { migrateData, wrapInSchema } from '../utils/dataMigration';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { useUndoRedo } from './useUndoRedo';
import { getStorageItem, readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';
import { getDaysUntil } from '../utils/dateUtils';
import { ToastType } from './useToast';

const extractRevision = (raw: unknown): number | undefined => {
  if (raw && typeof raw === 'object' && 'revision' in raw) {
    const rev = (raw as { revision?: unknown }).revision;
    if (typeof rev === 'number' && Number.isInteger(rev) && rev >= 0) {
      return rev;
    }
  }
  return undefined;
};

const isStaleRevisionError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.includes('Stale revision');
};

export const useApplications = (showToast?: (type: ToastType, message: string, title?: string) => void) => {
  const { state: applications, setState: setApplications, undo, redo, canUndo, canRedo, reset } = useUndoRedo<Application[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const debouncedApplications = useDebounce(applications, 1000);
  const revisionRef = React.useRef<number | undefined>(undefined);
  const skipSaveAppsRef = React.useRef<Application[] | null>(null);

  // Load data on mount
  useEffect(() => {
    let isMounted = true;
    const loadApplications = async () => {
      let retries = 3;
      while (retries > 0) {
        try {
          if (window.desktop) {
            const rawData = await window.desktop.loadData();
            if (isMounted) {
              revisionRef.current = extractRevision(rawData) ?? 0;
              if (rawData) {
                // Migrate data from any version to current version, then normalize
                // so legacy/partial records can't crash the UI on first render.
                const migratedData = migrateData(rawData);
                const normalized = migratedData.applications.map(ensureApplicationDefaults);
                skipSaveAppsRef.current = normalized;
                reset(normalized);
              }
            }
          } else {
            // Fallback for web-only dev
            const saved = readJsonFromStorage<unknown>('phd-applications');
            if (saved !== null && isMounted) {
              // Migrate data from any version to current version, then normalize.
              const migratedData = migrateData(saved);
              const normalized = migratedData.applications.map(ensureApplicationDefaults);
              skipSaveAppsRef.current = normalized;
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

  // Replace in-memory state and revision when the backend restores a backup
  useEffect(() => {
    const unsubscribe = window.desktop?.onDataRestored?.((restoredRaw) => {
      const migratedData = migrateData(restoredRaw);
      const normalized = migratedData.applications.map(ensureApplicationDefaults);
      const restoredRevision = extractRevision(restoredRaw);
      if (restoredRevision !== undefined) {
        revisionRef.current = restoredRevision;
      }
      skipSaveAppsRef.current = normalized;
      setCanPersist(true);
      setIsLoaded(true);
      reset(normalized);
    });

    return () => {
      unsubscribe?.();
    };
  }, [reset]);

  // Save data whenever debounced applications change
  useEffect(() => {
    if (!isLoaded) return;
    if (!canPersist) return;
    if (debouncedApplications !== applications) return;
    if (skipSaveAppsRef.current === debouncedApplications) {
      skipSaveAppsRef.current = null;
      return;
    }

    let retryTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const saveData = async () => {
      const expectedRevision = revisionRef.current;
      try {
        if (getStorageItem('auto-save-enabled') === 'false') {
          return;
        }

        // Wrap applications in versioned schema before saving
        const dataToSave = wrapInSchema(debouncedApplications);

        if (window.desktop) {
          const nextRevision = await window.desktop.saveData(dataToSave, expectedRevision);
          if (!cancelled && typeof nextRevision === 'number') {
            revisionRef.current = nextRevision;
          }
          if (!cancelled) {
            await window.desktop.autoBackup().catch(e => {
              console.error('Automatic backup failed:', e);
            });
          }
        } else {
          try {
            writeJsonToStorageOrThrow('phd-applications', dataToSave);
          } catch (e) {
            if (e instanceof DOMException && e.name === 'QuotaExceededError') {
              showToast?.('error', 'Storage is full. Your changes could not be saved. Consider exporting your data.', 'Storage Full');
              return;
            }
            throw e;
          }
        }
      } catch (error) {
        if (cancelled) return;
        if (isStaleRevisionError(error)) {
          console.warn('Discarded stale save after backend revision advanced:', error);
          return;
        }
        console.error('Failed to save applications:', error);
        // Retry once after a short delay
        retryTimeoutId = setTimeout(() => {
          if (cancelled || revisionRef.current !== expectedRevision) {
            return;
          }
          try {
            const dataToSave = wrapInSchema(debouncedApplications);
            if (window.desktop) {
              window.desktop.saveData(dataToSave, expectedRevision)
                .then((nextRevision) => {
                  if (!cancelled && typeof nextRevision === 'number') {
                    revisionRef.current = nextRevision;
                  }
                  if (!cancelled) {
                    return window.desktop?.autoBackup().catch(e => {
                      console.error('Retry automatic backup failed:', e);
                    });
                  }
                })
                .catch(e => {
                  if (isStaleRevisionError(e)) {
                    console.warn('Discarded stale retry save after backend revision advanced:', e);
                    return;
                  }
                  console.error('Retry save also failed:', e);
                });
            } else {
              try {
                writeJsonToStorageOrThrow('phd-applications', dataToSave);
              } catch (e) {
                if (e instanceof DOMException && e.name === 'QuotaExceededError') {
                  showToast?.('error', 'Storage is full. Your changes could not be saved. Consider exporting your data.', 'Storage Full');
                  return;
                }
                throw e;
              }
            }
          } catch (retryError) {
            console.error('Retry save failed:', retryError);
          }
        }, 1000);
      }
    };

    saveData();

    // Clear a pending retry if deps change or the component unmounts, so the
    // retry can't fire against stale data after this effect is torn down.
    return () => {
      cancelled = true;
      if (retryTimeoutId !== undefined) clearTimeout(retryTimeoutId);
    };
  }, [applications, canPersist, debouncedApplications, isLoaded, showToast]);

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
  };
};
