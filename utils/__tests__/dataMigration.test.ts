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
    expect((migrated as { extraRoot?: string }).extraRoot).toBe('keep');
  });

  it('does not invent applications from an unrecognized value', () => {
    const migrated = migrateData({ nope: 1 });
    expect(migrated.applications).toEqual([]);
    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
  });

  it('migrates version 3 data to version 4 defaulting missing currency to USD without altering numeric fields', () => {
    const v3Payload = {
      version: 3,
      lastUpdated: '2026-01-01T00:00:00.000Z',
      applications: [
        {
          id: 'app-1',
          universityName: 'MIT',
          programName: 'EECS',
          applicationFee: 95,
          gre: { status: 'Taken', cost: 220 },
          financialOffer: {
            received: true,
            stipendAmount: 3600,
            stipendFrequency: 'Monthly',
            tuitionWaiver: 100,
            healthInsurance: 'Full',
            assistantship: 'Research Assistant',
            assistantshipHours: 20,
            notes: '',
          },
          scholarships: [
            { id: 's1', name: 'Fellowship', amount: 5000, duration: '1 year', deadline: null, status: 'Awarded', link: '', notes: '' },
          ],
        },
        {
          id: 'app-2',
          universityName: 'Oxford',
          programName: 'CS',
          applicationFee: 75,
          currency: 'GBP',
        },
      ],
    };

    const migrated = migrateData(v3Payload);
    expect(migrated.version).toBe(4);
    expect(migrated.applications).toHaveLength(2);
    expect(migrated.applications[0].currency).toBe('USD');
    expect(migrated.applications[0].applicationFee).toBe(95);
    expect(migrated.applications[0].gre?.cost).toBe(220);
    expect(migrated.applications[0].financialOffer?.stipendAmount).toBe(3600);
    expect(migrated.applications[0].scholarships?.[0].amount).toBe(5000);
    expect(migrated.applications[1].currency).toBe('GBP');
    expect(migrated.applications[1].applicationFee).toBe(75);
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
    expect(filled.currency).toBe('USD');
    expect(filled.feeWaiverStatus).toBe('Not Requested');
    expect(filled.documents.cv.required).toBe(true);
    expect(filled.documents.lor1.required).toBe(false);
    expect(filled.financialOffer?.received).toBe(false);
    expect(filled.financialOffer?.stipendFrequency).toBe('Yearly');
    expect(filled.gre.status).toBe('Not Applicable');
    expect((filled as { extraField?: string }).extraField).toBe('kept');
  });
});
