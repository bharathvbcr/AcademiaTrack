import { describe, expect, it } from 'vitest';
import { CURRENT_DATA_VERSION, migrateData, wrapInSchema } from '../dataMigration';
import { createDefaultApplication, ensureApplicationDefaults } from '../applicationDefaults';
import {
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  AssistantshipType,
  DocumentStatus,
  HealthInsuranceCoverage,
  ProgramType,
  RecommenderStatus,
  StipendFrequency,
  TestStatus,
} from '../../types';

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
    expect(migrated.recommenders).toEqual([]);
    expect((migrated as { extraRoot?: string }).extraRoot).toBe('keep');
  });

  it('does not invent applications from an unrecognized value', () => {
    const migrated = migrateData({ nope: 1 });
    expect(migrated.applications).toEqual([]);
    expect(migrated.recommenders).toEqual([]);
    expect(migrated.version).toBe(CURRENT_DATA_VERSION);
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

  it('normalizes legacy boolean, string, and status-less object document slots', () => {
    const filled = ensureApplicationDefaults({
      id: 'legacy-docs',
      universityName: 'MIT',
      programName: 'CS',
      documents: {
        cv: true,
        statementOfPurpose: false,
        transcripts: '2025-11-10',
        lor1: true,
        lor2: '',
        lor3: {
          submitted: '2025-11-15',
          filePath: '/docs/lor3.pdf',
          customTag: 'signed',
        },
        writingSample: {
          required: true,
          submitted: null,
        },
      },
    } as never);

    expect(filled.documents.cv).toEqual({
      required: true,
      status: DocumentStatus.Submitted,
      submitted: null,
    });
    expect(filled.documents.statementOfPurpose).toEqual({
      required: true,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
    expect(filled.documents.transcripts).toEqual({
      required: true,
      status: DocumentStatus.Submitted,
      submitted: '2025-11-10',
    });
    expect(filled.documents.lor1).toEqual({
      required: false,
      status: DocumentStatus.Submitted,
      submitted: null,
    });
    expect(filled.documents.lor2).toEqual({
      required: false,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
    expect(filled.documents.lor3).toEqual({
      required: false,
      status: DocumentStatus.Submitted,
      submitted: '2025-11-15',
      filePath: '/docs/lor3.pdf',
      customTag: 'signed',
    });
    expect(filled.documents.writingSample).toEqual({
      required: true,
      status: DocumentStatus.NotStarted,
      submitted: null,
    });
  });

  it('preserves explicit status on object document slots even when submitted is set', () => {
    const filled = ensureApplicationDefaults({
      id: 'explicit-status',
      universityName: 'Stanford',
      programName: 'EE',
      documents: {
        cv: {
          required: true,
          status: DocumentStatus.Drafting,
          submitted: '2025-11-01',
        },
      },
    } as never);

    expect(filled.documents.cv).toEqual({
      required: true,
      status: DocumentStatus.Drafting,
      submitted: '2025-11-01',
    });
  });
});

describe('createDefaultApplication', () => {
  it('returns canonical defaults and applies caller overrides', () => {
    const base = createDefaultApplication();
    expect(base.id).toBe('');
    expect(base.universityName).toBe('');
    expect(base.programName).toBe('');
    expect(base.status).toBe(ApplicationStatus.NotStarted);
    expect(base.programType).toBe(ProgramType.PhD);
    expect(base.customProgramType).toBe('');
    expect(base.feeWaiverStatus).toBe(ApplicationFeeWaiverStatus.NotRequested);
    expect(base.preferredFaculty).toBe('');
    expect(base.isPinned).toBe(false);
    expect(base.tags).toEqual([]);
    expect(base.statusHistory).toEqual([]);
    expect(base.facultyContacts).toEqual([]);
    expect(base.recommenders).toEqual([]);
    expect(base.reminders).toEqual([]);
    expect(base.scholarships).toEqual([]);
    expect(base.essays).toEqual([]);
    expect(base.customFields).toEqual({});
    expect(base.gre).toEqual({ status: TestStatus.NotApplicable });
    expect(base.englishTest).toEqual({ type: 'Not Required', status: TestStatus.NotApplicable });
    expect(base.financialOffer).toEqual({
      received: false,
      stipendAmount: 0,
      stipendFrequency: StipendFrequency.Yearly,
      tuitionWaiver: 0,
      healthInsurance: HealthInsuranceCoverage.None,
      assistantship: AssistantshipType.None,
      assistantshipHours: 0,
      notes: '',
    });

    const overridden = createDefaultApplication({
      id: 'app-1',
      universityName: 'Berkeley',
      programName: 'EECS',
      programType: ProgramType.Masters,
      universityRanking: '0',
      departmentRanking: '0',
      tags: ['dream'],
    });
    expect(overridden.id).toBe('app-1');
    expect(overridden.universityName).toBe('Berkeley');
    expect(overridden.programName).toBe('EECS');
    expect(overridden.programType).toBe(ProgramType.Masters);
    expect(overridden.universityRanking).toBe('0');
    expect(overridden.departmentRanking).toBe('0');
    expect(overridden.tags).toEqual(['dream']);
    expect(overridden.documents.cv.required).toBe(true);
    expect(overridden.documents.lor1.required).toBe(false);
  });

  it('creates fresh nested objects and arrays on each call', () => {
    const first = createDefaultApplication();
    const second = createDefaultApplication();

    expect(first.documents).not.toBe(second.documents);
    expect(first.documents.cv).not.toBe(second.documents.cv);
    expect(first.gre).not.toBe(second.gre);
    expect(first.englishTest).not.toBe(second.englishTest);
    expect(first.financialOffer).not.toBe(second.financialOffer);
    expect(first.customFields).not.toBe(second.customFields);
    expect(first.facultyContacts).not.toBe(second.facultyContacts);
    expect(first.tags).not.toBe(second.tags);
  });
});
