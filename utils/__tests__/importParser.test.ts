import { describe, expect, it } from 'vitest';
import { ApplicationStatus } from '../../types';
import { parseCSV } from '../../utils';
import {
  buildApplicationsFromTable,
  detectDelimiter,
  detectDuplicates,
  extractSampleValues,
  normalizeApplicationStatus,
  parseDelimitedText,
  parseJsonImport,
  PRESENTATION_JSON_ERROR,
  resolveMergeApplications,
  stripBom,
  suggestColumnMapping,
} from '../importParser';

describe('RFC-4180 delimited parser', () => {
  it('strips UTF-8 BOM and preserves quoted multiline cells and escaped quotes', () => {
    const csv =
      '\uFEFFUniversity Name,Status,Notes\r\n' +
      'MIT,Not Started,"Interested in CSAIL.\nMeet with Prof. ""Ada"" Lovelace\nFollow up in October"\r\n' +
      'Stanford,Submitted,"Single line, with comma"';

    expect(stripBom(csv).startsWith('University Name')).toBe(true);

    const parsed = parseDelimitedText(csv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['University Name', 'Status', 'Notes']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0][2]).toBe(
      'Interested in CSAIL.\nMeet with Prof. "Ada" Lovelace\nFollow up in October'
    );
    expect(parsed.rows[1][2]).toBe('Single line, with comma');

    const apps = parseCSV(csv);
    expect(apps).toHaveLength(2);
    expect(apps[0].status).toBe(ApplicationStatus.NotStarted);
    expect(apps[0].notes).toBe(
      'Interested in CSAIL.\nMeet with Prof. "Ada" Lovelace\nFollow up in October'
    );
    expect(apps[1].status).toBe(ApplicationStatus.Submitted);
  });

  it('auto-detects comma, tab (TSV), and semicolon delimiters', () => {
    const tsv = 'School\tDue\tNotes\nMIT\t2026-12-01\tGreat lab\nCMU\t2026-12-10\tRobotics';
    expect(detectDelimiter(tsv)).toBe('\t');
    const tsvParsed = parseDelimitedText(tsv);
    expect(tsvParsed.headers).toEqual(['School', 'Due', 'Notes']);
    expect(tsvParsed.rows).toHaveLength(2);

    const semi = 'School;Due;Notes\nETH Zurich;2026-12-15;Systems group\nEPFL;2026-12-15;ML lab';
    expect(detectDelimiter(semi)).toBe(';');
    const semiParsed = parseDelimitedText(semi);
    expect(semiParsed.headers).toEqual(['School', 'Due', 'Notes']);
    expect(semiParsed.rows).toHaveLength(2);
  });
});

describe('normalizeApplicationStatus', () => {
  it('maps all 11 canonical ApplicationStatus enum values accurately', () => {
    for (const status of Object.values(ApplicationStatus)) {
      expect(normalizeApplicationStatus(status)).toBe(status);
      expect(normalizeApplicationStatus(status.toLowerCase())).toBe(status);
      expect(normalizeApplicationStatus(status.toUpperCase())).toBe(status);
    }
  });

  it('never rewrites Not Started into In Progress', () => {
    expect(normalizeApplicationStatus('Not Started')).toBe(ApplicationStatus.NotStarted);
    expect(normalizeApplicationStatus('not_started')).toBe(ApplicationStatus.NotStarted);
    expect(normalizeApplicationStatus('not-started')).toBe(ApplicationStatus.NotStarted);
    expect(normalizeApplicationStatus('In Progress')).toBe(ApplicationStatus.InProgress);
    expect(normalizeApplicationStatus('Started')).toBe(ApplicationStatus.InProgress);
  });
});

describe('column mapping and relaxed programName validation', () => {
  it('auto-maps custom headers like School, Due, and Notes without a Program column', () => {
    const headers = ['School', 'Due', 'Notes', 'Unrelated Column'];
    const rows = [
      ['MIT', '2026-12-01', 'AI Lab', 'foo'],
      ['Berkeley', '2026-12-05', 'Systems', 'bar'],
    ];

    const mapping = suggestColumnMapping(headers);
    expect(mapping[0]).toBe('universityName');
    expect(mapping[1]).toBe('deadline');
    expect(mapping[2]).toBe('notes');
    expect(mapping[3]).toBe('');

    expect(extractSampleValues(rows, 0, 3)).toEqual(['MIT', 'Berkeley']);

    const { applications, skippedRows } = buildApplicationsFromTable(rows, mapping);
    expect(skippedRows).toBe(0);
    expect(applications).toHaveLength(2);
    expect(applications[0].universityName).toBe('MIT');
    expect(applications[0].programName).toBe('General');
    expect(applications[0].deadline).toBe('2026-12-01');
    expect(applications[0].notes).toBe('AI Lab');
  });
});

