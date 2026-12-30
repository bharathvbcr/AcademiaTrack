import React, { lazy, Suspense, useMemo, useEffect, useRef, useCallback } from 'react';
import { MotionConfig } from 'framer-motion';
import { useApplications } from './hooks/useApplications';
import { clearApplicationDraft } from './hooks/useApplicationForm';
import { useAppModals } from './hooks/useAppModals';
import { useSortAndFilter } from './hooks/useSortAndFilter';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useConfirmation } from './hooks/useConfirmation';
import { useBulkSelection } from './hooks/useBulkSelection';
import { useCommandPalette } from './hooks/useCommandPalette';
import { useAdvancedFilter } from './hooks/useAdvancedFilter';
import { useAdvancedSearch } from './hooks/useAdvancedSearch';
import { useDarkMode } from './hooks/useDarkMode';
import { useLockBodyScroll } from './hooks/useLockBodyScroll';
import { useEscapeKey } from './hooks/useEscapeKey';
import { useAutomation } from './hooks/useAutomation';
import { useViewState, ViewMode } from './hooks/useViewState';
import { useToast } from './hooks/useToast';
import { useEnhancedDragDrop } from './hooks/useEnhancedDragDrop';
import { ProgramType, Application, FacultyContact, ApplicationStatus } from './types';
import { DropResult } from '@hello-pangea/dnd';
import { exportToCSV } from './utils';
import type { ImportConfirmPayload } from './components/ImportModal';
import { ApplicationSearchIndexWrapper } from './utils/searchIndexWrapper';
import { DESKTOP_BRIDGE_READY_EVENT, isDesktopRuntime } from './lib/desktopBridge';
import { planUniversityRename, planUniversityStatus, universityKey } from './utils/universityBatch';
import { todayLocalDateString } from './utils/dateUtils';
import { createSampleApplications, isSampleApplication } from './utils/sampleApplications';
import { STATUS_LABELS, TAG_REMOVE_PREFIX } from './constants';

import Header from './components/Header';
import TitleBar from './components/TitleBar';
import ConfirmationModal from './components/ConfirmationModal';
import UniversityNameDialog from './components/UniversityNameDialog';
import MainContent from './components/MainContent';
import OnboardingWizard from './components/OnboardingWizard';
import CommandPalette from './components/CommandPalette';
import LoadingSpinner from './components/LoadingSpinner';
import StorageRecoveryModal from './components/StorageRecoveryModal';
import { ToastContainer } from './components/Toast';
import { BulkSelectionProvider } from './contexts/BulkSelectionContext';
import { ApplicationActionsProvider } from './contexts/ApplicationActionsContext';
import { StatusRegistryProvider, useStatusRegistryState } from './contexts/StatusRegistryContext';
import { useAppCommands } from './hooks/useAppCommands';
import { useAI } from './hooks/useAI';
import { useAlerts } from './hooks/useAlerts';
import { useAcceptanceConfetti } from './hooks/useAcceptanceConfetti';
import type { ExportModalFormat } from './components/ExportConfigModal';
import type { ICSExportOptions } from './utils/calendarExport';

const ApplicationModal = lazy(() => import('./components/ApplicationModal'));
const AIAssistantModal = lazy(() => import('./components/AIAssistantModal'));
const FacultyContactModal = lazy(() => import('./components/FacultyContactModal'));
const HelpModal = lazy(() => import('./components/HelpModal'));
const ComparisonModal = lazy(() => import('./components/ComparisonModal'));
const QuickCaptureModal = lazy(() => import('./components/QuickCaptureModal'));
const ExportConfigModal = lazy(() => import('./components/ExportConfigModal'));
const ImportModal = lazy(() => import('./components/ImportModal'));
const KanbanConfigModal = lazy(() => import('./components/KanbanConfigModal'));
const ColumnConfigModal = lazy(() => import('./components/ColumnConfigModal'));
const ViewPresetModal = lazy(() => import('./components/ViewPresetModal'));
const AutomationRulesModal = lazy(() => import('./components/AutomationRulesModal'));
const BulkOperationsModal = lazy(() => import('./components/BulkOperationsModal'));
const AdvancedFilterBuilder = lazy(() => import('./components/AdvancedFilterBuilder'));
const SettingsModal = lazy(() => import('./components/SettingsModal'));

