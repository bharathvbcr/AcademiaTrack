import { Application, GlobalRecommender, Recommender } from '../types';
import { getRecommenderDedupKey } from './recommenderUtils';

// Current schema version
export const CURRENT_DATA_VERSION = 4;

export interface DataSchema {
    version: number;
    applications: Application[];
    recommenders: GlobalRecommender[];
    lastUpdated: string;
    [key: string]: unknown;
}

export interface StrictDocumentParseSuccess {
    ok: true;
    document: DataSchema;
    envelope: Record<string, unknown>;
    loadedVersion: number;
    status: 'ok' | 'migrated' | 'newer_version';
}

export interface StrictDocumentParseError {
    ok: false;
    error: string;
}

export type StrictDocumentParseResult = StrictDocumentParseSuccess | StrictDocumentParseError;

/**
 * Migration functions - each migrates from version N to N+1
 */
type MigrationFn = (data: unknown) => unknown;

function migrateV3ToV4(data: unknown): DataSchema {
    const schema = (data && typeof data === 'object' ? data : {}) as Partial<DataSchema> & Record<string, unknown>;
    const apps = Array.isArray(schema.applications) ? schema.applications : [];
    const existingGlobals = Array.isArray(schema.recommenders) ? schema.recommenders : [];

    const globalRecommenders: GlobalRecommender[] = [];
    const byKey = new Map<string, GlobalRecommender>();
    const byId = new Map<string, GlobalRecommender>();
    const usedIds = new Set<string>();

    for (const existing of existingGlobals) {
        if (!existing || typeof existing !== 'object' || typeof existing.id !== 'string' || !existing.id) {
            continue;
        }
        const clone: GlobalRecommender = {
            ...existing,
            name: typeof existing.name === 'string' ? existing.name : '',
            title: typeof existing.title === 'string' ? existing.title : '',
            institution: typeof existing.institution === 'string' ? existing.institution : '',
            email: typeof existing.email === 'string' ? existing.email : '',
            relationship: typeof existing.relationship === 'string' ? existing.relationship : '',
            notes: typeof existing.notes === 'string' ? existing.notes : '',
            applicationIds: Array.isArray(existing.applicationIds) ? [...existing.applicationIds] : [],
        };
        globalRecommenders.push(clone);
        usedIds.add(clone.id);
        byId.set(clone.id, clone);
        const key = getRecommenderDedupKey(clone);
        if (key && !byKey.has(key)) {
            byKey.set(key, clone);
        }
    }

    let nextIdCounter = 1;
    const allocateId = (): string => {
        while (usedIds.has(`global-rec-${nextIdCounter}`)) {
            nextIdCounter++;
        }
        const id = `global-rec-${nextIdCounter}`;
        usedIds.add(id);
        nextIdCounter++;
        return id;
    };

    const migratedApps: Application[] = apps.map(app => {
        if (!app || typeof app !== 'object' || !Array.isArray(app.recommenders) || app.recommenders.length === 0) {
            return app;
        }

        const appId = typeof app.id === 'string' ? app.id : '';
        const migratedRecs: Recommender[] = app.recommenders.map(rec => {
            if (!rec || typeof rec !== 'object') {
                return rec;
            }

            let targetGlobal: GlobalRecommender | undefined;
            if (typeof rec.globalRecommenderId === 'string' && rec.globalRecommenderId) {
                targetGlobal = byId.get(rec.globalRecommenderId);
            }

            const key = getRecommenderDedupKey(rec);
            if (!targetGlobal && key) {
                targetGlobal = byKey.get(key);
            }

            if (!targetGlobal && key) {
                const newId = allocateId();
                targetGlobal = {
                    id: newId,
                    name: typeof rec.name === 'string' ? rec.name.trim() : '',
                    title: typeof rec.title === 'string' ? rec.title.trim() : '',
                    institution: '',
                    email: typeof rec.email === 'string' ? rec.email.trim() : '',
                    relationship: typeof rec.relationship === 'string' ? rec.relationship.trim() : '',
                    notes: '',
                    applicationIds: [],
                };
                globalRecommenders.push(targetGlobal);
                byId.set(newId, targetGlobal);
                byKey.set(key, targetGlobal);
            }

            if (!targetGlobal) {
                return rec;
            }

            if (!targetGlobal.name && typeof rec.name === 'string' && rec.name.trim()) {
                targetGlobal.name = rec.name.trim();
            }
            if (!targetGlobal.title && typeof rec.title === 'string' && rec.title.trim()) {
                targetGlobal.title = rec.title.trim();
            }
            if (!targetGlobal.email && typeof rec.email === 'string' && rec.email.trim()) {
                targetGlobal.email = rec.email.trim();
            }
            if (!targetGlobal.relationship && typeof rec.relationship === 'string' && rec.relationship.trim()) {
                targetGlobal.relationship = rec.relationship.trim();
            }
            if (appId && !targetGlobal.applicationIds.includes(appId)) {
                targetGlobal.applicationIds.push(appId);
            }

            return {
                ...rec,
                globalRecommenderId: targetGlobal.id,
            };
        });

        return {
            ...app,
            recommenders: migratedRecs,
        };
    });

    return {
        ...schema,
        version: 4,
        applications: migratedApps,
        recommenders: globalRecommenders,
        lastUpdated: new Date().toISOString(),
    };
}

