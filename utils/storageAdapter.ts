import type {
  DesktopAPI,
  LoadDocumentResult,
  RecoverySnapshot,
  SaveDocumentRequest,
  SaveDocumentResult,
} from '../types/interfaces';
import {
  computeFingerprint,
  getStorageItem,
  quarantineBrowserPayload,
  readBrowserQuarantineIndex,
  readBrowserQuarantinePayload,
  setStorageItem,
} from './browserStorage';
import {
  CURRENT_DATA_VERSION,
  createEmptyDataSchema,
  extractDocumentEnvelope,
  parseAndValidateDocument,
  wrapInSchema,
} from './dataMigration';

export const BROWSER_STORAGE_KEY = 'phd-applications';
export const BROWSER_AUTO_BACKUP_KEY = `${BROWSER_STORAGE_KEY}__auto-backup`;
export const BROWSER_LEGACY_CORRUPT_KEY = `${BROWSER_STORAGE_KEY}__corrupt`;

export interface StorageAdapter {
  readonly kind: 'desktop' | 'browser';
  loadDocument(): Promise<LoadDocumentResult>;
  saveDocument(request: SaveDocumentRequest): Promise<SaveDocumentResult>;
  listRecoverySnapshots(): Promise<RecoverySnapshot[]>;
  readRecoverySnapshot(id: string): Promise<string>;
  restoreRecoverySnapshot(id: string): Promise<LoadDocumentResult>;
  startFresh(expectedFingerprint: string): Promise<LoadDocumentResult>;
}

const byteLength = (text: string): number => new TextEncoder().encode(text).byteLength;

const inspectRawSnapshot = (
  id: string,
  kind: RecoverySnapshot['kind'],
  label: string,
  raw: string,
  timestamp: string,
  fallbackError?: string
): RecoverySnapshot => {
  const size = byteLength(raw);
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = parseAndValidateDocument(parsed);
    if (validated.ok) {
      return {
        id,
        kind,
        label,
        timestamp,
        size,
        valid: true,
        applicationCount: validated.document.applications.length,
        schemaVersion: validated.loadedVersion,
      };
    }
    return {
      id,
      kind,
      label,
      timestamp,
      size,
      valid: false,
      error: fallbackError ?? validated.error,
    };
  } catch {
    return {
      id,
      kind,
      label,
      timestamp,
      size,
      valid: false,
      error: fallbackError ?? 'Stored snapshot is not valid JSON',
    };
  }
};

