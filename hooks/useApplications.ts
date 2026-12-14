import React, { useState, useEffect } from 'react';
import {
  Application,
  FacultyContact,
  GlobalRecommender,
  Recommender,
  RecommenderStatus,
  ApplicationStatus,
  ApplicationFeeWaiverStatus,
  TestStatus,
  ProgramType,
  DocumentStatus,
} from '../types';
import { useDebounce } from './useDebounce';
import { migrateData, wrapInSchema } from '../utils/dataMigration';
import { ensureApplicationDefaults } from '../utils/applicationDefaults';
import { syncGlobalRecommenderLinks } from '../utils/recommenderUtils';
import { useUndoRedo } from './useUndoRedo';
import { getStorageItem, readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';
import { getDaysUntil } from '../utils/dateUtils';
import { ToastType } from './useToast';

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
              const normalizedApps = migratedData.applications.map(ensureApplicationDefaults);
              const syncedRecommenders = syncGlobalRecommenderLinks(normalizedApps, migratedData.recommenders || []);
              reset({ applications: normalizedApps, recommenders: syncedRecommenders });
            }
          } else {
            // Fallback for web-only dev
            const saved = readJsonFromStorage<unknown>('phd-applications');
            if (saved !== null && isMounted) {
              // Migrate data from any version to current version, then normalize.
              const migratedData = migrateData(saved);
              const normalizedApps = migratedData.applications.map(ensureApplicationDefaults);
              const syncedRecommenders = syncGlobalRecommenderLinks(normalizedApps, migratedData.recommenders || []);
              reset({ applications: normalizedApps, recommenders: syncedRecommenders });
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

  // Save data whenever debounced workspace changes
  useEffect(() => {
    if (!isLoaded) return;
    if (!canPersist) return;
    if (debouncedWorkspace !== workspace) return;

    let retryTimeoutId: ReturnType<typeof setTimeout> | undefined;

    const saveData = async () => {
      try {
        if (getStorageItem('auto-save-enabled') === 'false') {
          return;
        }

        // Wrap applications and global recommenders in versioned schema before saving
        const dataToSave = wrapInSchema(debouncedWorkspace.applications, debouncedWorkspace.recommenders);

        if (window.desktop) {
          await window.desktop.saveData(dataToSave);
          await window.desktop.autoBackup().catch(e => {
            console.error('Automatic backup failed:', e);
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
      } catch (error) {
        console.error('Failed to save applications:', error);
        // Retry once after a short delay
        retryTimeoutId = setTimeout(() => {
          try {
            const dataToSave = wrapInSchema(debouncedWorkspace.applications, debouncedWorkspace.recommenders);
            if (window.desktop) {
              window.desktop.saveData(dataToSave)
                .then(() => window.desktop?.autoBackup().catch(e => {
                  console.error('Retry automatic backup failed:', e);
                }))
                .catch(e => {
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
      if (retryTimeoutId !== undefined) clearTimeout(retryTimeoutId);
    };
  }, [workspace, canPersist, debouncedWorkspace, isLoaded, showToast]);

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

  const addGlobalRecommender = (
    recommender: Omit<GlobalRecommender, 'id' | 'applicationIds'> & { applicationIds?: string[] }
  ): GlobalRecommender => {
    setCanPersist(true);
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
    setCanPersist(true);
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
    setCanPersist(true);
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

    setCanPersist(true);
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
      const migrated = migrateData({
        version: 3,
        applications: validApps.map(ensureApplicationDefaults),
        lastUpdated: new Date().toISOString(),
      });
      reset({
        applications: migrated.applications.map(ensureApplicationDefaults),
        recommenders: syncGlobalRecommenderLinks(migrated.applications, migrated.recommenders),
      });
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
    recommenders,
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
  };
};