const App: React.FC = () => {
  useDarkMode();
  // Toast notifications (declared first so showToast can be passed to useApplications)
  const { toasts, showToast, removeToast } = useToast();
  const {
    applications,
    recommenders,
    isLoaded,
    addApplication,
    updateApplication,
    deleteApplications,
    replaceApplications,
    addFacultyContact,
    addGlobalRecommender,
    updateGlobalRecommender,
    deleteGlobalRecommender,
    assignGlobalRecommenderToApplications,
    duplicateApplication,
    importApplications,
    mergeApplications,
    undo,
    redo,
    canUndo,
    canRedo,
    storageRecovery,
  } = useApplications(showToast);
  const [compatibilityBannerDismissed, setCompatibilityBannerDismissed] = React.useState(false);
  useAcceptanceConfetti(applications);

  const {
    isModalOpen,
    isFacultyModalOpen,
    editingApplication,
    initialDeadline,
    initialStatus,
    openModal,
    closeModal,
    openFacultyModal,
    closeFacultyModal,
  } = useAppModals();

  const statusRegistry = useStatusRegistryState();

  const {
    isSelectionMode,
    selectedIds,
    selectedCount,
    toggleSelectionMode,
    toggleSelection,
    selectAll,
    clearSelection,
    getSelectedApplications,
  } = useBulkSelection(applications);

  const [renameUniversityName, setRenameUniversityName] = React.useState<string | null>(null);
  const [isComparisonOpen, setIsComparisonOpen] = React.useState(false);
  const [isHelpOpen, setIsHelpOpen] = React.useState(false);
  const [isBulkOperationsOpen, setIsBulkOperationsOpen] = React.useState(false);
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = React.useState(false);
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = React.useState(false);
  const [quickCaptureText, setQuickCaptureText] = React.useState<string>('');
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [isAIOpen, setIsAIOpen] = React.useState(false);
  const ai = useAI();
  const alertsState = useAlerts(applications);
  const [advancedSearchState, setAdvancedSearchState] = React.useState<{
    active: boolean;
    results: Application[];
  }>({ active: false, results: [] });
  const [isExportConfigOpen, setIsExportConfigOpen] = React.useState(false);
  const [exportInitialFormat, setExportInitialFormat] = React.useState<ExportModalFormat>('csv');
  const [isImportModalOpen, setIsImportModalOpen] = React.useState(false);
  const [isKanbanConfigOpen, setIsKanbanConfigOpen] = React.useState(false);
  const [isColumnConfigOpen, setIsColumnConfigOpen] = React.useState(false);
  const [isViewPresetOpen, setIsViewPresetOpen] = React.useState(false);
  const [isAutomationRulesOpen, setIsAutomationRulesOpen] = React.useState(false);
  const [settingsTab, setSettingsTab] = React.useState<'shortcuts' | 'views' | 'general' | 'fields' | 'kanban' | 'automation' | 'ai'>('shortcuts');

  // Lock scroll when advanced filter (inline modal) is open
  useLockBodyScroll(isAdvancedFilterOpen);
  useEscapeKey(isAdvancedFilterOpen, () => setIsAdvancedFilterOpen(false));

  // Advanced Filtering
  const {
    activeFilter,
    setActiveFilter,
    filteredApplications: advancedFilteredApplications,
    savedFilters,
    saveFilter,
    loadFilter,
    deleteFilter,
    clearFilter,
  } = useAdvancedFilter(applications);

  const { savedSearches, searchHistory, loadSearch } = useAdvancedSearch(applications);

  // Use advanced filter if active, otherwise use all applications
  const applicationsToFilter = activeFilter ? advancedFilteredApplications : applications;

  // Compose advanced filter and header advanced search so active filter rules are always enforced
  const applicationsForFilter = useMemo(() => {
    if (!advancedSearchState.active) {
      return applicationsToFilter;
    }
    if (!activeFilter) {
      return advancedSearchState.results;
    }
    const allowedIds = new Set(applicationsToFilter.map(app => app.id));
    return advancedSearchState.results.filter(app => allowedIds.has(app.id));
  }, [advancedSearchState, activeFilter, applicationsToFilter]);

  const {
    searchQuery,
    setSearchQuery,
    sortConfig,
    requestSort,
    filteredAndSortedApplications,
  } = useSortAndFilter(applicationsForFilter, { skipTextFilter: true });

  // Search Index (using Web Worker when available)
  const searchIndexRef = useRef<ApplicationSearchIndexWrapper | null>(null);
  if (!searchIndexRef.current) {
    searchIndexRef.current = new ApplicationSearchIndexWrapper();
  }
  const searchIndex = searchIndexRef.current;
  const [indexRevision, setIndexRevision] = React.useState(0);
  const [searchResults, setSearchResults] = React.useState<Application[] | null>(null);
  const searchRequestIdRef = useRef(0);

  // Enhanced search with index (async with worker)
  useEffect(() => {
    let cancelled = false;
    searchIndex.updateApplications(applications)
      .then(() => {
        if (!cancelled) {
          setIndexRevision(rev => rev + 1);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Failed to update search index:', error);
        }
      });
    return () => { cancelled = true; };
  }, [applications, searchIndex]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || trimmed.length < 2) {
      searchRequestIdRef.current += 1;
      setSearchResults(null);
      return;
    }
    const requestId = ++searchRequestIdRef.current;
    let cancelled = false;
    searchIndex.search(trimmed)
      .then(results => {
        if (!cancelled && requestId === searchRequestIdRef.current) {
          setSearchResults(results);
        }
      })
      .catch(error => {
        if (!cancelled && requestId === searchRequestIdRef.current) {
          console.error('Search error:', error);
          setSearchResults([]);
        }
      });
    return () => { cancelled = true; };
  }, [searchIndex, searchQuery, indexRevision]);

  useEffect(() => {
    return () => {
      searchIndex.destroy();
    };
  }, [searchIndex]);

  const finalFilteredApplications = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length >= 2 && searchResults !== null) {
      // Intersect relevance-ranked index results with active filter/sort results
      const allowedById = new Map(filteredAndSortedApplications.map(app => [app.id, app]));
      return searchResults
        .map(app => allowedById.get(app.id))
        .filter((app): app is Application => app !== undefined);
    }
    return filteredAndSortedApplications;
  }, [filteredAndSortedApplications, searchQuery, searchResults]);

  const [defaultProgramType, setDefaultProgramType] = useLocalStorage<ProgramType>('default-program-type', ProgramType.PhD);
  const [viewMode, setViewMode] = useLocalStorage<ViewMode>('view-mode', 'list');
  const [onboardingCompleted, setOnboardingCompleted] = useLocalStorage<boolean>('onboarding-completed', false);
  const [isOnboardingOpen, setIsOnboardingOpen] = React.useState(false);
  const onboardingAutoCheckedRef = useRef(false);
  const globalImportInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isLoaded || onboardingAutoCheckedRef.current) return;
    onboardingAutoCheckedRef.current = true;
    if (applications.length === 0 && !onboardingCompleted) {
      setIsOnboardingOpen(true);
    }
  }, [isLoaded, applications.length, onboardingCompleted]);

  const { confirmation, showConfirmation, closeConfirmation } = useConfirmation();

  // Command Palette
  const commandPalette = useCommandPalette();

  // Keyboard Shortcuts
  useKeyboardShortcuts();

  // Automation
  const { executeRules } = useAutomation();

  // View state
  const viewState = useViewState(viewMode);

  const handleSave = React.useCallback((app: Application) => {
    try {
      if (editingApplication) {
        const updates = executeRules(app, 'field_updated', { field: 'any' });
        const finalApp = updates ? { ...app, ...updates } : app;
        updateApplication(finalApp);
      } else {
        const updates = executeRules(app, 'application_created');
        const finalApp = updates ? { ...app, ...updates } : app;
        addApplication(finalApp);
      }
      closeModal();
      showToast('success', 'Application saved successfully');
    } catch (error) {
      console.error('Failed to save application:', error);
      showToast('error', 'Failed to save application. Please try again.', 'Error');
    }
  }, [editingApplication, updateApplication, addApplication, closeModal, executeRules, showToast]);

  const handleSaveFacultyContact = React.useCallback(
    (contact: FacultyContact, universityName: string, isNewUniversity: boolean) => {
      try {
        addFacultyContact(contact, universityName, isNewUniversity, defaultProgramType);
        closeFacultyModal();
        showToast('success', 'Faculty contact saved successfully');
      } catch (error) {
        console.error('Failed to save faculty contact:', error);
        showToast('error', 'Failed to save faculty contact. Please try again.', 'Error');
      }
    },
    [addFacultyContact, closeFacultyModal, defaultProgramType, showToast]
  );

  const handleExportWithConfig = React.useCallback((format?: 'csv' | 'json' | 'ics' | 'md' | 'pdf') => {
    const mapped: ExportModalFormat = format === 'md' ? 'markdown' : (format ?? 'csv');
    setExportInitialFormat(mapped);
    setIsExportConfigOpen(true);
  }, []);

  const handleQuickCapture = React.useCallback((text: string) => {
    // Store the text and open quick capture modal - it will handle parsing
    setQuickCaptureText(text);
    setIsQuickCaptureOpen(true);
  }, []);

  const handleAdvancedSearch = React.useCallback((results: Application[], query: string) => {
    const active = query.trim().length > 0;

    setAdvancedSearchState(prev => {
      if (prev.active === active && prev.results === results) {
        return prev;
      }

      return { active, results };
    });
  }, []);

  const handleExport = React.useCallback(async (
    format: 'csv' | 'json' | 'ics' | 'md' | 'pdf',
    selectedFields?: string[],
    icsOptions?: ICSExportOptions
  ) => {
    const appsToExport = selectedCount > 0
      ? getSelectedApplications()
      : finalFilteredApplications;

    if (format === 'csv') {
      exportToCSV(appsToExport, selectedFields);
    } else if (format === 'ics') {
      const { downloadICS } = await import('./utils/calendarExport');
      downloadICS(appsToExport, icsOptions);
    } else if (format === 'md') {
      const { downloadMarkdown } = await import('./utils/exportFormats');
      downloadMarkdown(appsToExport, selectedFields);
    } else if (format === 'pdf') {
      const { exportToPDF } = await import('./utils/exportFormats');
      exportToPDF(appsToExport, selectedFields);
    } else {
      const { exportToJSON } = await import('./utils/exportFormats');
      const dataStr = exportToJSON(appsToExport);
      const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
      const exportFileDefaultName = `applications-${todayLocalDateString()}.json`;

      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    }
  }, [finalFilteredApplications, getSelectedApplications, selectedCount]);

  const openSettings = React.useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handleOpenImport = React.useCallback(() => {
    setIsImportModalOpen(true);
  }, []);

  const handleCloseImport = React.useCallback(() => {
    setIsImportModalOpen(false);
  }, []);

  // Initialize App Commands
  useAppCommands({
    openCommandPalette: commandPalette.open,
    openModal,
    setViewMode,
    handleExport,
    openImportModal: handleOpenImport,
    openSettings,
    setSettingsTab,
    setIsBulkOperationsOpen,
    setIsQuickCaptureOpen,
    setIsHelpOpen,
    setIsAdvancedFilterOpen,
    setIsAutomationRulesOpen,
    setIsKanbanConfigOpen,
    setIsViewPresetOpen,
    setIsComparisonOpen,
    setSearchQuery,
    clearActiveFilter: clearFilter,
    setActiveFilter,
    loadSavedFilter: loadFilter,
    loadSavedSearch: loadSearch,
    savedSearches,
    searchHistory,
    applications,
    savedFilters,
    undo,
    redo,
    canUndo,
    canRedo,
  });

  const removeApplications = React.useCallback((ids: string[]) => {
    const removed = deleteApplications(ids);
    if (removed === 0) {
      return;
    }
    ids.forEach(id => clearApplicationDraft(id));
    const removedIds = new Set(ids);
    if ([...selectedIds].some(id => removedIds.has(id))) {
      clearSelection();
    }
    if (editingApplication && removedIds.has(editingApplication.id)) {
      closeModal();
      showToast('warning', 'The application you were editing was deleted.');
    }
    const noun = removed === 1 ? 'application' : 'applications';
    showToast('success', `Deleted ${removed} ${noun}.`, undefined, undefined, { label: 'Undo', onClick: undo });
  }, [deleteApplications, selectedIds, clearSelection, editingApplication, closeModal, showToast, undo]);

  const requestDelete = React.useCallback((id: string) => {
    const app = applications.find(item => item.id === id);
    const label = app ? `${app.universityName} — ${app.programName}` : 'this application';
    showConfirmation(
      'Delete application',
      `Delete ${label}? You can undo with Ctrl+Z.`,
      () => removeApplications([id]),
      true,
    );
  }, [applications, showConfirmation, removeApplications]);

  const requestDeleteUniversity = React.useCallback((universityName: string) => {
    const key = universityName.trim().toLowerCase();
    const matches = applications.filter(app => app.universityName.trim().toLowerCase() === key);
    if (matches.length === 0) {
      showToast('warning', `No applications found for ${universityName}.`);
      return;
    }
    const school = matches[0].universityName;
    const programs = matches.map(app => app.programName).join(', ');
    const message = matches.length === 1
      ? `Delete ${school} (${programs})? You can undo with Ctrl+Z.`
      : `Delete all ${matches.length} programs at ${school}? ${programs}. You can undo with Ctrl+Z.`;
    showConfirmation(
      'Delete university',
      message,
      () => removeApplications(matches.map(app => app.id)),
      true,
    );
  }, [applications, showConfirmation, showToast, removeApplications]);

  const applyApplicationBatch = React.useCallback((replacements: Application[], message: string) => {
    const count = replaceApplications(replacements);
    if (count === 0) return;
    const replacedIds = new Set(replacements.map(app => app.id));
    const closedEditor = Boolean(editingApplication && replacedIds.has(editingApplication.id));
    if (closedEditor) closeModal();
    const editorNote = closedEditor ? ' Closed the editor so it would not overwrite this change.' : '';
    showToast('success', `${message}${editorNote}`, undefined, undefined, { label: 'Undo', onClick: undo });
  }, [replaceApplications, editingApplication, closeModal, showToast, undo]);

  const requestRenameUniversity = React.useCallback((universityName: string) => {
    setRenameUniversityName(universityName);
  }, []);

  const submitUniversityRename = React.useCallback((nextName: string) => {
    if (renameUniversityName === null) return;
    const plan = planUniversityRename(applications, renameUniversityName, nextName);
    if (!plan.ok) {
      if (plan.reason === 'missing') {
        showToast('warning', 'No applications found for that university.');
      } else if (plan.reason === 'unchanged') {
        showToast('info', 'That name is already on these programs.');
      }
      if (plan.reason !== 'empty' && plan.reason !== 'too-long') {
        setRenameUniversityName(null);
      }
      return;
    }

    const apply = () => {
      setRenameUniversityName(null);
      const replacements = plan.changed.map(app => ({ ...app, universityName: plan.nextName }));
      const noun = replacements.length === 1 ? 'program' : 'programs';
      applyApplicationBatch(replacements, `Renamed ${replacements.length} ${noun} to ${plan.nextName}.`);
    };

    if (plan.mergeCount > 0) {
      setRenameUniversityName(null);
      const existingName = plan.mergeName ?? plan.nextName;
      const existingNoun = plan.mergeCount === 1 ? 'program is' : 'programs are';
      const movingNoun = plan.changed.length === 1 ? 'program' : 'programs';
      showConfirmation(
        'Group with existing university',
        `${plan.mergeCount} ${existingNoun} already named ${existingName}. Rename ${plan.changed.length} ${movingNoun} to ${plan.nextName}? You can undo with Ctrl+Z.`,
        apply,
      );
      return;
    }
    apply();
  }, [renameUniversityName, applications, showToast, showConfirmation, applyApplicationBatch]);

  const requestSetUniversityStatus = React.useCallback((universityName: string, status: ApplicationStatus | string) => {
    const plan = planUniversityStatus(applications, universityName, status);
    const label = statusRegistry.getStatusLabel(status);
    if (!plan.ok) {
      showToast(
        plan.reason === 'missing' ? 'warning' : 'info',
        plan.reason === 'missing'
          ? `No applications found for ${universityName.trim() || 'that university'}.`
          : `Those programs are already ${label}.`,
      );
      return;
    }
    showConfirmation(
      'Set university status',
      plan.changed.length === 1
        ? `Mark ${plan.school} as ${label}? You can undo with Ctrl+Z.`
        : `Mark all ${plan.changed.length} programs at ${plan.school} as ${label}? You can undo with Ctrl+Z.`,
      () => {
        const replacements = plan.changed.map(app => {
          const withStatus = { ...app, status: status as ApplicationStatus };
          const auto = executeRules(withStatus, 'status_changed', { newStatus: status as ApplicationStatus, oldStatus: app.status });
          return auto ? { ...withStatus, ...auto } : withStatus;
        });
        const noun = replacements.length === 1 ? 'program' : 'programs';
        applyApplicationBatch(replacements, `Updated ${replacements.length} ${noun} at ${plan.school} to ${label}.`);
      },
    );
  }, [applications, statusRegistry, showConfirmation, showToast, executeRules, applyApplicationBatch]);

  const handleBulkStatusChange = React.useCallback((status: ApplicationStatus | string) => {
    const selected = getSelectedApplications();
    if (!selected.length) {
      return;
    }

    const replacements = selected.map(app => {
      const updatedApp = { ...app, status: status as ApplicationStatus };
      const updates = executeRules(updatedApp, 'status_changed', { newStatus: status as ApplicationStatus, oldStatus: app.status });
      return updates ? { ...updatedApp, ...updates } : updatedApp;
    });

    const noun = replacements.length === 1 ? 'application' : 'applications';
    const label = statusRegistry.getStatusLabel(status);
    applyApplicationBatch(replacements, `Updated ${replacements.length} ${noun} to ${label}.`);
    clearSelection();
  }, [applyApplicationBatch, clearSelection, executeRules, getSelectedApplications, statusRegistry]);

  const handleBulkDelete = React.useCallback(() => {
    if (!selectedCount) {
      return;
    }

    const appsToDelete = getSelectedApplications();
    showConfirmation(
      'Delete Selected Applications',
      `Delete ${appsToDelete.length} selected application(s)? You can undo with Ctrl+Z.`,
      () => removeApplications(appsToDelete.map(app => app.id)),
      true
    );
  }, [getSelectedApplications, selectedCount, showConfirmation, removeApplications]);

  const handleBulkCompare = React.useCallback(() => {
    if (selectedCount > 0) {
      setIsComparisonOpen(true);
    }
  }, [selectedCount]);

  const handleBulkUpdate = React.useCallback((updates: Partial<Application> | ((app: Application) => Partial<Application>), ids: string[]) => {
    const replacements: Application[] = [];
    ids.forEach(id => {
      const app = applications.find(a => a.id === id);
      if (app) {
        const appUpdates = { ...(typeof updates === 'function' ? updates(app) : updates) };

        // Handle tag removal
        if (appUpdates.tags) {
          const removeTags = appUpdates.tags.filter(t => t.startsWith(TAG_REMOVE_PREFIX));
          const addTags = appUpdates.tags.filter(t => !t.startsWith(TAG_REMOVE_PREFIX));
          const currentTags = app.tags || [];
          const tagsToRemove = removeTags.map(t => t.slice(TAG_REMOVE_PREFIX.length));
          const newTags = [
            ...currentTags.filter(t => !tagsToRemove.includes(t)),
            ...addTags.filter(t => !currentTags.includes(t)),
          ];
          appUpdates.tags = newTags;
        }
        const mergedApp = { ...app, ...appUpdates };
        // Bulk status changes must fire status_changed automation rules, the same
        // as single-app edits (handleBulkStatusChange / updateApplicationWithAutomation).
        if (appUpdates.status !== undefined && appUpdates.status !== app.status) {
          const autoUpdates = executeRules(mergedApp, 'status_changed', {
            newStatus: mergedApp.status,
            oldStatus: app.status,
          });
          replacements.push(autoUpdates ? { ...mergedApp, ...autoUpdates } : mergedApp);
        } else {
          replacements.push(mergedApp);
        }
      }
    });
    if (replacements.length > 0) {
      const noun = replacements.length === 1 ? 'application' : 'applications';
      applyApplicationBatch(replacements, `Updated ${replacements.length} ${noun}.`);
    }
    clearSelection();
    setIsBulkOperationsOpen(false);
  }, [applications, applyApplicationBatch, clearSelection, executeRules]);

  const handleConfirmImport = React.useCallback((payload: ImportConfirmPayload) => {
    try {
      if (payload.mode === 'replace') {
        importApplications(payload.applications);
        const count = payload.applications.length;
        showToast(
          'success',
          `Replaced data with ${count} application${count === 1 ? '' : 's'}. Undo with Ctrl+Z.`,
          'Import Success'
        );
      } else {
        const summary = mergeApplications(payload.applications, {
          strategy: payload.duplicateStrategy,
          matchById: payload.sourceFormat === 'json',
          mappedFields: payload.mappedFields,
        });
        const parts: string[] = [];
        if (summary.added > 0) parts.push(`${summary.added} added`);
        if (summary.updated > 0) parts.push(`${summary.updated} updated`);
        if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
        const detail = parts.length > 0 ? parts.join(', ') : 'No changes';
        showToast('success', `Import complete (${detail}). Undo with Ctrl+Z.`, 'Import Success');
      }
    } catch (error) {
      showToast(
        'error',
        error instanceof Error ? error.message : 'Failed to import applications',
        'Import Error'
      );
    }
  }, [importApplications, mergeApplications, showToast]);

  const updateApplicationWithAutomation = React.useCallback((updatedApp: Application) => {
    const app = applications.find(a => a.id === updatedApp.id);
    if (!app) return;

    updateApplication(updatedApp);

    if (app.status !== updatedApp.status) {
      const updates = executeRules(updatedApp, 'status_changed', {
        newStatus: updatedApp.status,
        oldStatus: app.status,
      });
      if (updates) {
        updateApplication({ ...updatedApp, ...updates });
      }
    }
  }, [applications, updateApplication, executeRules]);

  const enhancedDragDrop = useEnhancedDragDrop(applications, updateApplicationWithAutomation, handleBulkUpdate);

  const handleDragEnd = React.useCallback((result: DropResult) => {
    enhancedDragDrop.handleDragEnd(result);
  }, [enhancedDragDrop]);

  const [desktopRuntime, setDesktopRuntime] = React.useState(() => isDesktopRuntime());

  useEffect(() => {
    const refreshDesktopRuntime = () => {
      setDesktopRuntime(isDesktopRuntime());
    };

    window.addEventListener(DESKTOP_BRIDGE_READY_EVENT, refreshDesktopRuntime);
    return () => {
      window.removeEventListener(DESKTOP_BRIDGE_READY_EVENT, refreshDesktopRuntime);
    };
  }, []);

  const currentViewState = viewState.getViewState();
  const viewPresetCurrentState = useMemo(() => ({
    sortConfig,
    filters: {},
    searchQuery,
    columnWidths: currentViewState?.columnWidths,
    visibleColumns: currentViewState?.visibleColumns,
    columnOrder: currentViewState?.columnOrder,
  }), [sortConfig, searchQuery, currentViewState]);

  const handleQuickCaptureSave = useCallback((app: Application) => {
    const updates = executeRules(app, 'application_created');
    const finalApp = updates ? { ...app, ...updates } : app;
    addApplication(finalApp);
    setQuickCaptureText('');
    showToast('success', 'Application captured successfully!', 'Quick Capture');
  }, [executeRules, addApplication, showToast]);

  const handleOpenQuickCaptureModal = useCallback(() => {
    setQuickCaptureText('');
    setIsQuickCaptureOpen(true);
  }, []);

  const handleTriggerImport = useCallback(() => {
    globalImportInputRef.current?.click();
  }, []);

  const handleOnboardingAddApplication = useCallback((app: Application) => {
    const updates = executeRules(app, 'application_created');
    const finalApp = updates ? { ...app, ...updates } : app;
    addApplication(finalApp);
    showToast('success', `Added ${app.universityName} — ${app.programName}`);
  }, [executeRules, addApplication, showToast]);

  const handleLoadSampleData = useCallback(() => {
    if (applications.some(isSampleApplication)) {
      showToast('info', 'Sample workspace is already loaded.');
      return;
    }
    const samples = createSampleApplications(defaultProgramType);
    mergeApplications(samples);
    showToast('success', `Loaded ${samples.length} sample applications tagged "Sample Data".`, 'Sample Workspace');
  }, [applications, defaultProgramType, mergeApplications, showToast]);

  const handleRemoveSampleData = useCallback(() => {
    const sampleIds = applications.filter(isSampleApplication).map(app => app.id);
    if (sampleIds.length === 0) return;
    removeApplications(sampleIds);
  }, [applications, removeApplications]);

  const handleSkipOnboarding = useCallback(() => {
    setOnboardingCompleted(true);
    setIsOnboardingOpen(false);
  }, [setOnboardingCompleted]);

  const handleCompleteOnboarding = useCallback((preferredView: 'list' | 'kanban') => {
    setViewMode(preferredView);
    setOnboardingCompleted(true);
    setIsOnboardingOpen(false);
    showToast('success', 'Workspace setup complete!');
  }, [setViewMode, setOnboardingCompleted, showToast]);

  const handleRestartOnboarding = useCallback(() => {
    setIsOnboardingOpen(true);
  }, []);

  const handleAddNew = useCallback(() => openModal(null), [openModal]);
  const handleShowHelp = useCallback(() => setIsHelpOpen(true), []);
  const handleCloseHelp = useCallback(() => setIsHelpOpen(false), []);
  const handleCloseComparison = useCallback(() => setIsComparisonOpen(false), []);
  const handleCloseBulkOps = useCallback(() => setIsBulkOperationsOpen(false), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleOpenAI = useCallback(() => setIsAIOpen(true), []);
  const handleCloseAI = useCallback(() => setIsAIOpen(false), []);
  const handleOpenAISettings = useCallback(() => {
    setIsAIOpen(false);
    setSettingsTab('ai');
    setSettingsOpen(true);
  }, []);
  const handleOpenKanbanConfig = useCallback(() => setIsKanbanConfigOpen(true), []);
  const handleOpenColumnConfig = useCallback(() => setIsColumnConfigOpen(true), []);
  const handleOpenAutomationRules = useCallback(() => setIsAutomationRulesOpen(true), []);
  const handleOpenViewPresets = useCallback(() => setIsViewPresetOpen(true), []);
  const handleCloseQuickCapture = useCallback(() => {
    setIsQuickCaptureOpen(false);
    setQuickCaptureText('');
  }, []);
  const handleCloseExportConfig = useCallback(() => setIsExportConfigOpen(false), []);
  const handleCloseKanbanConfig = useCallback(() => setIsKanbanConfigOpen(false), []);
  const handleCloseColumnConfig = useCallback(() => setIsColumnConfigOpen(false), []);
  const handleCloseViewPreset = useCallback(() => setIsViewPresetOpen(false), []);
  const handleCloseAutomationRules = useCallback(() => setIsAutomationRulesOpen(false), []);

  return (
    <StatusRegistryProvider value={statusRegistry}>
    <MotionConfig reducedMotion="user">
      <TitleBar />
      <div className={`min-h-screen text-[#f4f4f5] font-sans p-4 sm:p-6 lg:p-8 ${desktopRuntime ? 'pt-14 sm:pt-16 lg:pt-16' : ''} relative z-10`}>
        <div className="max-w-7xl mx-auto">
        <Header
          onAddNew={handleAddNew}
          onAddFaculty={openFacultyModal}
          defaultProgramType={defaultProgramType}
          onSetDefaultProgramType={setDefaultProgramType}
          onExport={handleExportWithConfig}
          onImport={handleOpenImport}
          viewMode={viewMode}
          onViewChange={setViewMode}
          onShowHelp={handleShowHelp}
          onOpenSettings={openSettings}
          onQuickCapture={handleQuickCapture}
          onOpenAI={handleOpenAI}
          applications={applicationsToFilter}
          onSearch={handleAdvancedSearch}
          alertsState={alertsState}
          onUndo={undo}
          onRedo={redo}
          canUndo={canUndo}
          canRedo={canRedo}
          isOnboardingActive={isOnboardingOpen}
        />

        {storageRecovery.isQuarantined && !storageRecovery.isRecoveryModalOpen && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-red-200">
              <span className="material-symbols-outlined text-red-400 text-[20px] shrink-0 mt-0.5">warning</span>
              <div>
                <span className="font-semibold">Auto-save is paused until data recovery is resolved.</span>{' '}
                <span className="text-red-200/80">
                  {storageRecovery.error || 'The stored application file was quarantined.'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={storageRecovery.openRecoveryModal}
              className="px-3.5 py-1.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-medium shrink-0 transition-colors"
            >
              Open Recovery
            </button>
          </div>
        )}

        {storageRecovery.isNewerVersion && !compatibilityBannerDismissed && (
          <div
            role="status"
            aria-label="Schema compatibility notice"
            className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-start sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-amber-100">
              <span className="material-symbols-outlined text-amber-400 text-[20px] shrink-0 mt-0.5">info</span>
              <div>
                <span className="font-semibold">
                  Newer workspace format detected (v{storageRecovery.loadedVersion}).
                </span>{' '}
                <span className="text-amber-200/85">
                  This client supports up to v{storageRecovery.currentVersion}. You can continue editing safely — saving will preserve v{storageRecovery.loadedVersion} and any newer fields.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCompatibilityBannerDismissed(true)}
              className="p-1 rounded-lg text-amber-300/80 hover:text-amber-100 hover:bg-amber-500/20 transition-colors shrink-0"
              aria-label="Dismiss compatibility warning"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        )}

        {isOnboardingOpen ? (
          <OnboardingWizard
            defaultProgramType={defaultProgramType}
            onSetDefaultProgramType={setDefaultProgramType}
            applications={applications}
            initialViewMode={viewMode}
            onAddApplication={handleOnboardingAddApplication}
            onOpenQuickCapture={handleOpenQuickCaptureModal}
            onTriggerImport={handleOpenImport}
            onLoadSampleData={handleLoadSampleData}
            onRemoveSampleData={handleRemoveSampleData}
            onSkip={handleSkipOnboarding}
            onComplete={handleCompleteOnboarding}
            hasOpenChildModal={isQuickCaptureOpen || confirmation.isOpen || settingsOpen || isHelpOpen || isModalOpen || isImportModalOpen}
          />
        ) : (
          <BulkSelectionProvider value={{
            isSelectionMode,
            selectedIds,
            onToggleSelection: toggleSelection,
            onEnterSelectionMode: toggleSelectionMode,
          }}>
            <ApplicationActionsProvider value={{
              openModal,
              requestDelete,
              requestDeleteUniversity,
              requestRenameUniversity,
              requestSetUniversityStatus,
              updateApplication,
              duplicateApplication,
              openImportModal: handleOpenImport,
            }}>
              <MainContent
                viewMode={viewMode}
                applications={applications}
                filteredAndSortedApplications={finalFilteredApplications}
                sortConfig={sortConfig}
                requestSort={requestSort}
                searchQuery={searchQuery}
                hasActiveAdvancedSearch={advancedSearchState.active || Boolean(activeFilter)}
                setSearchQuery={setSearchQuery}
                handleDragEnd={handleDragEnd}
                selectedCount={selectedCount}
                toggleSelectionMode={toggleSelectionMode}
                selectAll={selectAll}
                clearSelection={clearSelection}
                onBulkStatusChange={handleBulkStatusChange}
                onBulkDelete={handleBulkDelete}
                onBulkCompare={handleBulkCompare}
                ai={ai}
                onConfigureAI={handleOpenAISettings}
                globalRecommenders={recommenders}
                addGlobalRecommender={addGlobalRecommender}
                updateGlobalRecommender={updateGlobalRecommender}
                deleteGlobalRecommender={deleteGlobalRecommender}
                assignGlobalRecommenderToApplications={assignGlobalRecommenderToApplications}
                onQuickCapture={handleOpenQuickCaptureModal}
                onImportClick={handleOpenImport}
                onRemoveSampleData={handleRemoveSampleData}
              />
            </ApplicationActionsProvider>
          </BulkSelectionProvider>
        )}


      </div>

      <ConfirmationModal
        isOpen={confirmation.isOpen}
        onClose={closeConfirmation}
        onConfirm={confirmation.onConfirm}
        title={confirmation.title}
        message={confirmation.message}
        isDanger={confirmation.isDanger}
      />
      <UniversityNameDialog
        isOpen={renameUniversityName !== null}
        currentName={renameUniversityName ?? ''}
        programCount={renameUniversityName === null ? 0 : applications.filter(app => universityKey(app.universityName) === universityKey(renameUniversityName)).length}
        onClose={() => setRenameUniversityName(null)}
        onSubmit={submitUniversityRename}
      />

      <Suspense fallback={<div className="flex justify-center py-12"><LoadingSpinner text="Loading…" /></div>}>
        <ApplicationModal
          isOpen={isModalOpen}
          onClose={closeModal}
          onSave={handleSave}
          onDelete={requestDelete}
          onDuplicate={duplicateApplication}
          applicationToEdit={editingApplication || undefined}
          initialDeadline={initialDeadline}
          initialStatus={initialStatus}
          applications={applications}
          globalRecommenders={recommenders}
          onAddGlobalRecommender={addGlobalRecommender}
        />
        <FacultyContactModal
          isOpen={isFacultyModalOpen}
          onClose={closeFacultyModal}
          onSave={handleSaveFacultyContact}
          applications={applications}
        />
        <HelpModal
          isOpen={isHelpOpen}
          onClose={handleCloseHelp}
          onRestartOnboarding={handleRestartOnboarding}
        />
      </Suspense>

      <Suspense fallback={<div className="flex justify-center py-12"><LoadingSpinner text="Loading…" /></div>}>
        {isComparisonOpen && (
          <ComparisonModal
            isOpen={true}
            onClose={handleCloseComparison}
            applications={getSelectedApplications()}
          />
        )}
      </Suspense>

      {/* Command Palette */}
      <CommandPalette
        isOpen={commandPalette.isOpen}
        onClose={commandPalette.close}
      />

      {/* Bulk Operations Modal */}
      <Suspense fallback={null}>
        {isBulkOperationsOpen && (
          <BulkOperationsModal
            isOpen={true}
            onClose={handleCloseBulkOps}
            selectedApplications={getSelectedApplications()}
            onUpdate={handleBulkUpdate}
          />
        )}
      </Suspense>

      {/* Settings Modal */}
      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            isOpen={true}
            onClose={handleCloseSettings}
            onOpenKanbanConfig={handleOpenKanbanConfig}
            onOpenColumnConfig={handleOpenColumnConfig}
            onOpenAutomationRules={handleOpenAutomationRules}
            onOpenViewPresets={handleOpenViewPresets}
            initialTab={settingsTab}
            ai={ai}
            onRestartOnboarding={handleRestartOnboarding}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isAIOpen && (
          <AIAssistantModal
            isOpen={true}
            onClose={handleCloseAI}
            applications={applications}
            ai={ai}
            onOpenSettings={handleOpenAISettings}
          />
        )}
      </Suspense>

      {isQuickCaptureOpen && (
        <QuickCaptureModal
          isOpen={true}
          onClose={handleCloseQuickCapture}
          onSave={handleQuickCaptureSave}
          initialText={quickCaptureText}
        />
      )}

      {/* Export Config Modal */}
      {isExportConfigOpen && (
        <ExportConfigModal
          isOpen={true}
          onClose={handleCloseExportConfig}
          applications={selectedCount > 0 ? getSelectedApplications() : finalFilteredApplications}
          initialFormat={exportInitialFormat}
          onExport={(format, selectedFields, icsOptions) => {
            const mappedFormat = format === 'markdown' ? 'md' : format;
            handleExport(mappedFormat, selectedFields, icsOptions);
            setIsExportConfigOpen(false);
          }}
        />
      )}

      {/* Import Wizard Modal */}
      <Suspense fallback={null}>
        {isImportModalOpen && (
          <ImportModal
            isOpen={true}
            onClose={handleCloseImport}
            existingApplications={applications}
            onConfirmImport={handleConfirmImport}
          />
        )}
      </Suspense>

      {/* Kanban Config Modal */}
      {isKanbanConfigOpen && (
        <KanbanConfigModal
          isOpen={true}
          onClose={handleCloseKanbanConfig}
        />
      )}

      {isColumnConfigOpen && (
        <ColumnConfigModal
          isOpen={true}
          onClose={handleCloseColumnConfig}
          viewMode={viewMode}
        />
      )}

      {/* View Preset Modal */}
      {isViewPresetOpen && (
        <ViewPresetModal
          isOpen={true}
          onClose={handleCloseViewPreset}
          viewMode={viewMode}
          currentState={viewPresetCurrentState}
        />
      )}

      {/* Automation Rules Modal */}
      {isAutomationRulesOpen && (
        <AutomationRulesModal
          isOpen={true}
          onClose={handleCloseAutomationRules}
        />
      )}



      {/* Advanced Filter Builder */}
      <Suspense fallback={null}>
      {isAdvancedFilterOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center liquid-glass-modal">
          <div className="liquid-glass-modal-content rounded-2xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-[#f4f4f5]">Advanced Filter Builder</h2>
              <button
                onClick={() => setIsAdvancedFilterOpen(false)}
                className="p-2 hover:bg-[#27272a] rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5]"
                aria-label="Close advanced filter builder"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <AdvancedFilterBuilder
              filter={activeFilter}
              onFilterChange={setActiveFilter}
              onSave={(name, filter) => saveFilter(name, filter)}
              savedFilters={savedFilters}
              onLoadFilter={(id) => loadFilter(id)}
              onDeleteFilter={(id) => deleteFilter(id)}
            />
            {activeFilter && (
              <div className="mt-4 flex gap-2">
                <button
                  onClick={clearFilter}
                  className="px-4 py-2 border border-[#27272a] rounded-lg hover:bg-[#27272a] text-[#f4f4f5]"
                >
                  Clear Filter
                </button>
                <button
                  onClick={() => setIsAdvancedFilterOpen(false)}
                  className="px-4 py-2 bg-[#dc2626] text-white rounded-lg hover:bg-[#b91c1c] transition-colors"
                >
                  Apply Filter
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      </Suspense>

      <ToastContainer toasts={toasts} onRemove={removeToast} />
      <StorageRecoveryModal
        isOpen={storageRecovery.isRecoveryModalOpen}
        error={storageRecovery.error}
        quarantinedSnapshot={storageRecovery.quarantinedSnapshot}
        snapshots={storageRecovery.snapshots}
        isBusy={storageRecovery.isBusy}
        onRestore={storageRecovery.restoreSnapshot}
        onExport={storageRecovery.exportSnapshot}
        onStartFresh={storageRecovery.startFresh}
        onClose={storageRecovery.dismissRecoveryModal}
      />
      </div>
    </MotionConfig>
    </StatusRegistryProvider>
  );
};

export default App;
