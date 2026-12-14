import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENT_DATA_VERSION,
  createEmptyDataSchema,
  detectDataVersion,
  migrateData,
  validateDataSchema,
  wrapInSchema,
} from '../dataMigration';
import { ensureApplicationDefaults } from '../applicationDefaults';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('detectDataVersion', () => {
  it('detects version 0 for nullish, legacy array, and unversioned objects', () => {
    expect(detectDataVersion(null)).toBe(0);
    expect(detectDataVersion(undefined)).toBe(0);
    expect(detectDataVersion([])).toBe(0);
    expect(detectDataVersion({ applications: [] })).toBe(0);
  });

  it('returns the explicit version field when present', () => {
    expect(detectDataVersion({ version: 1, applications: [] })).toBe(1);
    expect(detectDataVersion({ version: 3, applications: [] })).toBe(3);
    expect(detectDataVersion({ version: 4, applications: [] })).toBe(4);
  });
});

describe('migrateData', () => {
  it('keeps an unversioned object that already has an applications array', () => {
    const migrated = migrateData({
      applications: [{ id: 'old', universityName: 'CMU', programName: 'ML' }],
      extraRoot: 'keep',
    });
    expect(migrated.version).toBe(3);
    expect(migrated.applications).toHaveLength(1);
    expect(migrated.applications[0].universityName).toBe('CMU');
    expect((migrated as { extraRoot?: string }).extraRoot).toBe('keep');
  });

  it('does not invent applications from an unrecognized value', () => {
    const migrated = migrateData({ nope: 1 });
    expect(migrated.applications).toEqual([]);
    expect(migrated.version).toBe(3);
  });

  it('runs the full v0 raw-array -> v1 -> v2 -> v3 migration chain', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const legacyArray = [
      { id: 'app-1', universityName: 'MIT', programName: 'CS PhD' },
      { id: 'app-2', universityName: 'Stanford', programName: 'EE PhD', isPinned: true },
    ];

    const migrated = migrateData(legacyArray);

    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
    expect(typeof migrated.lastUpdated).toBe('string');
    expect(migrated.applications).toHaveLength(2);
    expect(migrated.applications[0]).toMatchObject({
      id: 'app-1',
      universityName: 'MIT',
      programName: 'CS PhD',
      isPinned: false,
      statusHistory: [],
    });
    expect('admissionChance' in migrated.applications[0]).toBe(true);
    expect('decisionDeadline' in migrated.applications[0]).toBe(true);
    // Existing v2 field value is preserved during v1 -> v2
    expect(migrated.applications[1].isPinned).toBe(true);
  });

  it('migrates v1 and v2 schemas to v3 while preserving existing fields', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const v1Data = {
      version: 1,
      lastUpdated: '2025-01-01T00:00:00.000Z',
      applications: [
        {
          id: 'v1-app',
          universityName: 'Harvard',
          programName: 'CS',
          admissionChance: 45,
        },
      ],
    };

    const migratedV1 = migrateData(v1Data);
    expect(migratedV1.version).toBe(3);
    expect(migratedV1.applications[0].admissionChance).toBe(45);
    expect(migratedV1.applications[0].isPinned).toBe(false);
    expect(migratedV1.applications[0].statusHistory).toEqual([]);

    const v2Data = {
      version: 2,
      lastUpdated: '2025-06-01T00:00:00.000Z',
      applications: [
        {
          id: 'v2-app',
          universityName: 'Princeton',
          programName: 'Math',
          isPinned: true,
          statusHistory: [{ status: 'Submitted', timestamp: '2025-05-01' }],
          decisionDeadline: '2026-04-15',
        },
      ],
    };

    const migratedV2 = migrateData(v2Data);
    expect(migratedV2.version).toBe(3);
    expect(migratedV2.applications[0].decisionDeadline).toBe('2026-04-15');
    expect(migratedV2.applications[0].isPinned).toBe(true);
  });

  it('preserves valid v4 schemas for forward compatibility without downgrading', () => {
    const v4Data = {
      version: 4,
      lastUpdated: '2027-01-01T00:00:00.000Z',
      applications: [{ id: 'future-1', universityName: 'Oxford', programName: 'DPhil' }],
      futureMetadata: { schemaHint: 'v4' },
    };

    const migrated = migrateData(v4Data);

    expect(migrated).toBe(v4Data);
    expect(migrated.version).toBe(4);
    expect((migrated as { futureMetadata?: unknown }).futureMetadata).toEqual({ schemaHint: 'v4' });
  });

  it('falls back to an empty v3 schema when a v4 schema fails validation', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const invalidV4 = {
      version: 4,
      lastUpdated: 12345, // invalid: not a string
      applications: 'not-an-array',
    };

    const migrated = migrateData(invalidV4);

    expect(warnSpy).toHaveBeenCalled();
    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
    expect(migrated.applications).toEqual([]);
    expect(validateDataSchema(migrated)).toBe(true);
  });

  it('falls back safely for malformed, negative, or non-numeric versions', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const negativeVersion = migrateData({
      version: -1,
      applications: [{ id: 'x', universityName: 'A', programName: 'B' }],
      lastUpdated: '2026-01-01T00:00:00.000Z',
    });
    // No migration exists for -1; schema is still structurally valid, so validateDataSchema keeps it or falls back if invalid
    expect(warnSpy).toHaveBeenCalled();
    expect(validateDataSchema(negativeVersion)).toBe(true);

    const stringVersion = migrateData({
      version: '2',
      applications: [],
      lastUpdated: '2026-01-01T00:00:00.000Z',
    });
    expect(stringVersion.version).toBe(CURRENT_DATA_VERSION);
    expect(stringVersion.applications).toEqual([]);
    expect(validateDataSchema(stringVersion)).toBe(true);

    const nanVersion = migrateData({
      version: Number.NaN,
      applications: [],
    });
    expect(nanVersion.version).toBe(CURRENT_DATA_VERSION);
    expect(nanVersion.applications).toEqual([]);
    expect(validateDataSchema(nanVersion)).toBe(true);
  });
});