const migrations: Record<number, MigrationFn> = {
    // Version 0 -> 1: Initial migration from raw array to versioned schema
    // This handles legacy data that was just an array of applications
    0: (data: unknown): Partial<DataSchema> => {
        if (Array.isArray(data)) {
            return {
                version: 1,
                applications: data as Application[],
                lastUpdated: new Date().toISOString(),
            };
        }
        // An unversioned object that already holds the list is a document, not garbage.
        // Spreading keeps extra root keys. Later steps spread again so they survive to v4.
        if (data && typeof data === 'object' && Array.isArray((data as { applications?: unknown }).applications)) {
            const schema = data as Partial<DataSchema>;
            const lastUpdated = typeof schema.lastUpdated === 'string' ? schema.lastUpdated : new Date().toISOString();
            return {
                ...schema,
                version: 1,
                applications: schema.applications!,
                lastUpdated,
            };
        }
        return {
            version: 1,
            applications: [],
            lastUpdated: new Date().toISOString(),
        };
    },
    // Version 1 -> 2: Add isPinned, statusHistory, admissionChance fields
    1: (data: unknown): Partial<DataSchema> => {
        const schema = data as Partial<DataSchema>;
        const apps = Array.isArray(schema?.applications) ? schema.applications : [];
        const migratedApps = apps.map(app => ({
            ...app,
            isPinned: app.isPinned ?? false,
            statusHistory: app.statusHistory ?? [],
            admissionChance: app.admissionChance ?? undefined,
        }));
        return {
            ...schema,
            version: 2,
            applications: migratedApps,
            lastUpdated: new Date().toISOString(),
        };
    },
    // Version 2 -> 3: Add decisionDeadline field
    2: (data: unknown): Partial<DataSchema> => {
        const schema = data as Partial<DataSchema>;
        const apps = Array.isArray(schema?.applications) ? schema.applications : [];
        const migratedApps = apps.map(app => ({
            ...app,
            decisionDeadline: app.decisionDeadline ?? undefined,
        }));
        return {
            ...schema,
            version: 3,
            applications: migratedApps,
            lastUpdated: new Date().toISOString(),
        };
    },
    // Version 3 -> 4: Normalize inline recommenders into root directory & default missing currency to USD
    3: (data: unknown): DataSchema => {
        const migrated = migrateV3ToV4(data);
        return {
            ...migrated,
            applications: migrated.applications.map(app => ({
                ...app,
                currency: app.currency || 'USD',
            })),
        };
    },
};

/**
 * Detects the version of the data. Returns null if the data has an invalid
 * (non-integer, negative, or non-numeric) version or is not an array/object.
 */
