import React, { useRef, useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ProgramType, Application } from '../types';
import { PROGRAM_TYPE_OPTIONS } from '../constants';
import Tooltip from './Tooltip';
import { useClickOutside } from '../hooks/useClickOutside';
import AdvancedSearchBar from './AdvancedSearchBar';
import AlertCenter from './AlertCenter';
import { UseAlertsReturn } from '../hooks/useAlerts';
import { ViewMode } from '../hooks/useViewState';
import { MaterialIcon } from './ApplicationFormUI';

type ViewSection = 'apps' | 'schedule' | 'resources';

interface HeaderProps {
  onAddNew: () => void;
  onAddFaculty: () => void;
  defaultProgramType: ProgramType;
  onSetDefaultProgramType: (type: ProgramType) => void;
  onExport: (format: 'csv' | 'json' | 'ics' | 'md' | 'pdf') => void;
  onImport: () => void;
  viewMode: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  onShowHelp?: () => void;
  onOpenSettings?: () => void;
  onQuickCapture?: (text: string) => void;
  onOpenAI?: () => void;
  applications: Application[];
  onSearch: (results: Application[], query: string) => void;
  alertsState?: UseAlertsReturn;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  isOnboardingActive?: boolean;
}

interface ViewIconButtonProps {
  mode: ViewMode;
  icon: string;
  label: string;
  viewMode: ViewMode;
  onPointerDown: (event: React.PointerEvent<HTMLButtonElement>, mode: ViewMode) => void;
  onClick: (mode: ViewMode) => void;
}

const ViewIconButton = React.memo(({ mode, icon, label, viewMode, onPointerDown, onClick }: ViewIconButtonProps) => {
  const isActive = viewMode === mode;
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={isActive}
        onPointerDown={(event) => onPointerDown(event, mode)}
        onClick={() => onClick(mode)}
        className={`relative p-2 rounded-lg transition-all duration-200 ${isActive
          ? 'text-[#f4f4f5] bg-[#27272a]'
          : 'text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]'
        }`}
      >
        <MaterialIcon name={icon} className="text-xl" />
        {isActive && (
          <div className="absolute inset-0 rounded-lg bg-white/10 opacity-50 pointer-events-none filter blur-[1px]"></div>
        )}
      </button>
    </Tooltip>
  );
});

