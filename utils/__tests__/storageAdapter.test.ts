import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_AUTO_BACKUP_KEY,
  BROWSER_STORAGE_KEY,
  createBrowserStorageAdapter,
  createDesktopStorageAdapter,
} from '../storageAdapter';
import { MAX_BROWSER_QUARANTINE_SNAPSHOTS } from '../browserStorage';
import { CURRENT_DATA_VERSION } from '../dataMigration';
import type { Application, DesktopAPI } from '../../types/interfaces';
import {
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types/enums';

const sampleApp = (overrides: Record<string, unknown> = {}): Application =>
  ({
    id: 'app-1',
    universityName: 'Stanford',
    programName: 'CS PhD',
    programType: ProgramType.PhD,
    status: ApplicationStatus.NotStarted,
    department: 'CS',
    location: 'Stanford, CA',
    isR1: true,
    universityRanking: '',
    departmentRanking: '',
    deadline: null,
    preferredDeadline: null,
    admissionTerm: null,
    admissionYear: null,
    applicationFee: 0,
    feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
    portalLink: '',
    documents: {
      cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    },
    facultyContacts: [],
    notes: '',
    reminders: [],
    englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
    gre: { status: TestStatus.NotApplicable },
    ...overrides,
  }) as Application;

describe('BrowserStorageAdapter', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('quarantines corrupt JSON without touching auto-backup and exposes recovery snapshots', async () => {
    const adapter = createBrowserStorageAdapter();

    // First save a valid document so auto-backup exists
    const initial = await adapter.loadDocument();
    expect(initial.status).toBe('empty');
    await adapter.saveDocument({
      applications: [sampleApp()],
      envelope: initial.envelope,
      expectedFingerprint: initial.fingerprint,
      loadedVersion: initial.loadedVersion,
    });

    const autoBackupBefore = window.localStorage.getItem(BROWSER_AUTO_BACKUP_KEY);
    expect(autoBackupBefore).not.toBeNull();

    // Corrupt primary storage key
    window.localStorage.setItem(BROWSER_STORAGE_KEY, '{corrupt json');

    const loaded = await adapter.loadDocument();
    expect(loaded.status).toBe('quarantined');
    expect(loaded.document).toBeNull();
    expect(loaded.quarantinedSnapshot).toBeDefined();
    expect(loaded.quarantinedSnapshot?.valid).toBe(false);
    expect(window.localStorage.getItem(BROWSER_AUTO_BACKUP_KEY)).toBe(autoBackupBefore);

    const snapshots = loaded.recoverySnapshots ?? [];
    expect(snapshots.some(s => s.id === BROWSER_AUTO_BACKUP_KEY && s.valid && s.applicationCount === 1)).toBe(true);
    expect(snapshots.some(s => s.id === loaded.quarantinedSnapshot?.id && !s.valid)).toBe(true);

    // Export quarantined raw payload
    const raw = await adapter.readRecoverySnapshot(loaded.quarantinedSnapshot!.id);
    expect(raw).toBe('{corrupt json');

    // Restore from auto-backup
    const restored = await adapter.restoreRecoverySnapshot(BROWSER_AUTO_BACKUP_KEY);
    expect(restored.status).toBe('ok');
    expect(restored.document?.applications).toHaveLength(1);
    expect(restored.document?.applications[0].universityName).toBe('Stanford');
  });

  it('caps retained quarantine entries in browser storage', async () => {
    const adapter = createBrowserStorageAdapter();
    window.localStorage.setItem(
      BROWSER_STORAGE_KEY,
      JSON.stringify({ version: 'bad', applications: [], lastUpdated: '2026-01-01T00:00:00Z' })
    );

    for (let i = 0; i < MAX_BROWSER_QUARANTINE_SNAPSHOTS + 3; i++) {
      const loaded = await adapter.loadDocument();
      expect(loaded.status).toBe('quarantined');
    }

    const snapshots = await adapter.listRecoverySnapshots();
    const quarantineSnapshots = snapshots.filter(s => s.kind === 'quarantine');
    expect(quarantineSnapshots.length).toBeLessThanOrEqual(MAX_BROWSER_QUARANTINE_SNAPSHOTS);
  });

  it('preserves newer (v5) version, extra root keys, and unknown per-application fields on save', async () => {
    const adapter = createBrowserStorageAdapter();
    const futureVersion = CURRENT_DATA_VERSION + 1;
    const futureDoc = {
      version: futureVersion,
      workspaceId: 'ws-future-browser',
      futureRootMeta: { experimental: true },
      lastUpdated: '2026-01-01T00:00:00Z',
      applications: [
        sampleApp({ futureAppKey: 'preserve-me' }),
      ],
    };
    window.localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(futureDoc));

    const loaded = await adapter.loadDocument();
    expect(loaded.status).toBe('newer_version');
    expect(loaded.loadedVersion).toBe(futureVersion);
    expect(loaded.envelope?.workspaceId).toBe('ws-future-browser');

    const updatedApps = loaded.document!.applications.map(app => ({
      ...app,
      notes: 'Edited on current client',
    }));

    const saved = await adapter.saveDocument({
      applications: updatedApps,
      envelope: loaded.envelope,
      expectedFingerprint: loaded.fingerprint,
      loadedVersion: loaded.loadedVersion,
    });

    expect(saved.version).toBe(futureVersion);
    expect(saved.envelope.workspaceId).toBe('ws-future-browser');

    const persisted = JSON.parse(window.localStorage.getItem(BROWSER_STORAGE_KEY)!);
    expect(persisted.version).toBe(futureVersion);
    expect(persisted.workspaceId).toBe('ws-future-browser');
    expect(persisted.futureRootMeta).toEqual({ experimental: true });
    expect(persisted.applications[0].notes).toBe('Edited on current client');
    expect(persisted.applications[0].futureAppKey).toBe('preserve-me');
  });

  it('rejects version downgrades and stale fingerprint writes', async () => {
    const adapter = createBrowserStorageAdapter();
    const futureVersion = CURRENT_DATA_VERSION + 1;
    const futureDoc = {
      version: futureVersion,
      lastUpdated: '2026-01-01T00:00:00Z',
      applications: [],
    };
    window.localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(futureDoc));

    const loaded = await adapter.loadDocument();

    await expect(
      adapter.saveDocument({
        applications: [],
        envelope: { version: CURRENT_DATA_VERSION },
        expectedFingerprint: loaded.fingerprint,
        loadedVersion: CURRENT_DATA_VERSION,
      })
    ).rejects.toThrow(/downgrade/i);

    // Simulate external modification in another tab
    window.localStorage.setItem(
      BROWSER_STORAGE_KEY,
      JSON.stringify({ ...futureDoc, lastUpdated: '2026-01-02T00:00:00Z' })
    );

    await expect(
      adapter.saveDocument({
        applications: [],
        envelope: loaded.envelope,
        expectedFingerprint: loaded.fingerprint,
        loadedVersion: futureVersion,
      })
    ).rejects.toThrow(/stale fingerprint|Conflict/i);
  });

  it('supports startFresh after quarantine with fingerprint verification', async () => {
    const adapter = createBrowserStorageAdapter();
    window.localStorage.setItem(BROWSER_STORAGE_KEY, '{broken');

    const loaded = await adapter.loadDocument();
    expect(loaded.status).toBe('quarantined');

    await expect(adapter.startFresh('wrong-fp')).rejects.toThrow(/stale fingerprint|Conflict/i);

    const fresh = await adapter.startFresh(loaded.fingerprint);
    expect(fresh.status).toBe('empty');
    expect(fresh.document?.applications).toEqual([]);
    expect(fresh.loadedVersion).toBe(CURRENT_DATA_VERSION);
  });
});

