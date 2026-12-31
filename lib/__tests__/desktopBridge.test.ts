import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
const listen = vi.hoisted(() => vi.fn());
const appWindow = vi.hoisted(() => ({
  minimize: vi.fn(),
  toggleMaximize: vi.fn(),
  close: vi.fn(),
  isMaximized: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen,
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => appWindow,
}));

describe('installDesktopBridge', () => {
  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
    listen.mockReset();
    listen.mockResolvedValue(vi.fn());
    appWindow.minimize.mockReset();
    appWindow.toggleMaximize.mockReset();
    appWindow.close.mockReset();
    appWindow.isMaximized.mockReset();
    appWindow.isMaximized.mockResolvedValue(false);

    delete window.desktop;
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it('does not install a bridge in the browser-only renderer', async () => {
    const { installDesktopBridge } = await import('../desktopBridge');

    installDesktopBridge();

    expect(window.desktop).toBeUndefined();
  });

  it('installs a Tauri-backed desktop API using the existing window.desktop contract', async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const { DESKTOP_BRIDGE_READY_EVENT, installDesktopBridge } = await import('../desktopBridge');
    const bridgeReady = vi.fn();
    window.addEventListener(DESKTOP_BRIDGE_READY_EVENT, bridgeReady);

    installDesktopBridge();

    expect(window.desktop).toBeDefined();
    expect(bridgeReady).toHaveBeenCalledTimes(1);
    window.removeEventListener(DESKTOP_BRIDGE_READY_EVENT, bridgeReady);

    await window.desktop?.loadDocument?.();
    await window.desktop?.saveDocument?.({
      applications: [],
      envelope: { version: 4 },
      expectedFingerprint: 'abc123',
      loadedVersion: 4,
    });
    await window.desktop?.startFreshDocument?.('abc123');
    await window.desktop?.listRecoverySnapshots?.();
    await window.desktop?.readRecoverySnapshot?.('auto-backup.json');
    await window.desktop?.saveData({ applications: [] });
    await window.desktop?.copyDocument('C:/source/cv.pdf', 'app/1', 'cv');
    await window.desktop?.deleteDocument('C:/stored/cv.pdf');
    await window.desktop?.restoreBackup('backup.json');

    expect(invoke).toHaveBeenCalledWith('load_document');
    expect(invoke).toHaveBeenCalledWith('save_document', {
      request: {
        applications: [],
        envelope: { version: 4 },
        expectedFingerprint: 'abc123',
        loadedVersion: 4,
      },
    });
    expect(invoke).toHaveBeenCalledWith('start_fresh_document', { expectedFingerprint: 'abc123' });
    expect(invoke).toHaveBeenCalledWith('list_recovery_snapshots');
    expect(invoke).toHaveBeenCalledWith('read_recovery_snapshot', { filename: 'auto-backup.json' });
    expect(invoke).toHaveBeenCalledWith('save_data', { data: { applications: [] } });
    expect(invoke).toHaveBeenCalledWith('copy_document', {
      sourcePath: 'C:/source/cv.pdf',
      appId: 'app/1',
      docType: 'cv',
    });
    expect(invoke).toHaveBeenCalledWith('delete_document', { filePath: 'C:/stored/cv.pdf' });
    expect(invoke).toHaveBeenCalledWith('restore_backup', { filename: 'backup.json' });
  });

  it('routes Tauri window controls through the current app window', async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const { installDesktopBridge } = await import('../desktopBridge');

    installDesktopBridge();

    await window.desktop?.windowControls.minimize();
    await window.desktop?.windowControls.maximize();
    await window.desktop?.windowControls.close();

    expect(appWindow.minimize).toHaveBeenCalled();
    expect(appWindow.toggleMaximize).toHaveBeenCalled();
    expect(appWindow.close).toHaveBeenCalled();
    expect(appWindow.isMaximized).toHaveBeenCalled();
  });

  it('reports desktop runtime when the Tauri runtime or bridge is present', async () => {
    const { installDesktopBridge, isDesktopRuntime } = await import('../desktopBridge');

    expect(isDesktopRuntime()).toBe(false);

    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(isDesktopRuntime()).toBe(true);

    installDesktopBridge();
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;

    expect(isDesktopRuntime()).toBe(true);
  });

  it('routes alert center commands and emits fallback event when showNotification fails', async () => {
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const {
      DESKTOP_NOTIFICATION_FALLBACK_EVENT,
      installDesktopBridge,
    } = await import('../desktopBridge');

    installDesktopBridge();

    await window.desktop?.checkNotificationPermission?.();
    await window.desktop?.requestNotificationPermission?.();
    await window.desktop?.getAlerts?.();
    await window.desktop?.markAlertRead?.('alert-1');
    await window.desktop?.dismissAlert?.('alert-1');
    await window.desktop?.setDeadlineNotificationsEnabled?.(false);

    expect(invoke).toHaveBeenCalledWith('check_notification_permission');
    expect(invoke).toHaveBeenCalledWith('request_notification_permission');
    expect(invoke).toHaveBeenCalledWith('get_alerts');
    expect(invoke).toHaveBeenCalledWith('mark_alert_read', { alertId: 'alert-1' });
    expect(invoke).toHaveBeenCalledWith('dismiss_alert', { alertId: 'alert-1' });
    expect(invoke).toHaveBeenCalledWith('set_deadline_notifications_enabled', { enabled: false });

    const fallbackHandler = vi.fn();
    window.addEventListener(DESKTOP_NOTIFICATION_FALLBACK_EVENT, fallbackHandler);
    invoke.mockRejectedValueOnce(new Error('OS notification permission is denied'));

    const delivered = await window.desktop?.showNotification('Deadline', 'Due today');
    expect(delivered).toBe(false);
    expect(fallbackHandler).toHaveBeenCalledTimes(1);
    window.removeEventListener(DESKTOP_NOTIFICATION_FALLBACK_EVENT, fallbackHandler);

    const unlisten = window.desktop?.onAlertsUpdated?.(vi.fn());
    expect(listen).toHaveBeenCalledWith('alerts:updated', expect.any(Function));
    unlisten?.();
  });
});