export function detectStrictDataVersion(data: unknown): number | null {
    if (Array.isArray(data)) return 0;
    if (!data || typeof data !== 'object') return null;

    if ('version' in data) {
        const raw = (data as { version: unknown }).version;
        if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
            return null;
        }
        return raw;
    }

    return 0;
}

/**
 * Extracts root envelope keys (everything except `applications`) from a document object.
 */
export function extractDocumentEnvelope(doc: Record<string, unknown>): Record<string, unknown> {
    const envelope: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(doc)) {
        if (key !== 'applications') {
            envelope[key] = value;
        }
    }
    return envelope;
}

/**
 * Strictly validates and migrates a parsed JSON document without falling back
 * to an empty schema on corrupt/invalid data.
 */
export function parseAndValidateDocument(data: unknown): StrictDocumentParseResult {
    const loadedVersion = detectStrictDataVersion(data);
    if (loadedVersion === null) {
        return {
            ok: false,
            error: 'Stored data has an invalid or non-numeric schema version',
        };
    }

    if (loadedVersion > CURRENT_DATA_VERSION) {
        const candidate = data as Record<string, unknown>;
        if (!Array.isArray(candidate.applications)) {
            return {
                ok: false,
                error: `Stored data reports version ${loadedVersion} but is not a loadable schema`,
            };
        }
        const normalized: DataSchema = {
            ...candidate,
            version: loadedVersion,
            applications: candidate.applications as Application[],
            recommenders: Array.isArray(candidate.recommenders)
                ? (candidate.recommenders as GlobalRecommender[])
                : [],
            lastUpdated: typeof candidate.lastUpdated === 'string'
                ? candidate.lastUpdated
                : new Date().toISOString(),
        };
        return {
            ok: true,
            document: normalized,
            envelope: extractDocumentEnvelope(normalized),
            loadedVersion,
            status: 'newer_version',
        };
    }

    if (loadedVersion === CURRENT_DATA_VERSION) {
        if (!validateDataSchema(data)) {
            return {
                ok: false,
                error: 'Stored data failed schema validation',
            };
        }
        return {
            ok: true,
            document: data,
            envelope: extractDocumentEnvelope(data),
            loadedVersion,
            status: 'ok',
        };
    }

    // Legacy version (< CURRENT_DATA_VERSION)
    if (!Array.isArray(data)) {
        const obj = data as Record<string, unknown>;
        if (!Array.isArray(obj.applications)) {
            return {
                ok: false,
                error: 'Stored data is not an application list or a versioned document',
            };
        }
    }

    let currentVersion = loadedVersion;
    let currentData: unknown = data;
    while (currentVersion < CURRENT_DATA_VERSION) {
        const migration = migrations[currentVersion];
        if (!migration) {
            return {
                ok: false,
                error: `No migration found for schema version ${currentVersion}`,
            };
        }
        try {
            currentData = migration(currentData);
        } catch (error) {
            return {
                ok: false,
                error: `Migration from version ${currentVersion} failed: ${error instanceof Error ? error.message : String(error)}`,
            };
        }
        currentVersion++;
    }

    if (!validateDataSchema(currentData)) {
        return {
            ok: false,
            error: 'Migration produced an invalid schema',
        };
    }

    return {
        ok: true,
        document: currentData,
        envelope: extractDocumentEnvelope(currentData),
        loadedVersion,
        status: 'migrated',
    };
}

/**
 * Detects the version of the data
 */
export function detectDataVersion(data: unknown): number {
    const strict = detectStrictDataVersion(data);
    return strict === null ? 0 : strict;
}

/**
 * Migrates data from its current version to the latest version
 */
