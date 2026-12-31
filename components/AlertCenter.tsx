import React, { useRef, useState } from 'react';
import { AlertKind, AlertRecord } from '../types';
import { UseAlertsReturn } from '../hooks/useAlerts';
import { useClickOutside } from '../hooks/useClickOutside';
import { useEscapeKey } from '../hooks/useEscapeKey';
import Tooltip from './Tooltip';
import { MaterialIcon, type IconName } from './ApplicationFormUI';

interface AlertCenterProps {
  alertsState: UseAlertsReturn;
  onOpenSettings?: () => void;
}

const KIND_META: Record<
  AlertKind,
  { icon: IconName; label: string; colorClass: string }
> = {
  deadline: {
    icon: 'event_busy',
    label: 'Deadline',
    colorClass: 'text-red-400 bg-red-500/15',
  },
  decision_deadline: {
    icon: 'how_to_reg',
    label: 'Offer Decision',
    colorClass: 'text-emerald-400 bg-emerald-500/15',
  },
  reminder: {
    icon: 'alarm',
    label: 'Reminder',
    colorClass: 'text-amber-400 bg-amber-500/15',
  },
  interview: {
    icon: 'video_camera_front',
    label: 'Interview',
    colorClass: 'text-purple-400 bg-purple-500/15',
  },
  system: {
    icon: 'notifications',
    label: 'Notification',
    colorClass: 'text-blue-400 bg-blue-500/15',
  },
};

const AlertCenter: React.FC<AlertCenterProps> = ({
  alertsState,
  onOpenSettings,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useClickOutside(containerRef, () => setIsOpen(false));
  useEscapeKey(isOpen, () => setIsOpen(false));

  const {
    alerts,
    unreadCount,
    permissionState,
    notificationsEnabled,
    isDesktopMode,
    markRead,
    markAllRead,
    dismiss,
    dismissAll,
    requestPermission,
  } = alertsState;

  const hasPermissionWarning = isDesktopMode && permissionState !== 'granted';
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  const handleRequestPermission = async () => {
    setRequestingPermission(true);
    try {
      await requestPermission();
    } finally {
      setRequestingPermission(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <Tooltip
        content={unreadCount > 0 ? `Alerts (${unreadCount} unread)` : 'Alert Center'}
        disabled={isOpen}
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label={unreadCount > 0 ? `Alert center, ${unreadCount} unread` : 'Alert center'}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className="relative flex items-center justify-center w-10 h-10 border border-[#27272a] rounded-xl text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
        >
          <MaterialIcon
            name={unreadCount > 0 ? 'notifications_active' : 'notifications'}
            className="text-lg"
          />
          {unreadCount > 0 && (
            <span
              data-testid="alert-center-badge"
              className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#dc2626] text-white text-[10px] font-bold flex items-center justify-center leading-none border border-[#09090b]"
            >
              {badgeText}
            </span>
          )}
          {unreadCount === 0 && hasPermissionWarning && (
            <span
              data-testid="alert-permission-dot"
              className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400"
              aria-hidden="true"
            />
          )}
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Alert center"
          className="absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] liquid-glass-modal-content rounded-xl border border-[#27272a] shadow-2xl z-30 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#27272a]">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#f4f4f5]">Alert Center</h2>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-medium rounded-full bg-[#dc2626]/20 text-red-300">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="text-xs text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors"
                >
                  Mark all read
                </button>
              )}
              {alerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => void dismissAll()}
                  className="text-xs text-red-400 hover:text-red-300 transition-colors"
                >
                  Clear all
                </button>
              )}
            </div>
          </div>

          {/* OS Permission Warning */}
          {hasPermissionWarning && (
            <div
              role="alert"
              className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/20 flex items-start gap-2.5"
            >
              <MaterialIcon name="warning" className="text-amber-400 text-lg shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-amber-200">
                  {permissionState === 'denied'
                    ? 'OS notifications are blocked'
                    : 'OS notification permission needed'}
                </p>
                <p className="text-xs text-amber-200/80 mt-0.5">
                  {permissionState === 'denied'
                    ? 'Enable notifications for AcademiaTrack in your system settings. Missed alerts are kept here.'
                    : 'Allow desktop notifications so deadlines alert you even when the window is minimized.'}
                </p>
                {permissionState === 'prompt' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestPermission()}
                    disabled={requestingPermission}
                    className="mt-2 px-2.5 py-1 text-xs font-medium rounded-lg bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 transition-colors disabled:opacity-50"
                  >
                    {requestingPermission ? 'Requesting...' : 'Enable OS Notifications'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Paused Notifications Notice */}
          {!notificationsEnabled && (
            <div className="px-4 py-2.5 bg-[#18181b] border-b border-[#27272a] flex items-center justify-between gap-2">
              <span className="text-xs text-[#a1a1aa]">
                Deadline notifications are paused.
              </span>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenSettings();
                  }}
                  className="text-xs text-red-400 hover:text-red-300 font-medium"
                >
                  Settings
                </button>
              )}
            </div>
          )}

          {/* Browser Fallback Info */}
          {!isDesktopMode && (
            <div className="px-4 py-2 bg-[#18181b]/80 border-b border-[#27272a] text-[11px] text-[#a1a1aa]">
              Browser preview mode (read-only). Background OS notifications run in the desktop app.
            </div>
          )}

          {/* Alert List */}
          <div className="max-h-96 overflow-y-auto divide-y divide-[#27272a]">
            {alerts.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <MaterialIcon
                  name="notifications_none"
                  className="text-3xl text-text-muted mb-2 block"
                />
                <p className="text-sm font-medium text-[#f4f4f5]">All caught up</p>
                <p className="text-xs text-[#a1a1aa] mt-1">
                  Upcoming deadlines, offer decisions, reminders, and interviews will appear here.
                </p>
              </div>
            ) : (
              alerts.map((alert: AlertRecord) => {
                const meta = KIND_META[alert.kind] ?? KIND_META.system;
                return (
                  <div
                    key={alert.id}
                    className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                      alert.read ? 'bg-transparent' : 'bg-[#18181b]/70'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${meta.colorClass}`}
                    >
                      <MaterialIcon name={meta.icon} className="text-base" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {!alert.read && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#dc2626] shrink-0"
                            aria-label="Unread"
                          />
                        )}
                        <p className="text-xs font-semibold text-[#f4f4f5] truncate">
                          {alert.title}
                        </p>
                      </div>
                      <p className="text-xs text-[#d4d4d8] mt-0.5 break-words">
                        {alert.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-[#a1a1aa]">
                        <span>{meta.label}</span>
                        {alert.dueDate && <span>· {alert.dueDate}</span>}
                        {isDesktopMode && !alert.deliveredOs && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300"
                            title={alert.deliveryError || 'OS delivery failed'}
                          >
                            In-app fallback
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!alert.read && (
                        <button
                          type="button"
                          onClick={() => void markRead(alert.id)}
                          className="p-1 rounded text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                          aria-label={`Mark "${alert.title}" as read`}
                          title="Mark as read"
                        >
                          <MaterialIcon name="done" className="text-sm" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void dismiss(alert.id)}
                        className="p-1 rounded text-[#a1a1aa] hover:text-red-300 hover:bg-red-500/10 transition-colors"
                        aria-label={`Dismiss "${alert.title}"`}
                        title="Dismiss"
                      >
                        <MaterialIcon name="close" className="text-sm" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AlertCenter;
