import React from 'react';
import { SaveStatus } from '../hooks/useApplications';
import { MaterialIcon } from './ApplicationFormUI';

interface PersistenceBannerProps {
  saveStatus: SaveStatus;
  lastSaveError: string | null;
  loadError: string | null;
  corruptBackupKey: string | null;
  hasUnsavedChanges: boolean;
  autoSaveEnabled: boolean;
  onRetrySave: () => void;
  onEmergencyExportJSON: () => void;
  onRetryLoad: () => void;
  onStartFresh: () => void;
  onDownloadCorruptBackup: () => void;
  onDismissCorruptBackup: () => void;
}

const PersistenceBanner: React.FC<PersistenceBannerProps> = ({
  saveStatus,
  lastSaveError,
  loadError,
  corruptBackupKey,
  hasUnsavedChanges,
  autoSaveEnabled,
  onRetrySave,
  onEmergencyExportJSON,
  onRetryLoad,
  onStartFresh,
  onDownloadCorruptBackup,
  onDismissCorruptBackup,
}) => {
  const showLoadError = Boolean(loadError);
  const showSaveError = saveStatus === 'error';
  const showCorruptBackup = Boolean(corruptBackupKey);
  const showUnsavedBanner = hasUnsavedChanges && !showLoadError && !showSaveError;

  if (!showLoadError && !showSaveError && !showCorruptBackup && !showUnsavedBanner) {
    return null;
  }

  return (
    <div className="mb-4 space-y-2" role="region" aria-label="Data persistence status">
      {showLoadError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-100"
        >
          <div className="flex items-start gap-2.5">
            <MaterialIcon name="error" className="text-lg text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-100">Failed to load saved applications</p>
              <p className="text-xs text-red-200/90 mt-0.5">
                {loadError} Automatic saving is paused to prevent overwriting your existing data.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRetryLoad}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors"
            >
              Retry Load
            </button>
            <button
              type="button"
              onClick={onStartFresh}
              className="px-3 py-1.5 rounded-lg border border-red-400/40 text-red-100 text-xs font-medium hover:bg-red-500/20 transition-colors"
            >
              Start Fresh
            </button>
          </div>
        </div>
      )}

      {showSaveError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-100"
        >
          <div className="flex items-start gap-2.5">
            <MaterialIcon name="cloud_off" className="text-lg text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-100">Changes could not be saved</p>
              <p className="text-xs text-red-200/90 mt-0.5">
                {lastSaveError || 'An error occurred while writing your applications.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRetrySave}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors"
            >
              Retry Save
            </button>
            <button
              type="button"
              onClick={onEmergencyExportJSON}
              className="px-3 py-1.5 rounded-lg border border-red-400/40 text-red-100 text-xs font-medium hover:bg-red-500/20 transition-colors"
            >
              Emergency Export JSON
            </button>
          </div>
        </div>
      )}

      {showCorruptBackup && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <MaterialIcon name="warning" className="text-lg text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-100">Corrupted saved data was quarantined</p>
              <p className="text-xs text-amber-200/90 mt-0.5">
                A recovery copy of unreadable local data was preserved at <code className="font-mono text-amber-100">{corruptBackupKey}</code>. Download it for inspection or dismiss to remove it.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDownloadCorruptBackup}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 transition-colors"
            >
              Download Corrupt Backup
            </button>
            <button
              type="button"
              onClick={onDismissCorruptBackup}
              className="px-3 py-1.5 rounded-lg border border-amber-400/40 text-amber-100 text-xs font-medium hover:bg-amber-500/20 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {showUnsavedBanner && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-[#18181b] px-4 py-2.5 text-sm text-[#f4f4f5]"
        >
          <div className="flex items-center gap-2.5">
            <MaterialIcon name="edit_note" className="text-lg text-amber-400 shrink-0" />
            <p className="text-xs sm:text-sm text-[#e4e4e7]">
              {autoSaveEnabled
                ? 'You have unsaved changes pending auto-save.'
                : 'You have unsaved changes. Auto-save is disabled — click Save or press Ctrl+S before closing.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRetrySave}
              disabled={saveStatus === 'saving'}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 disabled:opacity-60 transition-colors"
            >
              {saveStatus === 'saving' ? 'Saving…' : 'Save Now'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default React.memo(PersistenceBanner);