export function migrateData(data: unknown): DataSchema {
    const strictVersion = detectStrictDataVersion(data);
    if (strictVersion === null && data && typeof data === 'object' && 'version' in data) {
        if (process.env.NODE_ENV !== 'production') {
            console.warn(`Invalid schema version "${String((data as { version: unknown }).version)}"; normalizing safely`);
        }
    }
    let currentVersion = strictVersion === null ? 0 : strictVersion;
    let currentData = data;

    // Data from a NEWER app version: don't attempt to downgrade or blindly cast
    // unknown structure. If it already looks like a valid schema, keep it as-is
    // (forward compatibility — unknown fields are preserved by spreads elsewhere);
    // otherwise fall back to an empty schema rather than corrupting state.
    if (currentVersion >= CURRENT_DATA_VERSION) {
        if (validateDataSchema(currentData)) {
            if (currentVersion > CURRENT_DATA_VERSION || Array.isArray(currentData.recommenders)) {
                return currentData;
            }
            return {
                ...currentData,
                recommenders: [],
            };
        }
        if (process.env.NODE_ENV !== 'production') {
            console.warn(`Data reports version ${currentVersion} but failed schema validation; using empty schema`);
        }
        return createEmptyDataSchema();
    }

    // Apply migrations sequentially until we reach the current version
    while (currentVersion < CURRENT_DATA_VERSION) {
        const migration = migrations[currentVersion];
        if (!migration) {
            if (process.env.NODE_ENV !== 'production') {
                console.warn(`No migration found for version ${currentVersion}`);
            }
            break;
        }

        if (process.env.NODE_ENV !== 'production') {
            console.log(`Migrating data from version ${currentVersion} to ${currentVersion + 1}`);
        }
        try {
            currentData = migration(currentData);
        } catch (error) {
            // A single failing migration must not crash the whole load. Surface the
            // error and stop migrating; the partially-migrated (or original) data is
            // validated by the caller before use.
            console.error(`Migration from version ${currentVersion} failed:`, error);
            break;
        }
        currentVersion++;
    }

    return validateDataSchema(currentData)
        ? {
            ...currentData,
            recommenders: Array.isArray(currentData.recommenders) ? currentData.recommenders : [],
        }
        : createEmptyDataSchema();
}

/**
 * Creates an empty data structure with the current version
 */
export function createEmptyDataSchema(): DataSchema {
    return {
        version: CURRENT_DATA_VERSION,
        applications: [],
        recommenders: [],
        lastUpdated: new Date().toISOString(),
    };
}

/**
 * Wraps applications and global recommenders in the schema format for saving,
 * preserving any extra root keys and higher schema version from the loaded envelope.
 */
export function wrapInSchema(
    applications: Application[],
    recommendersOrEnvelope?: GlobalRecommender[] | Record<string, unknown> | null,
    loadedVersion?: number
): DataSchema {
    const isRecArray = Array.isArray(recommendersOrEnvelope);
    const baseEnvelope = !isRecArray && recommendersOrEnvelope ? extractDocumentEnvelope(recommendersOrEnvelope) : {};
    const recommenders: GlobalRecommender[] = isRecArray
        ? recommendersOrEnvelope
        : Array.isArray(baseEnvelope.recommenders)
            ? (baseEnvelope.recommenders as GlobalRecommender[])
            : [];
    const envelopeVersion =
        typeof baseEnvelope.version === 'number' && Number.isInteger(baseEnvelope.version) && baseEnvelope.version >= 0
            ? baseEnvelope.version
            : CURRENT_DATA_VERSION;
    const effectiveLoadedVersion =
        typeof loadedVersion === 'number' && Number.isInteger(loadedVersion) && loadedVersion >= 0
            ? loadedVersion
            : CURRENT_DATA_VERSION;
    const targetVersion = Math.max(CURRENT_DATA_VERSION, envelopeVersion, effectiveLoadedVersion);

    return {
        ...baseEnvelope,
        version: targetVersion,
        applications,
        recommenders,
        lastUpdated: new Date().toISOString(),
    };
}

/**
 * Validates that the data matches expected schema structure
 */
export function validateDataSchema(data: unknown): data is DataSchema {
    if (!data || typeof data !== 'object') return false;

    const schema = data as DataSchema;
    return (
        typeof schema.version === 'number' &&
        Number.isInteger(schema.version) &&
        schema.version >= 0 &&
        Array.isArray(schema.applications) &&
        (schema.recommenders === undefined || Array.isArray(schema.recommenders)) &&
        typeof schema.lastUpdated === 'string'
    );
}
