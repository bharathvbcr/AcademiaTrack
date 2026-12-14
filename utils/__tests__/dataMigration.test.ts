import { describe, expect, it } from 'vitest';
import { CURRENT_DATA_VERSION, migrateData, wrapInSchema } from '../dataMigration';
import { ensureApplicationDefaults } from '../applicationDefaults';
import { RecommenderStatus } from '../../types';

describe('migrateData', () => {
  it('keeps an unversioned object that already has an applications array', () => {
    const migrated = migrateData({
      applications: [{ id: 'old', universityName: 'CMU', programName: 'ML' }],
      extraRoot: 'keep',
    });
    expect(migrated.version).toBe(4);
    expect(migrated.applications).toHaveLength(1);
    expect(migrated.applications[0].universityName).toBe('CMU');
    expect(migrated.recommenders).toEqual([]);
    expect((migrated as { extraRoot?: string }).extraRoot).toBe('keep');
  });

  it('does not invent applications from an unrecognized value', () => {
    const migrated = migrateData({ nope: 1 });
    expect(migrated.applications).toEqual([]);
    expect(migrated.recommenders).toEqual([]);
    expect(migrated.version).toBe(4);
  });

  it('migrates v3 inline recommenders into deduplicated v4 global recommenders and links every entry', () => {
    const v3Payload = {
      version: 3,
      extraRootKey: 'preserved',
      lastUpdated: '2026-01-01T00:00:00.000Z',
      applications: [
        {
          id: 'app-mit',
          universityName: 'MIT',
          programName: 'CS PhD',
          recommenders: [
            {
              id: 'rec-1',
              name: 'Prof. Ada Lovelace',
              title: 'Professor',
              email: ' ADA@MIT.EDU ',
              relationship: 'Research Advisor',
              status: RecommenderStatus.Requested,
              dateRequested: '2026-10-01',
              dateSubmitted: null,
              notes: 'MIT note',
            },
            {
              id: 'rec-2',
              name: 'Dr. Alan Turing',
              title: 'Department Chair',
              email: '',
              relationship: 'Thesis Mentor',
              status: RecommenderStatus.NotStarted,
              dateRequested: null,
              dateSubmitted: null,
              notes: '',
            },
          ],
        },
        {
          id: 'app-stanford',
          universityName: 'Stanford',
          programName: 'CS PhD',
          recommenders: [
            {
              id: 'rec-3',
              name: 'Prof. Ada Lovelace',
              title: 'Professor',
              email: 'ada@mit.edu',
              relationship: 'Research Advisor',
              status: RecommenderStatus.Submitted,
              dateRequested: '2026-10-01',
              dateSubmitted: '2026-10-20',
              notes: 'Stanford note',
            },
            {
              id: 'rec-4',
              name: '  dr. alan turing ',
              title: 'department chair',
              email: '',
              relationship: 'Thesis Mentor',
              status: RecommenderStatus.Requested,
              dateRequested: '2026-10-05',
              dateSubmitted: null,
              notes: '',
            },
          ],
        },
      ],
    };

    const migrated = migrateData(v3Payload);

    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
    expect((migrated as unknown as { extraRootKey?: string }).extraRootKey).toBe('preserved');
    expect(migrated.recommenders).toHaveLength(2);

    expect(migrated.recommenders[0]).toMatchObject({
      id: 'global-rec-1',
      name: 'Prof. Ada Lovelace',
      title: 'Professor',
      email: 'ADA@MIT.EDU',
      relationship: 'Research Advisor',
      applicationIds: ['app-mit', 'app-stanford'],
    });

    expect(migrated.recommenders[1]).toMatchObject({
      id: 'global-rec-2',
      name: 'Dr. Alan Turing',
      title: 'Department Chair',
      email: '',
      relationship: 'Thesis Mentor',
      applicationIds: ['app-mit', 'app-stanford'],
    });

    // Inline entries remain populated and linked
    expect(migrated.applications[0].recommenders?.[0].globalRecommenderId).toBe('global-rec-1');
    expect(migrated.applications[1].recommenders?.[0].globalRecommenderId).toBe('global-rec-1');
    expect(migrated.applications[0].recommenders?.[1].globalRecommenderId).toBe('global-rec-2');
    expect(migrated.applications[1].recommenders?.[1].globalRecommenderId).toBe('global-rec-2');
    expect(migrated.applications[0].recommenders?.[0].notes).toBe('MIT note');
    expect(migrated.applications[1].recommenders?.[0].notes).toBe('Stanford note');

    // Deterministic across runs
    const migratedAgain = migrateData(v3Payload);
    expect(migratedAgain.recommenders).toEqual(migrated.recommenders);
  });

  it('wraps applications and recommenders in v4 schema', () => {
    const wrapped = wrapInSchema([], [
      {
        id: 'g-1',
        name: 'Prof. Grace Hopper',
        title: 'Professor',
        institution: 'Yale',
        email: 'grace@yale.edu',
        relationship: 'Advisor',
        notes: '',
        applicationIds: [],
      },
    ]);
    expect(wrapped.version).toBe(4);
    expect(wrapped.recommenders).toHaveLength(1);
    expect(migrateData(wrapped).recommenders).toHaveLength(1);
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