describe('DesktopStorageAdapter', () => {
  it('delegates structured load, save, recovery snapshot listing, and startFresh to DesktopAPI', async () => {
    const loadDocument = vi.fn().mockResolvedValue({
      status: 'newer_version',
      document: { version: 4, applications: [], lastUpdated: '2026-01-01T00:00:00Z' },
      envelope: { version: 4, workspaceId: 'desk-1' },
      fingerprint: 'fp-1',
      loadedVersion: 4,
      currentVersion: 3,
    });
    const saveDocument = vi.fn().mockResolvedValue({
      fingerprint: 'fp-2',
      version: 4,
      lastUpdated: '2026-01-02T00:00:00Z',
      envelope: { version: 4, workspaceId: 'desk-1' },
    });
    const autoBackup = vi.fn().mockResolvedValue({ success: true });
    const startFreshDocument = vi.fn().mockResolvedValue({
      status: 'empty',
      document: { version: 3, applications: [], lastUpdated: '2026-01-02T00:00:00Z' },
      envelope: { version: 3 },
      fingerprint: 'fp-3',
      loadedVersion: 3,
      currentVersion: 3,
    });

    const adapter = createDesktopStorageAdapter({
      loadDocument,
      saveDocument,
      autoBackup,
      startFreshDocument,
      loadData: vi.fn(),
      saveData: vi.fn(),
    } as unknown as DesktopAPI);

    const loaded = await adapter.loadDocument();
    expect(loaded.status).toBe('newer_version');
    expect(loadDocument).toHaveBeenCalledTimes(1);

    const saved = await adapter.saveDocument({
      applications: [],
      envelope: loaded.envelope,
      expectedFingerprint: 'fp-1',
      loadedVersion: 4,
    });
    expect(saved.fingerprint).toBe('fp-2');
    expect(saveDocument).toHaveBeenCalledTimes(1);
    expect(autoBackup).toHaveBeenCalledTimes(1);

    const fresh = await adapter.startFresh('fp-2');
    expect(fresh.status).toBe('empty');
    expect(startFreshDocument).toHaveBeenCalledWith('fp-2');
  });
});
