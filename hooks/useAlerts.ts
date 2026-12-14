import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCenterPayload,
  AlertRecord,
  Application,
  ApplicationStatus,
  NotificationPermissionState,
} from '../types';
import { isPreSubmissionStatus, isTerminalStatus } from '../constants';
import {
  DESKTOP_BRIDGE_READY_EVENT,
  DESKTOP_NOTIFICATION_FALLBACK_EVENT,
} from '../lib/desktopBridge';
import { getStorageItem } from '../utils/browserStorage';
import { getDaysUntil } from '../utils/dateUtils';

const DEADLINE_THRESHOLDS = new Set([7, 3, 1, 0]);
const INTERVIEW_THRESHOLDS = new Set([1, 0]);

function formatDaysPhrase(days: number): string {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === 7) return 'in 1 week';
  if (days > 0) return `in ${days} days`;
  const overdue = Math.abs(days);
  return `${overdue} ${overdue === 1 ? 'day' : 'days'} overdue`;
}

/**
 * Read-only browser fallback evaluation mirroring `src-tauri/src/scheduler.rs`
 * when running in plain browser dev mode where `window.desktop` is unavailable.
 */
export function evaluateBrowserFallbackAlerts(apps: Application[]): AlertRecord[] {
  const nowIso = new Date().toISOString();
  const records: AlertRecord[] = [];

  for (const app of apps) {
    if (!app.id) continue;
    const label = app.programName
      ? `${app.universityName} (${app.programName})`
      : app.universityName;

    if (isPreSubmissionStatus(app.status) && app.deadline) {
      const diff = getDaysUntil(app.deadline);
      if (diff !== null && DEADLINE_THRESHOLDS.has(diff)) {
        const key = `deadline:${app.id}:${app.deadline.slice(0, 10)}:${diff}`;
        records.push({
          id: key,
          dedupeKey: key,
          applicationId: app.id,
          universityName: app.universityName,
          programName: app.programName,
          kind: 'deadline',
          title: diff === 0 ? 'Application Deadline Today' : 'Upcoming Application Deadline',
          body: `Application for ${label} is due ${formatDaysPhrase(diff)}!`,
          dueDate: app.deadline.slice(0, 10),
          daysUntil: diff,
          createdAt: nowIso,
          deliveredOs: false,
          read: false,
          dismissed: false,
        });
      }
    }

    if (app.status === ApplicationStatus.Accepted && app.decisionDeadline) {
      const diff = getDaysUntil(app.decisionDeadline);
      if (diff !== null && DEADLINE_THRESHOLDS.has(diff)) {
        const key = `decision:${app.id}:${app.decisionDeadline.slice(0, 10)}:${diff}`;
        records.push({
          id: key,
          dedupeKey: key,
          applicationId: app.id,
          universityName: app.universityName,
          programName: app.programName,
          kind: 'decision_deadline',
          title: diff === 0 ? 'Offer Decision Due Today' : 'Upcoming Offer Decision Deadline',
          body: `Offer decision for ${label} is due ${formatDaysPhrase(diff)}!`,
          dueDate: app.decisionDeadline.slice(0, 10),
          daysUntil: diff,
          createdAt: nowIso,
          deliveredOs: false,
          read: false,
          dismissed: false,
        });
      }
    }

    if (isTerminalStatus(app.status)) {
      continue;
    }

    for (const reminder of app.reminders || []) {
      if (reminder.completed || !reminder.date) continue;
      const diff = getDaysUntil(reminder.date);
      if (diff === null || diff > 0) continue;
      const dueDate = reminder.date.slice(0, 10);
      const key = `reminder:${app.id}:${reminder.id}:${dueDate}`;
      records.push({
        id: key,
        dedupeKey: key,
        applicationId: app.id,
        universityName: app.universityName,
        programName: app.programName,
        kind: 'reminder',
        title: diff === 0 ? 'Reminder Due Today' : 'Overdue Reminder',
        body:
          diff === 0
            ? `${app.universityName}: ${reminder.text}`
            : `${app.universityName}: ${reminder.text} (${formatDaysPhrase(diff)})`,
        dueDate,
        daysUntil: diff,
        createdAt: nowIso,
        deliveredOs: false,
        read: false,
        dismissed: false,
      });
    }

    for (const contact of app.facultyContacts || []) {
      if (!contact.interviewDate) continue;
      const diff = getDaysUntil(contact.interviewDate);
      if (diff === null || !INTERVIEW_THRESHOLDS.has(diff)) continue;
      const dueDate = contact.interviewDate.slice(0, 10);
      const key = `interview:${app.id}:${contact.id}:${dueDate}:${diff}`;
      records.push({
        id: key,
        dedupeKey: key,
        applicationId: app.id,
        universityName: app.universityName,
        programName: app.programName,
        kind: 'interview',
        title: diff === 0 ? 'Interview Today' : 'Interview Tomorrow',
        body: `Interview with ${contact.name} (${app.universityName}) is ${formatDaysPhrase(diff)}.`,
        dueDate,
        daysUntil: diff,
        createdAt: nowIso,
        deliveredOs: false,
        read: false,
        dismissed: false,
      });
    }
  }

  return records.sort((a, b) => a.daysUntil - b.daysUntil);
}

