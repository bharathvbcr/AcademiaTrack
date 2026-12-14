import { describe, expect, it } from 'vitest';
import { CURRENT_DATA_VERSION, migrateData } from '../dataMigration';
import { ensureApplicationDefaults } from '../applicationDefaults';

describe('migrateData', () => {
  it('keeps an unversioned object that already has an applications array', () => {
    const migrated = migrateData({
      applications: [{ id: 'old', universityName: 'CMU', programName: 'ML' }],
      extraRoot: 'keep',
    });
    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
    expect(migrated.version).toBe(4);
    expect(migrated.applications).toHaveLength(1);
    expect(migrated.applications[0].universityName).toBe('CMU');
    expect(migrated.applications[0].currency).toBe('USD');
    expect(migrated.sharedExamCosts).toEqual({
      greExamFee: 0,
      englishExamFee: 0,
      otherExamFees: 0,
      currency: 'USD',
    });
    expect((migrated as { extraRoot?: string }).extraRoot).toBe('keep');
  });

  it('does not invent applications from an unrecognized value', () => {
    const migrated = migrateData({ nope: 1 });
    expect(migrated.applications).toEqual([]);
    expect(migrated.version).toBe(4);
    expect(migrated.sharedExamCosts?.currency).toBe('USD');
  });

  it('migrates v3 backups to v4 without losing existing fields or custom currencies', () => {
    const v3Backup = {
      version: 3,
      lastModified: '2025-11-01T00:00:00.000Z',
      applications: [
        {
          id: 'app-1',
          universityName: 'ETH Zurich',
          programName: 'CS PhD',
          currency: 'CHF',
          estimatedTuition: 1500,
          applicationFee: 150,
          notes: 'Preserve me',
        },
        {
          id: 'app-2',
          universityName: 'MIT',
          programName: 'EECS',
          applicationFee: 90,
        },
      ],
    };

    const migrated = migrateData(v3Backup);
    expect(migrated.version).toBe(4);
    expect(migrated.applications[0].currency).toBe('CHF');
    expect(migrated.applications[0].estimatedTuition).toBe(1500);
    expect(migrated.applications[0].notes).toBe('Preserve me');
    expect(migrated.applications[1].currency).toBe('USD');
    expect(migrated.sharedExamCosts).toBeDefined();
  });
});

describe('ensureApplicationDefaults', () => {
  it('fills the form shape and keeps fields that are already set', () => {
    const filled = ensureApplicationDefaults({
      id: 'row',
      universityName: 'Yale',
      programName: 'CS',
      estimatedTuition: 48000,
      extraField: 'kept',
    } as never);
    expect(filled.status).toBe('Not Started');
    expect(filled.programType).toBe('PhD');
    expect(filled.applicationFee).toBe(0);
    expect(filled.currency).toBe('USD');
    expect(filled.estimatedTuition).toBe(48000);
    expect(filled.feeWaiverStatus).toBe('Not Requested');
    expect(filled.documents.cv.required).toBe(true);
    expect(filled.documents.lor1.required).toBe(false);
    expect(filled.financialOffer?.received).toBe(false);
    expect(filled.financialOffer?.stipendFrequency).toBe('Yearly');
    expect(filled.gre.status).toBe('Not Applicable');
    expect((filled as { extraField?: string }).extraField).toBe('kept');
  });
});
