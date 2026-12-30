import React, { useState } from 'react';
import { RecoverySnapshot } from '../types';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';

interface StorageRecoveryModalProps {
  isOpen: boolean;
  error: string | null;
  quarantinedSnapshot: RecoverySnapshot | null;
  snapshots: RecoverySnapshot[];
  isBusy: boolean;
  onRestore: (snapshotId: string) => Promise<void>;
  onExport: (snapshotId: string) => Promise<void>;
  onStartFresh: () => Promise<void>;
  onClose?: () => void;
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatTimestamp = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) {
    return 'Unknown time';
  }
  return date.toLocaleString();
};

const StorageRecoveryModal: React.FC<StorageRecoveryModalProps> = ({
  isOpen,
  error,
  quarantinedSnapshot,
  snapshots,
  isBusy,
  onRestore,
  onExport,
  onStartFresh,
  onClose,
}) => {
  const [confirmStartFresh, setConfirmStartFresh] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useLockBodyScroll(isOpen);

  if (!isOpen) return null;

  const validBackups = snapshots.filter(s => s.valid);
  const quarantinedSnapshots = snapshots.filter(s => !s.valid || s.kind === 'quarantine');

  const handleRestore = async (id: string) => {
    setActionError(null);
    try {
      await onRestore(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async (id: string) => {
    setActionError(null);
    try {
      await onExport(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStartFresh = async () => {
    setActionError(null);
    try {
      await onStartFresh();
      setConfirmStartFresh(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 liquid-glass-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-recovery-title"
    >
      <div className="liquid-glass-modal-content rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-[#27272a] shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-[#27272a] flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 text-amber-400">
              <span className="material-symbols-outlined">shield_question</span>
            </div>
            <div>
              <h2 id="storage-recovery-title" className="text-lg font-bold text-[#f4f4f5]">
                Data Recovery Required
              </h2>
              <p className="text-sm text-[#a1a1aa] mt-0.5">
                Your stored application file could not be loaded cleanly. Auto-saving is paused so no data is overwritten.
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
              aria-label="Close recovery modal"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Diagnostic summary */}
          <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3.5 text-sm">
            <div className="font-medium text-red-300 flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">error</span>
              <span>{error || 'Stored data failed validation.'}</span>
            </div>
            {quarantinedSnapshot && (
              <p className="text-xs text-[#d4d4d8] mt-1.5">
                A raw copy was safely quarantined as{' '}
                <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300 font-mono text-[11px]">
                  {quarantinedSnapshot.id}
                </code>
                . Existing automatic backups were not modified.
              </p>
            )}
          </div>

          {actionError && (
            <div className="rounded-xl bg-red-500/15 border border-red-500/30 p-3 text-xs text-red-200">
              {actionError}
            </div>
          )}

          {/* Valid Restorable Backups */}
          <section aria-label="Restorable backups">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa]">
                Restorable Backups ({validBackups.length})
              </h3>
            </div>
            {validBackups.length === 0 ? (
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/60 p-4 text-sm text-[#a1a1aa]">
                No valid backups were found. You can export the quarantined file below to inspect or repair it, or start fresh.
              </div>
            ) : (
              <div className="space-y-2">
                {validBackups.map(snapshot => (
                  <div
                    key={snapshot.id}
                    className="rounded-xl border border-[#27272a] bg-[#18181b]/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-[#f4f4f5]">
                          {snapshot.label}
                        </span>
                        {snapshot.kind === 'auto-backup' && (
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Recommended
                          </span>
                        )}
                        {typeof snapshot.schemaVersion === 'number' && (
                          <span className="px-1.5 py-0.5 text-[11px] rounded bg-[#27272a] text-[#d4d4d8]">
                            v{snapshot.schemaVersion}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#a1a1aa] mt-1 flex items-center gap-2 flex-wrap">
                        <span>{formatTimestamp(snapshot.timestamp)}</span>
                        <span>•</span>
                        <span>
                          {snapshot.applicationCount ?? 0}{' '}
                          {snapshot.applicationCount === 1 ? 'application' : 'applications'}
                        </span>
                        <span>•</span>
                        <span>{formatBytes(snapshot.size)}</span>
                      </div>
                      <div className="text-[11px] text-[#71717a] font-mono truncate mt-0.5">
                        {snapshot.id}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleExport(snapshot.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#3f3f46] text-[#e4e4e7] hover:bg-[#27272a] disabled:opacity-50 transition-colors"
                      >
                        Export
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRestore(snapshot.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white disabled:opacity-50 transition-colors"
                      >
                        Restore
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Quarantined Snapshots */}
          {quarantinedSnapshots.length > 0 && (
            <section aria-label="Quarantined snapshots">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa] mb-2">
                Quarantined Snapshots ({quarantinedSnapshots.length})
              </h3>
              <div className="space-y-2">
                {quarantinedSnapshots.map(snapshot => (
                  <div
                    key={snapshot.id}
                    className="rounded-xl border border-[#27272a] bg-[#18181b]/50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-[#e4e4e7] truncate">
                        {snapshot.id}
                      </div>
                      <div className="text-xs text-[#a1a1aa] mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{formatTimestamp(snapshot.timestamp)}</span>
                        <span>•</span>
                        <span>{formatBytes(snapshot.size)}</span>
                      </div>
                      {snapshot.error && (
                        <div className="text-[11px] text-amber-300/90 mt-1">
                          {snapshot.error}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleExport(snapshot.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#3f3f46] text-[#e4e4e7] hover:bg-[#27272a] disabled:opacity-50 transition-colors shrink-0"
                    >
                      Export Raw
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#27272a] bg-[#09090b]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {confirmStartFresh ? (
            <div className="flex items-center justify-between gap-3 w-full flex-wrap">
              <span className="text-xs text-amber-300">
                Initialize an empty workspace? Quarantined snapshots will remain saved.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmStartFresh(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#3f3f46] text-[#e4e4e7] hover:bg-[#27272a]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleStartFresh}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                >
                  Confirm Start Fresh
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#a1a1aa]">
                Choose a backup to restore, or initialize a clean workspace.
              </p>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmStartFresh(true)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#3f3f46] text-[#f4f4f5] hover:bg-[#27272a] disabled:opacity-50 transition-colors shrink-0"
              >
                Start Fresh
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default StorageRecoveryModal;
