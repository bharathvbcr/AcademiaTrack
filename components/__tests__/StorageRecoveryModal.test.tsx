import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StorageRecoveryModal from '../StorageRecoveryModal';
import type { RecoverySnapshot } from '../../types';

const validAutoBackup: RecoverySnapshot = {
  id: 'auto-backup.json',
  kind: 'auto-backup',
  label: 'Automatic Backup',
  timestamp: '2026-01-02T12:00:00.000Z',
  size: 2048,
  valid: true,
  applicationCount: 4,
  schemaVersion: 3,
};

const quarantinedSnapshot: RecoverySnapshot = {
  id: 'quarantine-2026-01-02T12-05-00-000Z.json',
  kind: 'quarantine',
  label: 'Quarantined Snapshot',
  timestamp: '2026-01-02T12:05:00.000Z',
  size: 512,
  valid: false,
  error: 'data.json is not valid JSON',
};

describe('StorageRecoveryModal', () => {
  it('lists valid backups including auto-backup.json and quarantined snapshots with restore, export, and start-fresh actions', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn().mockResolvedValue(undefined);
    const onExport = vi.fn().mockResolvedValue(undefined);
    const onStartFresh = vi.fn().mockResolvedValue(undefined);

    render(
      <StorageRecoveryModal
        isOpen={true}
        error="data.json is not valid JSON"
        quarantinedSnapshot={quarantinedSnapshot}
        snapshots={[validAutoBackup, quarantinedSnapshot]}
        isBusy={false}
        onRestore={onRestore}
        onExport={onExport}
        onStartFresh={onStartFresh}
      />
    );

    expect(screen.getByText('Data Recovery Required')).toBeInTheDocument();
    expect(screen.getByText('Automatic Backup')).toBeInTheDocument();
    expect(screen.getByText('auto-backup.json')).toBeInTheDocument();
    expect(screen.getByText('4 applications')).toBeInTheDocument();
    expect(screen.getAllByText(quarantinedSnapshot.id).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Restore' }));
    expect(onRestore).toHaveBeenCalledWith('auto-backup.json');

    await user.click(screen.getByRole('button', { name: 'Export Raw' }));
    expect(onExport).toHaveBeenCalledWith(quarantinedSnapshot.id);

    await user.click(screen.getByRole('button', { name: 'Start Fresh' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Start Fresh' }));
    expect(onStartFresh).toHaveBeenCalledTimes(1);
  });
});