export const createBrowserStorageAdapter = (
  storageKey = BROWSER_STORAGE_KEY
): StorageAdapter => {
  const autoBackupKey = `${storageKey}__auto-backup`;
  const legacyCorruptKey = `${storageKey}__corrupt`;

  const listRecoverySnapshots = async (): Promise<RecoverySnapshot[]> => {
    const snapshots: RecoverySnapshot[] = [];

    const autoBackupRaw = getStorageItem(autoBackupKey);
    if (autoBackupRaw !== null) {
      let timestamp = new Date().toISOString();
      try {
        const parsed = JSON.parse(autoBackupRaw) as { lastUpdated?: unknown };
        if (typeof parsed?.lastUpdated === 'string') {
          timestamp = parsed.lastUpdated;
        }
      } catch {
        // Keep fallback timestamp if unparseable
      }
      snapshots.push(
        inspectRawSnapshot(
          autoBackupKey,
          'auto-backup',
          'Automatic Backup',
          autoBackupRaw,
          timestamp
        )
      );
    }

    const quarantineEntries = readBrowserQuarantineIndex(storageKey);
    for (const entry of quarantineEntries) {
      const payload = readBrowserQuarantinePayload(entry.id);
      if (payload === null) continue;
      snapshots.push(
        inspectRawSnapshot(
          entry.id,
          'quarantine',
          'Quarantined Snapshot',
          payload,
          entry.timestamp,
          entry.error
        )
      );
    }

    const legacyCorrupt = getStorageItem(legacyCorruptKey);
    if (legacyCorrupt !== null) {
      snapshots.push(
        inspectRawSnapshot(
          legacyCorruptKey,
          'quarantine',
          'Legacy Corrupt Copy',
          legacyCorrupt,
          new Date(0).toISOString(),
          'Legacy corrupt payload preserved in browser storage'
        )
      );
    }

    snapshots.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return snapshots;
  };

  const loadDocument = async (): Promise<LoadDocumentResult> => {
    const raw = getStorageItem(storageKey);
    const fingerprint = computeFingerprint(raw);

    if (raw === null) {
      const empty = createEmptyDataSchema();
      return {
        status: 'empty',
        document: empty,
        envelope: extractDocumentEnvelope(empty),
        fingerprint,
        loadedVersion: CURRENT_DATA_VERSION,
        currentVersion: CURRENT_DATA_VERSION,
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const error = 'Stored application data is not valid JSON';
      const quarantined = quarantineBrowserPayload(storageKey, raw, error);
      const snapshots = await listRecoverySnapshots();
      return {
        status: 'quarantined',
        document: null,
        envelope: null,
        fingerprint,
        loadedVersion: 0,
        currentVersion: CURRENT_DATA_VERSION,
        error,
        quarantinedSnapshot: {
          id: quarantined.id,
          kind: 'quarantine',
          label: 'Quarantined Snapshot',
          timestamp: quarantined.timestamp,
          size: quarantined.size,
          valid: false,
          error,
        },
        recoverySnapshots: snapshots,
      };
    }

    const validated = parseAndValidateDocument(parsed);
    if (!validated.ok) {
      const quarantined = quarantineBrowserPayload(storageKey, raw, validated.error);
      const snapshots = await listRecoverySnapshots();
      return {
        status: 'quarantined',
        document: null,
        envelope: null,
        fingerprint,
        loadedVersion: 0,
        currentVersion: CURRENT_DATA_VERSION,
        error: validated.error,
        quarantinedSnapshot: {
          id: quarantined.id,
          kind: 'quarantine',
          label: 'Quarantined Snapshot',
          timestamp: quarantined.timestamp,
          size: quarantined.size,
          valid: false,
          error: validated.error,
        },
        recoverySnapshots: snapshots,
      };
    }

    return {
      status: validated.status,
      document: validated.document,
      envelope: validated.envelope,
      fingerprint,
      loadedVersion: validated.loadedVersion,
      currentVersion: CURRENT_DATA_VERSION,
    };
  };

  const saveDocument = async (request: SaveDocumentRequest): Promise<SaveDocumentResult> => {
    const force = Boolean(request.force);
    const currentRaw = getStorageItem(storageKey);
    const currentFingerprint = computeFingerprint(currentRaw);

    if (currentFingerprint !== request.expectedFingerprint) {
      throw new Error(
        'Conflict: stored data was modified externally since it was loaded (stale fingerprint)'
      );
    }

    let diskEnvelope: Record<string, unknown> = {};
    let diskVersion = 0;

    if (currentRaw !== null && !force) {
      let existingParsed: unknown;
      try {
        existingParsed = JSON.parse(currentRaw);
      } catch {
        throw new Error('Refusing to overwrite corrupt stored data before recovery');
      }
      const existingValidated = parseAndValidateDocument(existingParsed);
      if (!existingValidated.ok) {
        throw new Error(
          `Refusing to overwrite corrupt stored data before recovery: ${existingValidated.error}`
        );
      }
      diskVersion = existingValidated.loadedVersion;
      diskEnvelope = existingValidated.envelope;
    }

    const reqEnvelopeVersion =
      request.envelope &&
      typeof request.envelope.version === 'number' &&
      Number.isInteger(request.envelope.version) &&
      request.envelope.version >= 0
        ? request.envelope.version
        : undefined;
    const reqLoadedVersion =
      typeof request.loadedVersion === 'number' &&
      Number.isInteger(request.loadedVersion) &&
      request.loadedVersion >= 0
        ? request.loadedVersion
        : undefined;

    const requestedVersion =
      reqEnvelopeVersion !== undefined && reqLoadedVersion !== undefined
        ? Math.min(reqEnvelopeVersion, reqLoadedVersion)
        : reqEnvelopeVersion ?? reqLoadedVersion;

    if (!force && diskVersion > CURRENT_DATA_VERSION) {
      const effectiveRequested = requestedVersion ?? CURRENT_DATA_VERSION;
      if (effectiveRequested < diskVersion) {
        throw new Error(
          `Version downgrade rejected: cannot save version ${effectiveRequested} over existing version ${diskVersion}`
        );
      }
    }

    const mergedEnvelope: Record<string, unknown> = {
      ...diskEnvelope,
      ...(request.envelope ? extractDocumentEnvelope(request.envelope) : {}),
    };

    const targetVersion = Math.max(
      CURRENT_DATA_VERSION,
      diskVersion,
      reqEnvelopeVersion ?? CURRENT_DATA_VERSION,
      reqLoadedVersion ?? CURRENT_DATA_VERSION
    );

    const payload = wrapInSchema(request.applications, {
      ...mergedEnvelope,
      version: targetVersion,
    }, targetVersion);

    const serialized = JSON.stringify(payload);
    if (!setStorageItem(storageKey, serialized)) {
      throw new Error(`Failed to write storage key "${storageKey}".`);
    }

    // Best-effort automatic backup of validated data (never fails primary save)
    try {
      setStorageItem(autoBackupKey, serialized);
    } catch {
      // Ignore quota errors for auto-backup copy
    }

    const newFingerprint = computeFingerprint(serialized);
    return {
      fingerprint: newFingerprint,
      version: payload.version,
      lastUpdated: payload.lastUpdated,
      envelope: extractDocumentEnvelope(payload),
    };
  };

  const readRecoverySnapshot = async (id: string): Promise<string> => {
    const raw = getStorageItem(id);
    if (raw === null) {
      throw new Error('Recovery snapshot not found');
    }
    return raw;
  };

  const restoreRecoverySnapshot = async (id: string): Promise<LoadDocumentResult> => {
    const raw = getStorageItem(id);
    if (raw === null) {
      throw new Error('Recovery snapshot not found');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Selected snapshot is not valid JSON');
    }
    const validated = parseAndValidateDocument(parsed);
    if (!validated.ok) {
      throw new Error(`Selected snapshot is not a valid backup: ${validated.error}`);
    }
    if (!setStorageItem(storageKey, raw)) {
      throw new Error(`Failed to write storage key "${storageKey}".`);
    }
    return loadDocument();
  };

  const startFresh = async (expectedFingerprint: string): Promise<LoadDocumentResult> => {
    const saved = await saveDocument({
      applications: [],
      envelope: null,
      expectedFingerprint,
      loadedVersion: CURRENT_DATA_VERSION,
      force: true,
    });
    return {
      status: 'empty',
      document: {
        version: saved.version,
        applications: [],
        lastUpdated: saved.lastUpdated,
      },
      envelope: saved.envelope,
      fingerprint: saved.fingerprint,
      loadedVersion: saved.version,
      currentVersion: CURRENT_DATA_VERSION,
    };
  };

  return {
    kind: 'browser',
    loadDocument,
    saveDocument,
    listRecoverySnapshots,
    readRecoverySnapshot,
    restoreRecoverySnapshot,
    startFresh,
  };
};

export const createDesktopStorageAdapter = (desktop: DesktopAPI): StorageAdapter => {
  const loadDocument = async (): Promise<LoadDocumentResult> => {
    if (desktop.loadDocument) {
      return desktop.loadDocument();
    }

    // Legacy mock fallback for tests that only stub loadData/saveData.
    const rawData = await desktop.loadData();
    if (rawData === null || rawData === undefined) {
      const empty = createEmptyDataSchema();
      return {
        status: 'empty',
        document: empty,
        envelope: extractDocumentEnvelope(empty),
        fingerprint: 'absent',
        loadedVersion: CURRENT_DATA_VERSION,
        currentVersion: CURRENT_DATA_VERSION,
      };
    }

    const validated = parseAndValidateDocument(rawData);
    const fingerprint = computeFingerprint(JSON.stringify(rawData));
    if (!validated.ok) {
      return {
        status: 'quarantined',
        document: null,
        envelope: null,
        fingerprint,
        loadedVersion: 0,
        currentVersion: CURRENT_DATA_VERSION,
        error: validated.error,
        recoverySnapshots: [],
      };
    }

    return {
      status: validated.status,
      document: validated.document,
      envelope: validated.envelope,
      fingerprint,
      loadedVersion: validated.loadedVersion,
      currentVersion: CURRENT_DATA_VERSION,
    };
  };

  const saveDocument = async (request: SaveDocumentRequest): Promise<SaveDocumentResult> => {
    if (desktop.saveDocument) {
      const result = await desktop.saveDocument(request);
      if (desktop.autoBackup) {
        await desktop.autoBackup().catch(error => {
          console.error('Automatic backup failed:', error);
        });
      }
      return result;
    }

    // Legacy mock fallback for tests that only stub saveData.
    const wrapped = wrapInSchema(
      request.applications,
      request.envelope,
      request.loadedVersion
    );
    await desktop.saveData(wrapped);
    if (desktop.autoBackup) {
      await desktop.autoBackup().catch(error => {
        console.error('Automatic backup failed:', error);
      });
    }
    return {
      fingerprint: computeFingerprint(JSON.stringify(wrapped)),
      version: wrapped.version,
      lastUpdated: wrapped.lastUpdated,
      envelope: extractDocumentEnvelope(wrapped),
    };
  };

  const listRecoverySnapshots = async (): Promise<RecoverySnapshot[]> => {
    if (desktop.listRecoverySnapshots) {
      return desktop.listRecoverySnapshots();
    }
    if (desktop.listBackups) {
      const backups = await desktop.listBackups();
      return backups.map(b => ({
        id: b.path || b.filename,
        kind: b.filename === 'auto-backup.json' ? 'auto-backup' : 'backup',
        label: b.filename === 'auto-backup.json' ? 'Automatic Backup' : 'Manual Backup',
        timestamp: b.timestamp,
        size: b.size,
        valid: true,
      }));
    }
    return [];
  };

  const readRecoverySnapshot = async (id: string): Promise<string> => {
    if (!desktop.readRecoverySnapshot) {
      throw new Error('Reading recovery snapshots is not supported by this desktop bridge');
    }
    return desktop.readRecoverySnapshot(id);
  };

  const restoreRecoverySnapshot = async (id: string): Promise<LoadDocumentResult> => {
    const result = await desktop.restoreBackup(id);
    if (!result.success) {
      throw new Error(result.error || 'Failed to restore backup');
    }
    return loadDocument();
  };

  const startFresh = async (expectedFingerprint: string): Promise<LoadDocumentResult> => {
    if (desktop.startFreshDocument) {
      return desktop.startFreshDocument(expectedFingerprint);
    }
    const saved = await saveDocument({
      applications: [],
      envelope: null,
      expectedFingerprint,
      loadedVersion: CURRENT_DATA_VERSION,
      force: true,
    });
    return {
      status: 'empty',
      document: {
        version: saved.version,
        applications: [],
        lastUpdated: saved.lastUpdated,
      },
      envelope: saved.envelope,
      fingerprint: saved.fingerprint,
      loadedVersion: saved.version,
      currentVersion: CURRENT_DATA_VERSION,
    };
  };

  return {
    kind: 'desktop',
    loadDocument,
    saveDocument,
    listRecoverySnapshots,
    readRecoverySnapshot,
    restoreRecoverySnapshot,
    startFresh,
  };
};

export const getStorageAdapter = (): StorageAdapter => {
  if (typeof window !== 'undefined' && window.desktop) {
    return createDesktopStorageAdapter(window.desktop);
  }
  return createBrowserStorageAdapter();
};
