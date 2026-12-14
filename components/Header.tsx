import React, { useRef, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ProgramType, Application } from '../types';
import { PROGRAM_TYPE_OPTIONS } from '../constants';
import Tooltip from './Tooltip';
import { useClickOutside } from '../hooks/useClickOutside';
import AdvancedSearchBar from './AdvancedSearchBar';
import { ViewMode } from '../hooks/useViewState';
import { MaterialIcon } from './ApplicationFormUI';

interface HeaderProps {
  onAddNew: () => void;
  onAddFaculty: () => void;
  defaultProgramType: ProgramType;
  onSetDefaultProgramType: (type: ProgramType) => void;
  onExport: (format: 'csv' | 'json' | 'ics' | 'md' | 'pdf') => void;
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
  viewMode: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  onShowHelp?: () => void;
  onOpenSettings?: () => void;
  onQuickCapture?: (text: string) => void;
  onOpenAI?: () => void;
  applications: Application[];
  onSearch?: (results: Application[], query: string) => void;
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
        className={`relative p-2 rounded-lg transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[#dc2626] ${isActive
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
}) => {
  const [quickInput, setQuickInput] = useState('');
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = useState(false);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const quickCaptureRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const pointerSelectedViewRef = useRef<ViewMode | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  useClickOutside(moreMenuRef, () => {
    setShowMoreMenu(false);
    setShowExportMenu(false);
  });

  useClickOutside(quickCaptureRef, () => {
    setIsQuickCaptureOpen(false);
  });

  const handleViewChange = useCallback((mode: ViewMode) => {
    onViewChange(mode);
  }, [onViewChange]);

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

  const submitQuickCapture = useCallback(() => {
    const trimmed = quickInput.trim();
    if (!trimmed || !onQuickCapture) return;
    onQuickCapture(trimmed);
    setQuickInput('');
    setIsQuickCaptureOpen(false);
  }, [quickInput, onQuickCapture]);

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

          {/* Always-visible View Navigation Bar */}
          <nav
            className="flex liquid-glass-nav p-1.5 rounded-xl items-center gap-1 overflow-x-auto max-w-full"
            aria-label="View tabs"
          >
            {/* Applications Section */}
            <div className="flex items-center gap-1 px-0.5" aria-label="Applications view group">
              <ViewIconButton mode="list" icon="list" label="List View" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
              <ViewIconButton mode="kanban" icon="view_kanban" label="Kanban Board" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
              <ViewIconButton mode="budget" icon="attach_money" label="Budget" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
            </div>

            <div className="h-5 w-px bg-[#27272a] mx-1 flex-shrink-0" aria-hidden="true"></div>

            {/* Schedule Section */}
            <div className="flex items-center gap-1 px-0.5" aria-label="Schedule view group">
              <ViewIconButton mode="timeline" icon="timeline" label="Timeline" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
              <ViewIconButton mode="calendar" icon="calendar_month" label="Calendar" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
            </div>

            <div className="h-5 w-px bg-[#27272a] mx-1 flex-shrink-0" aria-hidden="true"></div>

            {/* Resources Section */}
            <div className="flex items-center gap-1 px-0.5" aria-label="Resources view group">
              <ViewIconButton mode="faculty" icon="school" label="Faculty" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
              <ViewIconButton mode="recommenders" icon="assignment_ind" label="Recommenders" viewMode={viewMode} onPointerDown={handleViewPointerDown} onClick={handleViewClick} />
            </div>
          </nav>

          <div className="h-8 w-px bg-[#27272a] mx-1 hidden sm:block"></div>

          {/* More Menu */}
          <div className="relative" ref={moreMenuRef}>
            <Tooltip content="More Options">
              <button
                onClick={() => { setShowMoreMenu(!showMoreMenu); setShowExportMenu(false); }}
                className="flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                aria-label="More options"
              >
                <MaterialIcon name="more_vert" className="text-lg" />
              </button>
            </Tooltip>
            {showMoreMenu && (
              <div className="absolute right-0 mt-2 w-64 liquid-glass-modal-content rounded-xl py-2 z-20">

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
                    <div className="pl-10 bg-[#18181b]">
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
                  onClick={() => { fileInputRef.current?.click(); setShowMoreMenu(false); }}
                  className="w-full text-left px-4 py-2.5 text-sm text-[#f4f4f5] hover:bg-[#27272a] flex items-center gap-3"
                >
                  <MaterialIcon name="upload" className="text-lg text-[#a1a1aa]" />
                  <span>Import Data</span>
                </button>
              </div>
            )}
          </div>

          <label htmlFor="file-import" className="sr-only">
            Import data file
          </label>
          <input
            id="file-import"
            type="file"
            ref={fileInputRef}
            onChange={onImport}
            accept=".json,.csv"
            className="hidden"
            title="Import data file"
          />

          {/* Primary Actions - Always visible on top */}
          {onOpenAI && (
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
          <Tooltip content="Add New Faculty Contact">
            <button
              onClick={onAddFaculty}
              className="flex items-center gap-2 px-3 py-2 border border-[#dc2626]/20 bg-[rgba(220,38,38,0.1)] rounded-xl text-sm font-medium text-[#f4f4f5] hover:bg-[rgba(220,38,38,0.2)] transition-colors"
            >
              <MaterialIcon name="person_add" className="text-lg text-[#a1a1aa]" />
              <span className="hidden lg:inline">Faculty</span>
            </button>
          </Tooltip>

          {/* Non-overlapping Quick Capture Popover */}
          {onQuickCapture && (
            <div className="relative" ref={quickCaptureRef}>
              <Tooltip content="Quick Capture (Ctrl+Shift+C)">
                <button
                  type="button"
                  onClick={() => {
                    setIsQuickCaptureOpen(prev => {
                      const next = !prev;
                      if (next) {
                        requestAnimationFrame(() => quickInputRef.current?.focus());
                      }
                      return next;
                    });
                  }}
                  aria-expanded={isQuickCaptureOpen}
                  aria-haspopup="dialog"
                  aria-label="Quick capture application"
                  className={`flex items-center justify-center w-10 h-10 border rounded-xl transition-colors ${
                    isQuickCaptureOpen
                      ? 'border-[#dc2626]/40 bg-[#dc2626]/15 text-[#fca5a5]'
                      : 'border-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]'
                  }`}
                >
                  <MaterialIcon name="bolt" className="text-lg" />
                </button>
              </Tooltip>

              {isQuickCaptureOpen && (
                <div
                  role="dialog"
                  aria-label="Quick capture popover"
                  className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] liquid-glass-modal-content rounded-xl p-3 z-30 shadow-xl border border-[#27272a]"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] flex items-center gap-1.5">
                      <MaterialIcon name="bolt" className="text-sm text-[#dc2626]" />
                      Quick Capture
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsQuickCaptureOpen(false)}
                      aria-label="Close quick capture"
                      className="p-1 rounded text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                    >
                      <MaterialIcon name="close" className="text-sm" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={quickInputRef}
                      type="text"
                      value={quickInput}
                      onChange={(e) => setQuickInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && quickInput.trim()) {
                          e.preventDefault();
                          submitQuickCapture();
                        } else if (e.key === 'Escape') {
                          setQuickInput('');
                          setIsQuickCaptureOpen(false);
                        }
                      }}
                      placeholder="MIT, PhD CS, Dec 15"
                      aria-label="Quick capture input"
                      className="flex-1 px-3 py-2 border border-[#27272a] bg-[#09090b] rounded-lg text-sm text-[#f4f4f5] placeholder:text-[#a1a1aa]/50 focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                    />
                    <button
                      type="button"
                      onClick={submitQuickCapture}
                      disabled={!quickInput.trim()}
                      className="px-3 py-2 bg-[#dc2626] text-white rounded-lg text-sm font-medium hover:bg-[#b91c1c] disabled:opacity-40 transition-colors"
                    >
                      Add
                    </button>
                  </div>
                  <p className="text-[11px] text-[#a1a1aa] mt-2">
                    Press Enter to parse and open Quick Capture.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Add New Application Button */}
          <Tooltip content="Create New Application (Ctrl+N)">
            <motion.button
              onClick={onAddNew}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-2 bg-[#dc2626] text-white rounded-xl text-sm font-medium hover:bg-[#b91c1c] transition-colors shadow-none flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-[#fca5a5] focus:ring-offset-2 focus:ring-offset-[#09090b]"
            >
              <MaterialIcon name="add" className="text-lg" />
              <span className="hidden sm:inline">Add New</span>
            </motion.button>
          </Tooltip>
        </div>
      </div>

      {/* Second Row: Unified Search Bar */}
      <div className="max-w-2xl">
        <AdvancedSearchBar
          applications={applications}
          onSearch={onSearch}
          placeholder="Search applications..."
        />
      </div>
    </header>
  );
};

export default React.memo(Header);
