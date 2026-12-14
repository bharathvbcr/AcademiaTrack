import { Application, GlobalRecommender, Recommender } from '../types';
import { getRecommenderDedupKey } from './recommenderUtils';

// Current schema version
export const CURRENT_DATA_VERSION = 4;

export interface DataSchema {
    version: number;
    applications: Application[];
    recommenders: GlobalRecommender[];
    lastUpdated: string;
}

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
    // Version 3 -> 4: Normalize inline recommenders into root recommenders directory
    3: migrateV3ToV4,
};

/**
 * Detects the version of the data
 */
export function detectDataVersion(data: unknown): number {
    if (!data) return 0;

    // If it's an array, it's legacy (version 0)
    if (Array.isArray(data)) return 0;

    // If it has a version field, use that
    if (typeof data === 'object' && data !== null && 'version' in data) {
        return (data as { version: number }).version;
    }

    return 0;
}

/**
 * Migrates data from its current version to the latest version
 */
export function migrateData(data: unknown): DataSchema {
    let currentVersion = detectDataVersion(data);
    let currentData = data;

    // Data from a NEWER app version: don't attempt to downgrade or blindly cast
    // unknown structure. If it already looks like a valid schema, keep it as-is
    // (forward compatibility — unknown fields are preserved by spreads elsewhere);
    // otherwise fall back to an empty schema rather than corrupting state.
    if (currentVersion >= CURRENT_DATA_VERSION) {
        if (validateDataSchema(currentData)) {
            return {
                ...currentData,
                recommenders: Array.isArray(currentData.recommenders) ? currentData.recommenders : [],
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
 * Wraps applications and global recommenders in the current schema format for saving
 */
export function wrapInSchema(applications: Application[], recommenders: GlobalRecommender[] = []): DataSchema {
    return {
        version: CURRENT_DATA_VERSION,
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
        Array.isArray(schema.applications) &&
        (schema.recommenders === undefined || Array.isArray(schema.recommenders)) &&
        typeof schema.lastUpdated === 'string'
    );
}
