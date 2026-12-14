import { describe, expect, it } from 'vitest';
import { migrateData } from '../dataMigration';
import { createDefaultApplication, ensureApplicationDefaults } from '../applicationDefaults';
import {
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  AssistantshipType,
  DocumentStatus,
  HealthInsuranceCoverage,
  ProgramType,
  StipendFrequency,
  TestStatus,
} from '../../types';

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