describe('parseJsonImport', () => {
  it('parses raw JSON arrays and versioned backup schemas even when programName is blank', () => {
    const rawArray = JSON.stringify([
      { id: 'u1', universityName: 'MIT', status: 'Not Started' },
    ]);
    const res1 = parseJsonImport(rawArray);
    expect(res1.applications).toHaveLength(1);
    expect(res1.applications[0].programName).toBe('General');
    expect(res1.applications[0].status).toBe(ApplicationStatus.NotStarted);

    const versioned = JSON.stringify({
      version: 3,
      lastUpdated: '2026-01-01T00:00:00Z',
      applications: [{ id: 'u2', universityName: 'Stanford', programName: 'CS PhD', status: 'Interview' }],
    });
    const res2 = parseJsonImport(versioned);
    expect(res2.applications).toHaveLength(1);
    expect(res2.applications[0].id).toBe('u2');
    expect(res2.applications[0].status).toBe(ApplicationStatus.Interview);
  });

  it('rejects presentation JSON exports with a clear recovery message', () => {
    const presentationJson = JSON.stringify([
      { 'University Name': 'MIT', 'Program Name': 'CS PhD', Status: 'Submitted' },
    ]);
    expect(() => parseJsonImport(presentationJson)).toThrow(PRESENTATION_JSON_ERROR);
  });
});

describe('duplicate detection and merge resolution', () => {
  const existing = buildApplicationsFromTable(
    [
      ['MIT', 'CS PhD', 'Not Started', 'Original note'],
      ['Stanford', 'EE PhD', 'In Progress', 'Keep me'],
    ],
    { 0: 'universityName', 1: 'programName', 2: 'status', 3: 'notes' }
  ).applications;

  // Give existing records stable IDs
  existing[0].id = 'existing-mit';
  existing[1].id = 'existing-stanford';

  it('detects duplicates by normalized universityName + programName and by id for JSON', () => {
    const incoming = buildApplicationsFromTable(
      [
        ['  mit ', 'cs   phd', 'Submitted', 'Updated note'],
        ['CMU', 'ML PhD', 'Pursuing', 'Brand new'],
      ],
      { 0: 'universityName', 1: 'programName', 2: 'status', 3: 'notes' }
    ).applications;

    const analysis = detectDuplicates(incoming, existing, false);
    expect(analysis.duplicateCount).toBe(1);
    expect(analysis.uniqueCount).toBe(1);
    expect(analysis.matchesByIndex.get(0)?.existingId).toBe('existing-mit');
    expect(analysis.matchesByIndex.get(0)?.reason).toBe('name');

    // JSON match by ID even if renamed
    const incomingById = [{ ...existing[1], universityName: 'Stanford University', status: ApplicationStatus.Accepted }];
    const idAnalysis = detectDuplicates(incomingById, existing, true);
    expect(idAnalysis.duplicateCount).toBe(1);
    expect(idAnalysis.matchesByIndex.get(0)?.reason).toBe('id');
  });

  it('respects skip, update, and keep strategies', () => {
    const incoming = buildApplicationsFromTable(
      [
        ['MIT', 'CS PhD', 'Submitted', 'Updated note'],
        ['CMU', 'ML PhD', 'Pursuing', 'Brand new'],
      ],
      { 0: 'universityName', 1: 'programName', 2: 'status', 3: 'notes' }
    ).applications;

    // Skip duplicates
    const skipped = resolveMergeApplications(existing, incoming, 'skip', false);
    expect(skipped.added).toBe(1);
    expect(skipped.skipped).toBe(1);
    expect(skipped.updated).toBe(0);
    expect(skipped.nextApplications).toHaveLength(3);
    expect(skipped.nextApplications.find(a => a.id === 'existing-mit')?.status).toBe(ApplicationStatus.NotStarted);

    // Update existing (preserving existing ID and unmapped fields)
    const existingWithLocation = existing.map((a, i) => (i === 0 ? { ...a, location: 'Cambridge, MA' } : a));
    const updated = resolveMergeApplications(
      existingWithLocation,
      incoming,
      'update',
      false,
      new Set(['universityName', 'programName', 'status', 'notes'])
    );
    expect(updated.added).toBe(1);
    expect(updated.updated).toBe(1);
    expect(updated.skipped).toBe(0);
    expect(updated.nextApplications).toHaveLength(3);
    const mitUpdated = updated.nextApplications.find(a => a.id === 'existing-mit');
    expect(mitUpdated?.status).toBe(ApplicationStatus.Submitted);
    expect(mitUpdated?.notes).toBe('Updated note');
    expect(mitUpdated?.location).toBe('Cambridge, MA');

    // Keep both
    const kept = resolveMergeApplications(existing, incoming, 'keep', false);
    expect(kept.added).toBe(2);
    expect(kept.skipped).toBe(0);
    expect(kept.updated).toBe(0);
    expect(kept.nextApplications).toHaveLength(4);
    const ids = new Set(kept.nextApplications.map(a => a.id));
    expect(ids.size).toBe(4);
  });
});
