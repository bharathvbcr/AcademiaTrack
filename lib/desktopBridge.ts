import type {
  AlertCenterPayload,
  DesktopAPI,
  NotificationPermissionState,
} from "../types/interfaces";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const DESKTOP_BRIDGE_READY_EVENT = "academiatrack:desktop-bridge-ready";
export const DESKTOP_NOTIFICATION_FALLBACK_EVENT =
  "academiatrack:notification-fallback";
export const ALERTS_UPDATED_EVENT = "alerts:updated";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export const isTauriRuntime = () =>
  typeof window !== "undefined" && window.__TAURI_INTERNALS__ !== undefined;

// macOS draws native traffic-light controls inset over a transparent title bar,
// so the renderer hides its custom window buttons and indents content there.
export const isMacOS = () =>
  typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

export const isDesktopRuntime = () => {
  if (typeof window === "undefined") return false;

  return Boolean(window.desktop?.windowControls || isTauriRuntime());
};

const announceDesktopBridgeReady = () => {
  window.dispatchEvent(new Event(DESKTOP_BRIDGE_READY_EVENT));
};

const installTauriBridge = () => {
  const appWindow = getCurrentWindow();
  const maximizeListeners = new Set<(isMaximized: boolean) => void>();

  const notifyMaximizeListeners = async () => {
    const isMaximized = await appWindow.isMaximized();
    for (const listener of maximizeListeners) {
      listener(isMaximized);
    }
  };

  window.addEventListener("resize", () => {
    void notifyMaximizeListeners();
  });

  const desktopApi: DesktopAPI = {
    selectFile: () => invoke<string | null>("select_file"),
    openFile: (filePath: string) => invoke("open_file", { filePath }),
    loadDocument: () => invoke("load_document"),
    saveDocument: (request) => invoke("save_document", { request }),
    startFreshDocument: (expectedFingerprint: string) =>
      invoke("start_fresh_document", { expectedFingerprint }),
    listRecoverySnapshots: () => invoke("list_recovery_snapshots"),
    readRecoverySnapshot: (filename: string) =>
      invoke("read_recovery_snapshot", { filename }),
    loadData: () => invoke("load_data"),
    saveData: async (data: unknown) => {
      await invoke("save_data", { data });
    },
    showNotification: async (title: string, body: string) => {
      try {
        return await invoke<boolean>("show_notification", { title, body });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        window.dispatchEvent(
          new CustomEvent(DESKTOP_NOTIFICATION_FALLBACK_EVENT, {
            detail: { title, body, error: message },
          })
        );
        return false;
      }
    },
    checkNotificationPermission: () =>
      invoke<NotificationPermissionState>("check_notification_permission"),
    requestNotificationPermission: () =>
      invoke<NotificationPermissionState>("request_notification_permission"),
    getAlerts: () => invoke<AlertCenterPayload>("get_alerts"),
    markAlertRead: (alertId: string) =>
      invoke<AlertCenterPayload>("mark_alert_read", { alertId }),
    markAllAlertsRead: () => invoke<AlertCenterPayload>("mark_all_alerts_read"),
    dismissAlert: (alertId: string) =>
      invoke<AlertCenterPayload>("dismiss_alert", { alertId }),
    dismissAllAlerts: () => invoke<AlertCenterPayload>("dismiss_all_alerts"),
    setDeadlineNotificationsEnabled: (enabled: boolean) =>
      invoke<AlertCenterPayload>("set_deadline_notifications_enabled", { enabled }),
    checkAlertsNow: () => invoke<AlertCenterPayload>("check_alerts_now"),
    onAlertsUpdated: (callback: (payload: AlertCenterPayload) => void) => {
      let unlisten: (() => void) | null = null;
      let cancelled = false;
      void listen<AlertCenterPayload>(ALERTS_UPDATED_EVENT, (event) => {
        if (!cancelled) {
          callback(event.payload);
        }
      })
        .then((fn) => {
          if (cancelled) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {
          // Ignore listener teardown errors if window is closing.
        });
      return () => {
        cancelled = true;
        unlisten?.();
      };
    },
    getVersionInfo: () => invoke("get_version_info"),
    checkForUpdates: () => invoke("check_for_updates"),
    downloadUpdate: () => invoke("download_update"),
    installUpdate: () => invoke("install_update"),
    onUpdateStatus: () => () => {},
    copyDocument: (sourcePath: string, appId: string, docType: string) =>
      invoke("copy_document", { sourcePath, appId, docType }),
    deleteDocument: (filePath: string) => invoke("delete_document", { filePath }),
    createBackup: () => invoke("create_backup"),
    listBackups: () => invoke("list_backups"),
    restoreBackup: (filename: string) => invoke("restore_backup", { filename }),
    deleteBackup: (filename: string) => invoke("delete_backup", { filename }),
    autoBackup: () => invoke("auto_backup"),
    startSemanticSidecar: (port?: number) =>
      invoke("start_semantic_sidecar", { port }),
    stopSemanticSidecar: () => invoke("stop_semantic_sidecar"),
    getSemanticSidecarStatus: (port?: number) =>
      invoke("get_semantic_sidecar_status", { port }),
    windowControls: {
      minimize: () => appWindow.minimize(),
      maximize: async () => {
        await appWindow.toggleMaximize();
        await notifyMaximizeListeners();
      },
      close: () => appWindow.close(),
      isMaximized: () => appWindow.isMaximized(),
      onMaximizeChange: (callback: (isMaximized: boolean) => void) => {
        maximizeListeners.add(callback);
        void appWindow.isMaximized().then(callback);
        return () => {
          maximizeListeners.delete(callback);
        };
      },
    },
  };

  window.desktop = desktopApi;
  announceDesktopBridgeReady();
};

// Installs the Tauri-backed desktop API on `window.desktop`. No-ops in a plain
// browser renderer and when a bridge has already been installed.
export function installDesktopBridge() {
  if (typeof window !== "undefined" && window.desktop) {
    announceDesktopBridgeReady();
    return;
  }

  if (isTauriRuntime()) {
    installTauriBridge();
  }
}
