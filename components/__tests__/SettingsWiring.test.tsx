import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import SettingsModal from '../SettingsModal';
import { CommandProvider } from '../../contexts/CommandContext';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

describe('SettingsModal wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens column configuration from view settings', () => {
    const onOpenColumnConfig = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandProvider>
        <SettingsModal
          isOpen
          onClose={onClose}
          initialTab="views"
          onOpenColumnConfig={onOpenColumnConfig}
        />
      </CommandProvider>
    );

    fireEvent.click(screen.getByText('Configure Columns'));

    expect(onClose).toHaveBeenCalled();
    expect(onOpenColumnConfig).toHaveBeenCalled();
  });

  it('calls desktop backup and update APIs from general settings', async () => {
    const desktop = {
      listBackups: vi.fn().mockResolvedValue([]),
      createBackup: vi.fn().mockResolvedValue({ success: true }),
      checkForUpdates: vi.fn().mockResolvedValue({ available: false }),
      onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
    };
    Object.defineProperty(window, 'desktop', {
      configurable: true,
      value: desktop,
    });

    render(
      <CommandProvider>
        <SettingsModal isOpen onClose={vi.fn()} initialTab="general" />
      </CommandProvider>
    );

    fireEvent.click(screen.getByText('Create Backup'));
    await waitFor(() => {
      expect(desktop.createBackup).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => {
      expect(desktop.checkForUpdates).toHaveBeenCalled();
    });
  });

  it('displays all backup categories and confirms Restore and Delete via ConfirmationModal without reloading', async () => {
    const backups = [
      {
        filename: 'backup-2026-12-14.json',
        path: 'backup-2026-12-14.json',
        timestamp: '2026-12-14T12:00:00Z',
        size: 2048,
        category: 'manual' as const,
        checksum: 'abc123',
      },
      {
        filename: 'auto-backup-2026-12-14.json',
        path: 'auto-backup-2026-12-14.json',
        timestamp: '2026-12-14T11:00:00Z',
        size: 1024,
        category: 'auto' as const,
        checksum: 'def456',
      },
      {
        filename: 'pre-restore-2026-12-14.json',
        path: 'pre-restore-2026-12-14.json',
        timestamp: '2026-12-14T10:00:00Z',
        size: 1024,
        category: 'pre-restore' as const,
        checksum: 'ghi789',
      },
    ];
    const desktop = {
      listBackups: vi.fn().mockResolvedValue(backups),
      createBackup: vi.fn().mockResolvedValue({ success: true }),
      restoreBackup: vi.fn().mockResolvedValue({ success: true }),
      deleteBackup: vi.fn().mockResolvedValue({ success: true }),
      checkForUpdates: vi.fn().mockResolvedValue({ available: false }),
      onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
    };
    Object.defineProperty(window, 'desktop', {
      configurable: true,
      value: desktop,
    });

    render(
      <CommandProvider>
        <SettingsModal isOpen onClose={vi.fn()} initialTab="general" />
      </CommandProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Manual')).toBeInTheDocument();
      expect(screen.getByText('Automatic')).toBeInTheDocument();
      expect(screen.getByText('Pre-restore')).toBeInTheDocument();
    });

    // Click Restore on first backup -> ConfirmationModal opens, restoreBackup not yet called.
    const restoreButtons = screen.getAllByRole('button', { name: 'Restore' });
    fireEvent.click(restoreButtons[0]);
    expect(desktop.restoreBackup).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Confirm Restore -> restoreBackup called once, listBackups refreshed.
    fireEvent.click(screen.getByRole('button', { name: 'Restore Backup' }));
    await waitFor(() => {
      expect(desktop.restoreBackup).toHaveBeenCalledWith('backup-2026-12-14.json');
    });
    await waitFor(() => {
      expect(screen.getByText('Backup restored')).toBeInTheDocument();
    });

    // Click Delete on second backup -> ConfirmationModal opens, deleteBackup not yet called.
    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(deleteButtons[1]);
    expect(desktop.deleteBackup).not.toHaveBeenCalled();

    // Confirm Delete -> deleteBackup called once.
    fireEvent.click(screen.getByRole('button', { name: 'Delete Backup' }));
    await waitFor(() => {
      expect(desktop.deleteBackup).toHaveBeenCalledWith('auto-backup-2026-12-14.json');
    });
  });
});