const Header: React.FC<HeaderProps> = ({
  onAddNew,
  onAddFaculty,
  defaultProgramType,
  onSetDefaultProgramType,
  onExport,
  onImport,
  viewMode,
  onViewChange,
  onShowHelp,
  onOpenSettings,
  onQuickCapture,
  onOpenAI,
  applications,
  onSearch,
  alertsState,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  isOnboardingActive = false,
}) => {
  const isMinimalHeader = isOnboardingActive || applications.length === 0;
  const [quickInput, setQuickInput] = useState('');
  const quickInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuButtonRef = useRef<HTMLButtonElement>(null);
  const pointerSelectedViewRef = useRef<ViewMode | null>(null);
  const sectionRefs = useRef<Record<ViewSection, HTMLDivElement | null>>({
    apps: null,
    schedule: null,
    resources: null,
  });
  const pendingFocusRef = useRef<{ section: ViewSection; target: 'first' | 'last' | 'toggle' } | null>(null);
  const suppressedFocusSectionRef = useRef<ViewSection | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [isAddNewHovered, setIsAddNewHovered] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [expandDirection, setExpandDirection] = useState<'left' | 'right'>('left');
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const buttonRef = useRef<HTMLDivElement>(null);

  useClickOutside(moreMenuRef, () => {
    setShowMoreMenu(false);
    setShowExportMenu(false);
  });

  useEffect(() => {
    if (!showMoreMenu) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowMoreMenu(false);
        setShowExportMenu(false);
        moreMenuButtonRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showMoreMenu]);

  useEffect(() => {
    if (!isAddNewHovered) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (hoverTimeoutRef.current) {
          clearTimeout(hoverTimeoutRef.current);
          hoverTimeoutRef.current = null;
        }
        setQuickInput('');
        setIsInputFocused(false);
        setIsAddNewHovered(false);
        quickInputRef.current?.blur();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAddNewHovered]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  // Calculate available space and determine expansion direction
  const calculateExpandDirection = () => {
    if (!buttonRef.current) return;

    const buttonRect = buttonRef.current.getBoundingClientRect();
    const inputWidth = 256; // w-64 = 256px
    const margin = 8; // mr-2 or ml-2 = 8px
    const totalSpaceNeeded = inputWidth + margin + 20; // Add 20px buffer

    const spaceOnLeft = buttonRect.left;
    const spaceOnRight = window.innerWidth - buttonRect.right;

    // Prefer left if space is equal or if left has enough space
    if (spaceOnLeft >= totalSpaceNeeded) {
      setExpandDirection('left');
    } else if (spaceOnRight >= totalSpaceNeeded) {
      setExpandDirection('right');
    } else {
      // If neither side has enough space, choose the side with more space
      setExpandDirection(spaceOnLeft >= spaceOnRight ? 'left' : 'right');
    }
  };

  useEffect(() => {
    calculateExpandDirection();

    const handleResize = () => {
      calculateExpandDirection();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Track mouse hover and keyboard focus for expanding toolbar
  const [hoveredSection, setHoveredSection] = useState<ViewSection | null>(null);
  const [focusedSection, setFocusedSection] = useState<ViewSection | null>(null);

  // Track last used views without scheduling an extra render on every view change.
  const lastAppViewRef = useRef<ViewMode>('list');
  const lastScheduleViewRef = useRef<ViewMode>('timeline');
  const lastResourceViewRef = useRef<ViewMode>('faculty');

  const getSectionForView = (mode: ViewMode): ViewSection => {
    if (['list', 'kanban', 'budget'].includes(mode)) return 'apps';
    if (['timeline', 'calendar'].includes(mode)) return 'schedule';
    return 'resources';
  };

  if (['list', 'kanban', 'budget'].includes(viewMode)) {
    lastAppViewRef.current = viewMode;
  } else if (['timeline', 'calendar'].includes(viewMode)) {
    lastScheduleViewRef.current = viewMode;
  } else if (['faculty', 'recommenders'].includes(viewMode)) {
    lastResourceViewRef.current = viewMode;
  }

  const isAppView = ['list', 'kanban', 'budget'].includes(viewMode);
  const isScheduleView = ['timeline', 'calendar'].includes(viewMode);
  const isResourceView = ['faculty', 'recommenders'].includes(viewMode);

  const showApps = isAppView || hoveredSection === 'apps' || focusedSection === 'apps';
  const showSchedule = isScheduleView || hoveredSection === 'schedule' || focusedSection === 'schedule';
  const showResources = isResourceView || hoveredSection === 'resources' || focusedSection === 'resources';

  const isSectionActive = (section: ViewSection): boolean => {
    if (section === 'apps') return isAppView;
    if (section === 'schedule') return isScheduleView;
    return isResourceView;
  };

  const isSectionExpanded = (section: ViewSection): boolean => {
    if (section === 'apps') return showApps;
    if (section === 'schedule') return showSchedule;
    return showResources;
  };

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;

    const container = sectionRefs.current[pending.section];
    if (!container) return;

    const buttons = container.querySelectorAll<HTMLButtonElement>('button');
    if (buttons.length === 0) return;

    pendingFocusRef.current = null;
    if (pending.target === 'last') {
      buttons[buttons.length - 1].focus();
    } else {
      buttons[0].focus();
    }
  }, [showApps, showSchedule, showResources]);

  const handleSectionFocus = (section: ViewSection, event: React.FocusEvent<HTMLDivElement>) => {
    if (suppressedFocusSectionRef.current === section) {
      suppressedFocusSectionRef.current = null;
      return;
    }

    if (!isSectionExpanded(section)) {
      const relatedTarget = event.relatedTarget as Node | null;
      const isReverseEntry = Boolean(
        relatedTarget &&
        (event.currentTarget.compareDocumentPosition(relatedTarget) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
      pendingFocusRef.current = { section, target: isReverseEntry ? 'last' : 'first' };
    }

    setFocusedSection(section);
  };

  const handleSectionBlur = (section: ViewSection, event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocusedSection((current) => (current === section ? null : current));
    }
  };

  const handleSectionKeyDown = (section: ViewSection, event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !isSectionActive(section) && isSectionExpanded(section)) {
      event.preventDefault();
      event.stopPropagation();
      suppressedFocusSectionRef.current = section;
      pendingFocusRef.current = { section, target: 'toggle' };
      setFocusedSection((current) => (current === section ? null : current));
      setHoveredSection((current) => (current === section ? null : current));
    }
  };

  const handleViewChange = (mode: ViewMode) => {
    setHoveredSection(getSectionForView(mode));
    onViewChange(mode);
  };

  const handleViewPointerDown = useCallback((event: React.PointerEvent<HTMLButtonElement>, mode: ViewMode) => {
    if (event.button !== 0) return;

    pointerSelectedViewRef.current = mode;
    handleViewChange(mode);
  }, [handleViewChange]);

  const handleViewClick = useCallback((mode: ViewMode) => {
    if (pointerSelectedViewRef.current === mode) {
      pointerSelectedViewRef.current = null;
      return;
    }

    handleViewChange(mode);
  }, [handleViewChange]);

  return (
    <header className="mb-6">
      {/* Top Row: Logo, Toolbar, Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-3">
        <div className="flex items-center gap-3">
          <img
            src="./AcademiaTrack.png"
            alt="AcademiaTrack"
            className="w-10 h-10 object-contain"
          />
          <div>
            <h1 className="text-3xl font-bold text-[#f4f4f5] tracking-tight">
              AcademiaTrack
            </h1>
            <p className="text-[#a1a1aa] mt-1">
              Manage your academic applications efficiently
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {!isMinimalHeader && (
            <>
              {/* Expanding Toolbar */}
              <nav
                className="flex liquid-glass-nav p-1.5 rounded-xl items-center gap-1 transition-all duration-300 relative overflow-hidden"
                aria-label="View tabs"
              >
            {/* Applications Section */}
            <div
              ref={(el) => { sectionRefs.current.apps = el; }}
              role="group"
              className="flex items-center"
              aria-label="Applications view group"
              onMouseEnter={() => setHoveredSection('apps')}
              onMouseLeave={() => setHoveredSection(null)}
              onFocus={(event) => handleSectionFocus('apps', event)}
              onBlur={(event) => handleSectionBlur('apps', event)}
              onKeyDown={(event) => handleSectionKeyDown('apps', event)}
            >
              {showApps ? (
                <div className="flex items-center gap-1 animate-fadeIn px-1">
                  <ViewIconButton mode="list" icon="list" label="List View" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                  <ViewIconButton mode="kanban" icon="view_kanban" label="Kanban Board" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                  <ViewIconButton mode="budget" icon="attach_money" label="Budget" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleViewChange(lastAppViewRef.current)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#f4f4f5] transition-colors"
                >
                  <span>Applications</span>
                </button>
              )}
            </div>

            <div className="h-5 w-px bg-[#27272a] mx-1"></div>

            {/* Schedule Section */}
            <div
              ref={(el) => { sectionRefs.current.schedule = el; }}
              role="group"
              className="flex items-center"
              aria-label="Schedule view group"
              onMouseEnter={() => setHoveredSection('schedule')}
              onMouseLeave={() => setHoveredSection(null)}
              onFocus={(event) => handleSectionFocus('schedule', event)}
              onBlur={(event) => handleSectionBlur('schedule', event)}
              onKeyDown={(event) => handleSectionKeyDown('schedule', event)}
            >
              {showSchedule ? (
                <div className="flex items-center gap-1 animate-fadeIn px-1">
                  <ViewIconButton mode="timeline" icon="timeline" label="Timeline" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                  <ViewIconButton mode="calendar" icon="calendar_month" label="Calendar" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleViewChange(lastScheduleViewRef.current)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#f4f4f5] transition-colors"
                >
                  <span>Schedule</span>
                </button>
              )}
            </div>

            <div className="h-5 w-px bg-[#27272a] mx-1"></div>

            {/* Resources Section */}
            <div
              ref={(el) => { sectionRefs.current.resources = el; }}
              role="group"
              className="flex items-center"
              aria-label="Resources view group"
              onMouseEnter={() => setHoveredSection('resources')}
              onMouseLeave={() => setHoveredSection(null)}
              onFocus={(event) => handleSectionFocus('resources', event)}
              onBlur={(event) => handleSectionBlur('resources', event)}
              onKeyDown={(event) => handleSectionKeyDown('resources', event)}
            >
              {showResources ? (
                <div className="flex items-center gap-1 animate-fadeIn px-1">
                  <ViewIconButton mode="faculty" icon="school" label="Faculty" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                  <ViewIconButton mode="recommenders" icon="assignment_ind" label="Recommenders" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleViewChange(lastResourceViewRef.current)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#f4f4f5] transition-colors"
                >
                  <span>Resources</span>
                </button>
              )}
            </div>
          </nav>

          <div className="h-8 w-px bg-[#27272a] mx-1 hidden sm:block"></div>

          {/* Undo / Redo */}
          {(onUndo || onRedo) && (
            <div className="flex items-center border border-[#27272a] rounded-xl" role="group" aria-label="History controls">
              {onUndo && (
                <Tooltip content="Undo (Ctrl+Z)">
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    className={`flex items-center justify-center w-9 h-10 rounded-l-xl transition-colors ${
                      canUndo
                        ? 'text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]'
                        : 'text-[#52525b] opacity-50 cursor-not-allowed'
                    }`}
                    aria-label="Undo"
                  >
                    <MaterialIcon name="undo" className="text-lg" />
                  </button>
                </Tooltip>
              )}
              {onUndo && onRedo && <div className="h-5 w-px bg-[#27272a]" aria-hidden="true" />}
              {onRedo && (
                <Tooltip content="Redo (Ctrl+Y / Ctrl+Shift+Z)">
                  <button
                    type="button"
                    onClick={onRedo}
                    disabled={!canRedo}
                    className={`flex items-center justify-center w-9 h-10 rounded-r-xl transition-colors ${
                      canRedo
                        ? 'text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]'
                        : 'text-[#52525b] opacity-50 cursor-not-allowed'
                    }`}
                    aria-label="Redo"
                  >
                    <MaterialIcon name="redo" className="text-lg" />
                  </button>
                </Tooltip>
              )}
            </div>
          )}

          {/* More Menu */}
          <div className="relative" ref={moreMenuRef}>
            <Tooltip content="More Options">
              <button
                ref={moreMenuButtonRef}
                type="button"
                aria-expanded={showMoreMenu}
                aria-haspopup="true"
                aria-controls="more-options-menu"
                onClick={() => { setShowMoreMenu(!showMoreMenu); setShowExportMenu(false); }}
                className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                aria-label="More options"
              >
                <MaterialIcon name="more_vert" className="text-lg" />
              </button>
            </Tooltip>
            {showMoreMenu && (
              <div id="more-options-menu" className="absolute right-0 mt-2 w-64 liquid-glass-modal-content rounded-xl py-2 z-20">

                {/* Default Program Selector */}
                <div className="px-4 py-2">
                  <label htmlFor="default-program-type" className="text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider block mb-1">
                    Default Program
                  </label>
                  <select
                    id="default-program-type"
                    value={defaultProgramType}
                    onChange={(e) => onSetDefaultProgramType(e.target.value as ProgramType)}
                    className="w-full text-sm rounded-lg border-[#27272a] bg-[#09090b] py-1.5 pl-3 pr-8 text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                  >
                    {PROGRAM_TYPE_OPTIONS.map(type => <option key={type} value={type} className="bg-[#18181b]">{type}</option>)}
                  </select>
                </div>

                <hr className="my-2 border-[#27272a]" />

                {/* Help */}
                <button
                  onClick={() => { onShowHelp?.(); setShowMoreMenu(false); }}
                  className="w-full text-left px-4 py-2.5 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center gap-3"
                >
                  <MaterialIcon name="help" className="text-lg text-[#a1a1aa]" />
                  <span>Help & Documentation</span>
                </button>

                {/* Settings */}
                {onOpenSettings && (
                  <button
                    onClick={() => { onOpenSettings(); setShowMoreMenu(false); }}
                    className="w-full text-left px-4 py-2.5 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center gap-3"
                  >
                    <MaterialIcon name="settings" className="text-lg text-[#a1a1aa]" />
                    <span>Settings</span>
                  </button>
                )}

                <hr className="my-2 border-[#27272a]" />

                {/* Export submenu */}
                <div className="relative group">
                  <button
                    type="button"
                    aria-expanded={showExportMenu}
                    aria-controls="export-submenu"
                    onClick={() => setShowExportMenu(!showExportMenu)}
                    className="w-full text-left px-4 py-2.5 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center justify-between"
                  >
                    <span className="flex items-center gap-3">
                      <MaterialIcon name="download" className="text-lg text-[#a1a1aa]" />
                      <span>Export</span>
                    </span>
                    <MaterialIcon name={showExportMenu ? 'expand_less' : 'expand_more'} className="text-sm text-[#a1a1aa]" />
                  </button>
                  {showExportMenu && (
                    <div id="export-submenu" className="pl-10 bg-[#18181b]">
                      <button onClick={() => { onExport('csv'); setShowMoreMenu(false); setShowExportMenu(false); }} className="w-full text-left px-4 py-2 text-sm text-[#f4f4f5] hover:bg-[#27272a]">CSV</button>
                      <button onClick={() => { onExport('json'); setShowMoreMenu(false); setShowExportMenu(false); }} className="w-full text-left px-4 py-2 text-sm text-[#f4f4f5] hover:bg-[#27272a]">JSON</button>
                      <button onClick={() => { onExport('md'); setShowMoreMenu(false); setShowExportMenu(false); }} className="w-full text-left px-4 py-2 text-sm text-[#f4f4f5] hover:bg-[#27272a]">Markdown (.md)</button>
                      <button onClick={() => { onExport('ics'); setShowMoreMenu(false); setShowExportMenu(false); }} className="w-full text-left px-4 py-2 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center gap-2">
                        <MaterialIcon name="calendar_month" className="text-sm text-[#a1a1aa]" />Calendar (.ics)
                      </button>
                      <button onClick={() => { onExport('pdf'); setShowMoreMenu(false); setShowExportMenu(false); }} className="w-full text-left px-4 py-2 text-sm text-[#f4f4f5] hover:bg-[#27272a]">PDF</button>
                    </div>
                  )}
                </div>

                {/* Import */}
                <button
                  onClick={() => { onImport(); setShowMoreMenu(false); }}
                  className="w-full text-left px-4 py-2.5 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center gap-3"
                >
                  <MaterialIcon name="upload" className="text-lg text-[#a1a1aa]" />
                  <span>Import Data</span>
                </button>
              </div>
            )}
          </div>
            </>
          )}

          {isMinimalHeader && !isOnboardingActive && (
            <>
              {onShowHelp && (
                <Tooltip content="Help & Documentation">
                  <button
                    type="button"
                    onClick={onShowHelp}
                    className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                    aria-label="Help and documentation"
                  >
                    <MaterialIcon name="help" className="text-lg" />
                  </button>
                </Tooltip>
              )}
              {onOpenSettings && (
                <Tooltip content="Settings">
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                    aria-label="Open settings"
                  >
                    <MaterialIcon name="settings" className="text-lg" />
                  </button>
                </Tooltip>
              )}
            </>
          )}

          {/* Primary Actions */}
          {!isMinimalHeader && alertsState && (
            <AlertCenter
              alertsState={alertsState}
              onOpenSettings={onOpenSettings}
            />
          )}
          {!isMinimalHeader && onOpenAI && (
            <Tooltip content="AI Assistant">
              <button
                onClick={onOpenAI}
                className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                aria-label="Open AI assistant"
              >
                <MaterialIcon name="neurology" className="text-lg" />
              </button>
            </Tooltip>
          )}
          {!isMinimalHeader && (
            <Tooltip content="Add New Faculty Contact">
              <button
                onClick={onAddFaculty}
                className="flex items-center gap-2 px-3 py-2 border border-[#dc2626]/20 bg-[rgba(220,38,38,0.1)] rounded-xl text-sm font-medium text-[#f4f4f5] hover:bg-[rgba(220,38,38,0.2)] transition-colors"
              >
                <MaterialIcon name="person_add" className="text-lg text-[#a1a1aa]" />
                <span className="hidden lg:inline">Faculty</span>
              </button>
            </Tooltip>
          )}

          {/* Quick Capture — toggleable button visible on all screen sizes */}
          {!isMinimalHeader && onQuickCapture && (
            <Tooltip content="Quick Capture (Ctrl+Shift+C)">
              <button
                type="button"
                aria-expanded={isAddNewHovered}
                aria-controls="quick-capture-panel"
                onClick={() => {
                  if (hoverTimeoutRef.current) {
                    clearTimeout(hoverTimeoutRef.current);
                    hoverTimeoutRef.current = null;
                  }
                  if (isAddNewHovered) {
                    setIsAddNewHovered(false);
                    setIsInputFocused(false);
                    quickInputRef.current?.blur();
                  } else {
                    setIsAddNewHovered(true);
                    requestAnimationFrame(() => quickInputRef.current?.focus());
                  }
                }}
                className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                aria-label="Quick capture application"
              >
                <MaterialIcon name="bolt" className="text-lg" />
              </button>
            </Tooltip>
          )}

          {/* Expandable Add New Button with Quick Capture */}
          {!isOnboardingActive && (
            <div
              ref={buttonRef}
              className="relative"
            onMouseEnter={() => {
              // Clear any pending timeout
              if (hoverTimeoutRef.current) {
                clearTimeout(hoverTimeoutRef.current);
                hoverTimeoutRef.current = null;
              }
              setIsAddNewHovered(true);
            }}
            onMouseLeave={() => {
              // Only close if input is not focused (user is not typing)
              if (!isInputFocused) {
                // Delay hiding the quick input to allow time to move mouse to it
                hoverTimeoutRef.current = setTimeout(() => {
                  setIsAddNewHovered(false);
                  // Clear input when mouse leaves if it's empty
                  if (!quickInput.trim()) {
                    setQuickInput('');
                  }
                }, 300); // 300ms delay before collapsing
              }
            }}
          >
            <Tooltip content="Create New Application (Ctrl+N)">
              <motion.button
                onClick={onAddNew}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="flex items-center gap-2 px-4 py-2 bg-[#dc2626] text-white rounded-xl text-sm font-medium hover:bg-[#b91c1c] transition-colors shadow-none flex-shrink-0 relative z-10 focus:outline-none focus:ring-2 focus:ring-[#fca5a5] focus:ring-offset-2 focus:ring-offset-[#09090b]"
              >
                <MaterialIcon name="add" className="text-lg" />
                <span className="hidden sm:inline">Add New</span>
              </motion.button>
            </Tooltip>

            {/* Quick Capture Input - Expands on hover or toggle (absolute positioned to avoid layout shift) */}
            {onQuickCapture && (
              <div
                id="quick-capture-panel"
                className={`absolute top-0 transition-all duration-300 ease-in-out overflow-hidden z-20 ${expandDirection === 'left' ? 'right-full mr-2' : 'left-full ml-2'
                  } ${isAddNewHovered ? 'w-64 opacity-100 pointer-events-auto' : 'w-0 opacity-0 pointer-events-none'
                  }`}
                onMouseEnter={() => {
                  // Clear any pending timeout when mouse enters the input area
                  if (hoverTimeoutRef.current) {
                    clearTimeout(hoverTimeoutRef.current);
                    hoverTimeoutRef.current = null;
                  }
                  setIsAddNewHovered(true);
                }}
                onMouseLeave={() => {
                  // Only close if input is not focused (user is not typing)
                  if (!isInputFocused) {
                    // Delay hiding when mouse leaves the input area
                    hoverTimeoutRef.current = setTimeout(() => {
                      setIsAddNewHovered(false);
                      if (!quickInput.trim()) {
                        setQuickInput('');
                      }
                    }, 300);
                  }
                }}
              >
                <div className="relative w-64">
                  <input
                    ref={quickInputRef}
                    type="text"
                    aria-label="Quick capture application"
                    tabIndex={isAddNewHovered ? 0 : -1}
                    value={quickInput}
                    onChange={(e) => setQuickInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && quickInput.trim()) {
                        e.preventDefault();
                        onQuickCapture(quickInput.trim());
                        setQuickInput('');
                        quickInputRef.current?.blur();
                        setIsAddNewHovered(false);
                      } else if (e.key === 'Escape') {
                        setQuickInput('');
                        quickInputRef.current?.blur();
                        setIsAddNewHovered(false);
                      }
                    }}
                    onFocus={() => {
                      // Clear any pending timeout and keep input open
                      if (hoverTimeoutRef.current) {
                        clearTimeout(hoverTimeoutRef.current);
                        hoverTimeoutRef.current = null;
                      }
                      setIsInputFocused(true);
                      setIsAddNewHovered(true);
                    }}
                    onBlur={() => {
                      // When input loses focus, allow closing after delay
                      setIsInputFocused(false);
                      // Set timeout to close if mouse has also left
                      hoverTimeoutRef.current = setTimeout(() => {
                        setIsAddNewHovered(false);
                        if (!quickInput.trim()) {
                          setQuickInput('');
                        }
                      }, 300);
                    }}
                    placeholder="Quick add: MIT, PhD CS, Dec 15"
                    className="w-full px-4 py-2 pr-10 border border-[#27272a] bg-[#18181b] rounded-xl text-sm text-[#f4f4f5] placeholder:text-[#a1a1aa]/50 focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:border-transparent"
                  />
                  <MaterialIcon
                    name="bolt"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a1a1aa] text-lg pointer-events-none"
                  />
                </div>
              </div>
            )}
            </div>
          )}
        </div>
      </div>

      {/* Second Row: Compact Search Bar */}
      {!isMinimalHeader && (
        <div className="max-w-2xl">
          <AdvancedSearchBar
            applications={applications}
            onSearch={onSearch}
            placeholder="Search applications..."
          />
        </div>
      )}
    </header>
  );
};

export default React.memo(Header);