describe('schema helpers', () => {
  it('wraps applications and validates schema structure', () => {
    const empty = createEmptyDataSchema();
    expect(validateDataSchema(empty)).toBe(true);
    expect(empty.version).toBe(CURRENT_DATA_VERSION);
    expect(empty.applications).toEqual([]);

    const wrapped = wrapInSchema([{ id: '1', universityName: 'MIT', programName: 'CS' } as any]);
    expect(validateDataSchema(wrapped)).toBe(true);
    expect(wrapped.version).toBe(CURRENT_DATA_VERSION);
    expect(wrapped.applications).toHaveLength(1);

    expect(validateDataSchema(null)).toBe(false);
    expect(validateDataSchema({ version: '3', applications: [], lastUpdated: '' })).toBe(false);
    expect(validateDataSchema({ version: 3, applications: {}, lastUpdated: '' })).toBe(false);
    expect(validateDataSchema({ version: 3, applications: [], lastUpdated: 0 })).toBe(false);
  });
});

describe('ensureApplicationDefaults', () => {
  it('fills the form shape and keeps fields that are already set', () => {
    const filled = ensureApplicationDefaults({
      id: 'row',
      universityName: 'Yale',
      programName: 'CS',
      extraField: 'kept',
    } as never);
    expect(filled.status).toBe('Not Started');
    expect(filled.programType).toBe('PhD');
    expect(filled.applicationFee).toBe(0);
    expect(filled.feeWaiverStatus).toBe('Not Requested');
    expect(filled.documents.cv.required).toBe(true);
    expect(filled.documents.lor1.required).toBe(false);
    expect(filled.financialOffer?.received).toBe(false);
    expect(filled.financialOffer?.stipendFrequency).toBe('Yearly');
    expect(filled.gre.status).toBe('Not Applicable');
    expect((filled as { extraField?: string }).extraField).toBe('kept');
  });
});