export interface UseAlertsReturn {
  alerts: AlertRecord[];
  unreadCount: number;
  permissionState: NotificationPermissionState;
  notificationsEnabled: boolean;
  isDesktopMode: boolean;
  markRead: (alertId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismiss: (alertId: string) => Promise<void>;
  dismissAll: () => Promise<void>;
  requestPermission: () => Promise<NotificationPermissionState>;
  refresh: () => Promise<void>;
}

export const useAlerts = (applications: Application[]): UseAlertsReturn => {
  const [desktopAvailable, setDesktopAvailable] = useState(
    () => typeof window !== 'undefined' && Boolean(window.desktop?.getAlerts)
  );
  const [desktopPayload, setDesktopPayload] = useState<AlertCenterPayload | null>(null);
  const [browserReadIds, setBrowserReadIds] = useState<Set<string>>(() => new Set());
  const [browserDismissedIds, setBrowserDismissedIds] = useState<Set<string>>(() => new Set());
  const [browserEnabled, setBrowserEnabled] = useState<boolean>(
    () => getStorageItem('deadline-notifications-enabled') !== 'false'
  );
  const syncedPrefRef = useRef(false);

  const applyPayload = useCallback((payload: AlertCenterPayload | null | undefined) => {
    if (payload) {
      setDesktopPayload(payload);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!window.desktop?.getAlerts) return;
    try {
      const payload = await window.desktop.getAlerts();
      applyPayload(payload);
    } catch (error) {
      console.error('Failed to load desktop alerts:', error);
    }
  }, [applyPayload]);

  useEffect(() => {
    const handleBridgeReady = () => {
      setDesktopAvailable(Boolean(window.desktop?.getAlerts));
    };
    window.addEventListener(DESKTOP_BRIDGE_READY_EVENT, handleBridgeReady);
    return () => {
      window.removeEventListener(DESKTOP_BRIDGE_READY_EVENT, handleBridgeReady);
    };
  }, []);

  useEffect(() => {
    const handlePrefChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === 'boolean') {
        setBrowserEnabled(detail.enabled);
      }
    };
    window.addEventListener('academiatrack:deadline-notifications-changed', handlePrefChanged);
    return () => {
      window.removeEventListener('academiatrack:deadline-notifications-changed', handlePrefChanged);
    };
  }, []);

  useEffect(() => {
    if (!desktopAvailable || !window.desktop?.getAlerts) return;

    let active = true;

    const initDesktopAlerts = async () => {
      try {
        // If user explicitly disabled notifications in localStorage prior to upgrade,
        // sync that preference once to the Rust backend.
        if (!syncedPrefRef.current) {
          syncedPrefRef.current = true;
          const storedPref = getStorageItem('deadline-notifications-enabled');
          if (storedPref === 'false' && window.desktop?.setDeadlineNotificationsEnabled) {
            const synced = await window.desktop.setDeadlineNotificationsEnabled(false);
            if (active) applyPayload(synced);
            return;
          }
        }
        const payload = await window.desktop?.getAlerts?.();
        if (active) applyPayload(payload);
      } catch (error) {
        console.error('Failed to initialize desktop alerts:', error);
      }
    };

    void initDesktopAlerts();

    const unsubscribe = window.desktop.onAlertsUpdated?.((payload) => {
      if (active) {
        applyPayload(payload);
      }
    });

    const handleFallback = () => {
      void refresh();
    };
    window.addEventListener(DESKTOP_NOTIFICATION_FALLBACK_EVENT, handleFallback);

    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener(DESKTOP_NOTIFICATION_FALLBACK_EVENT, handleFallback);
    };
  }, [desktopAvailable, applyPayload, refresh]);

  const browserAlerts = useMemo<AlertRecord[]>(() => {
    if (desktopAvailable || !browserEnabled) return [];
    return evaluateBrowserFallbackAlerts(applications)
      .filter((alert) => !browserDismissedIds.has(alert.id))
      .map((alert) => ({
        ...alert,
        read: browserReadIds.has(alert.id),
      }));
  }, [applications, browserDismissedIds, browserEnabled, browserReadIds, desktopAvailable]);

  const alerts = desktopAvailable ? desktopPayload?.alerts ?? [] : browserAlerts;
  const unreadCount = desktopAvailable
    ? desktopPayload?.unreadCount ?? 0
    : browserAlerts.filter((a) => !a.read).length;
  const permissionState: NotificationPermissionState = desktopAvailable
    ? desktopPayload?.permissionState ?? 'granted'
    : 'granted';
  const notificationsEnabled = desktopAvailable
    ? desktopPayload?.notificationsEnabled ?? true
    : browserEnabled;

  const markRead = useCallback(
    async (alertId: string) => {
      if (window.desktop?.markAlertRead) {
        const payload = await window.desktop.markAlertRead(alertId);
        applyPayload(payload);
        return;
      }
      setBrowserReadIds((prev) => new Set(prev).add(alertId));
    },
    [applyPayload]
  );

  const markAllRead = useCallback(async () => {
    if (window.desktop?.markAllAlertsRead) {
      const payload = await window.desktop.markAllAlertsRead();
      applyPayload(payload);
      return;
    }
    setBrowserReadIds((prev) => {
      const next = new Set(prev);
      for (const alert of browserAlerts) {
        next.add(alert.id);
      }
      return next;
    });
  }, [applyPayload, browserAlerts]);

  const dismiss = useCallback(
    async (alertId: string) => {
      if (window.desktop?.dismissAlert) {
        const payload = await window.desktop.dismissAlert(alertId);
        applyPayload(payload);
        return;
      }
      setBrowserDismissedIds((prev) => new Set(prev).add(alertId));
    },
    [applyPayload]
  );

  const dismissAll = useCallback(async () => {
    if (window.desktop?.dismissAllAlerts) {
      const payload = await window.desktop.dismissAllAlerts();
      applyPayload(payload);
      return;
    }
    setBrowserDismissedIds((prev) => {
      const next = new Set(prev);
      for (const alert of browserAlerts) {
        next.add(alert.id);
      }
      return next;
    });
  }, [applyPayload, browserAlerts]);

  const requestPermission = useCallback(async (): Promise<NotificationPermissionState> => {
    if (!window.desktop?.requestNotificationPermission) {
      return 'granted';
    }
    const nextState = await window.desktop.requestNotificationPermission();
    setDesktopPayload((prev) =>
      prev ? { ...prev, permissionState: nextState } : prev
    );
    return nextState;
  }, []);

  return {
    alerts,
    unreadCount,
    permissionState,
    notificationsEnabled,
    isDesktopMode: desktopAvailable,
    markRead,
    markAllRead,
    dismiss,
    dismissAll,
    requestPermission,
    refresh,
  };
};
