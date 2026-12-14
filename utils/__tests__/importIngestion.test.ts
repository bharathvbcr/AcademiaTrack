import { beforeEach, describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import {
  applyMappingPreset,
  autoMapHeaders,
  buildErrorReportCSV,
  buildImportCommitPlan,
  deleteMappingPreset,
  detectDuplicates,
  loadMappingPresets,
  loadSpreadsheetWorkbook,
  mapRowsToApplicationsAsync,
  MAX_IMPORT_FILE_BYTES,
  parseJsonBackup,
  saveMappingPreset,
  validateImportFile,
} from '../importIngestion';
import { ensureApplicationDefaults } from '../applicationDefaults';
import { Application, ApplicationStatus, ProgramType } from '../../types';

/**
 * Builds a minimal, valid multi-sheet ECMA-376 `.xlsx` ArrayBuffer in memory.
 */
function createTestXlsxBuffer(sheets: { name: string; rows: string[][] }[]): ArrayBuffer {
  const xmlEscape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const colLetter = (idx: number) => {
    let n = idx + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };

  const files: Record<string, Uint8Array> = {};

  const sheetOverrides = sheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheetOverrides}
</Types>`
  );

  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const sheetTags = sheets
    .map(
      (s, idx) =>
        `<sheet name="${xmlEscape(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');

  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetTags}</sheets>
</workbook>`
  );

  const wbRels = sheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');

  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`
  );

  sheets.forEach((s, idx) => {
    const rowsXml = s.rows
      .map((row, rIdx) => {
        const cellsXml = row
          .map(
            (val, cIdx) =>
              `<c r="${colLetter(cIdx)}${rIdx + 1}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`
          )
          .join('');
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join('');

    files[`xl/worksheets/sheet${idx + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml}</sheetData>
</worksheet>`
    );
  });

  const zipped = zipSync(files);
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}

const makeExistingApp = (overrides: Partial<Application> = {}): Application =>
  ensureApplicationDefaults({
    id: 'existing-1',
    universityName: 'MIT',
    programName: 'Computer Science',
    programType: ProgramType.PhD,
    status: ApplicationStatus.InProgress,
    notes: 'Existing detailed notes',
    ...overrides,
  } as Application);

describe('importIngestion', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('validateImportFile', () => {
    it('accepts .xlsx, .xls, .csv, .tsv, and .json within 10 MB', () => {
      for (const name of ['a.xlsx', 'b.xls', 'c.csv', 'd.tsv', 'e.json']) {
        expect(validateImportFile({ name, size: 1024 }).valid).toBe(true);
      }
    });

    it('rejects macro-enabled .xlsm files for security', () => {
      const res = validateImportFile({ name: 'tracker.xlsm', size: 2048 });
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/macro-enabled/i);
    });

    it('rejects files larger than 10 MB', () => {
      const res = validateImportFile({ name: 'huge.xlsx', size: MAX_IMPORT_FILE_BYTES + 1 });
      expect(res.valid).toBe(false);
      expect(res.error).toMatch(/10 MB/i);
    });
  });

  describe('multi-sheet Excel workbook loading', () => {
    it('decodes multi-sheet .xlsx workbooks and maps selected sheet rows accurately', async () => {
      const buffer = createTestXlsxBuffer([
        {
          name: 'Summary',
          rows: [['Metric', 'Value'], ['Total', '2']],
        },
        {
          name: 'Fall 2027 Tracker',
          rows: [
            ['University Name', 'Program Name', 'Status', 'Notes'],
            ['MIT', 'EECS', 'Interview', 'Scheduled with Prof. Lee'],
            ['Stanford University', 'CS', 'Not Started', 'Drafting SOP'],
          ],
        },
      ]);

      const sheets = await loadSpreadsheetWorkbook(buffer, 'grad-tracker.xlsx');
      expect(sheets.map(s => s.name)).toEqual(['Summary', 'Fall 2027 Tracker']);

      const tracker = sheets[1];
      const [headers, ...body] = tracker.rows;
      const mapping = autoMapHeaders(headers);
      const { valid, skipped } = await mapRowsToApplicationsAsync(body, mapping);

      expect(skipped).toHaveLength(0);
      expect(valid).toHaveLength(2);
      expect(valid[0].application.universityName).toBe('MIT');
      expect(valid[0].application.status).toBe(ApplicationStatus.Interview);
      expect(valid[1].application.status).toBe(ApplicationStatus.NotStarted);
    });

    it('decodes SpreadsheetML XML .xls workbooks with multiple sheets', async () => {
      const xmlXls = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Apps">
    <Table>
      <Row>
        <Cell><Data ss:Type="String">University Name</Data></Cell>
        <Cell><Data ss:Type="String">Program Name</Data></Cell>
        <Cell><Data ss:Type="String">Status</Data></Cell>
      </Row>
      <Row>
        <Cell><Data ss:Type="String">Oxford</Data></Cell>
        <Cell><Data ss:Type="String">DPhil CS</Data></Cell>
        <Cell><Data ss:Type="String">Submitted</Data></Cell>
      </Row>
    </Table>
  </Worksheet>
</Workbook>`;
      const buffer = new TextEncoder().encode(xmlXls).buffer;
      const sheets = await loadSpreadsheetWorkbook(buffer, 'legacy.xls');

      expect(sheets).toHaveLength(1);
      expect(sheets[0].name).toBe('Apps');
      expect(sheets[0].rows[1]).toEqual(['Oxford', 'DPhil CS', 'Submitted']);
    });
  });

  describe('versioned JSON backup migration', () => {
    it('migrates version 1 DataSchema backups via migrateData without dropping records', () => {
      const backupV1 = JSON.stringify({
        version: 1,
        lastUpdated: '2026-01-01T00:00:00.000Z',
        applications: [
          {
            id: 'backup-1',
            universityName: 'Berkeley',
            programName: 'EECS',
            status: 'Waitlisted',
          },
        ],
      });

      const result = parseJsonBackup(backupV1);
      expect(result.detectedVersion).toBe(1);
      expect(result.skipped).toHaveLength(0);
      expect(result.valid).toHaveLength(1);
      expect(result.valid[0].application.id).toBe('backup-1');
      expect(result.valid[0].application.status).toBe(ApplicationStatus.Waitlisted);
      expect(result.valid[0].application.isPinned).toBe(false);
    });

    it('rejects presentation report JSON exports with a clear error', () => {
      const presentationJson = JSON.stringify([
        { 'University Name': 'MIT', 'Program Name': 'CS' },
      ]);
      expect(() => parseJsonBackup(presentationJson)).toThrow(/presentation report/i);
    });
  });

  describe('duplicate detection and per-row conflict resolution', () => {
    it('supports Skip, Overwrite Existing (preserving unmapped fields), and Keep Both', async () => {
      const existing = [
        makeExistingApp({ id: 'ex-1', universityName: 'MIT', programName: 'CS', notes: 'Keep my notes' }),
        makeExistingApp({ id: 'ex-2', universityName: 'Stanford', programName: 'EE' }),
        makeExistingApp({ id: 'ex-3', universityName: 'CMU', programName: 'Robotics' }),
      ];

      const headers = ['University Name', 'Program Name', 'Status'];
      const mapping = autoMapHeaders(headers);
      const { valid } = await mapRowsToApplicationsAsync(
        [
          ['MIT', 'CS', 'Accepted'],
          ['Stanford', 'EE', 'Rejected'],
          ['CMU', 'Robotics', 'Interview'],
          ['Cornell', 'CS', 'Not Started'],
        ],
        mapping
      );

      const detected = detectDuplicates(valid, existing);
      expect(detected[0].duplicateOf?.id).toBe('ex-1');
      expect(detected[1].duplicateOf?.id).toBe('ex-2');
      expect(detected[2].duplicateOf?.id).toBe('ex-3');
      expect(detected[3].duplicateOf).toBeUndefined();

      detected[0].resolution = 'overwrite';
      detected[1].resolution = 'skip';
      detected[2].resolution = 'keep_both';

      const plan = buildImportCommitPlan(detected, 'merge');
      expect(plan.toUpdate).toHaveLength(1);
      expect(plan.toUpdate[0].id).toBe('ex-1');
      expect(plan.toUpdate[0].status).toBe(ApplicationStatus.Accepted);
      // Unmapped field "notes" is preserved on overwrite!
      expect(plan.toUpdate[0].notes).toBe('Keep my notes');

      expect(plan.toInsert).toHaveLength(2); // CMU (keep_both) + Cornell (new)
      expect(plan.toInsert[0].id).not.toBe('ex-3');
      expect(plan.skippedCount).toBe(1); // Stanford skipped
    });
  });

  describe('mapping presets and CSV error report', () => {
    it('saves, loads, applies, and deletes column mapping presets in localStorage', () => {
      const headers = ['School Col', 'Track Col', 'Stage'];
      const customMapping = { 0: 'universityName', 1: 'programName', 2: 'status' } as const;

      const saved = saveMappingPreset('My Sheet Template', headers, { ...customMapping });
      expect(saved).toHaveLength(1);
      expect(loadMappingPresets()).toHaveLength(1);

      const applied = applyMappingPreset(['Stage', 'School Col', 'Unused'], saved[0]);
      expect(applied).toEqual({ 0: 'status', 1: 'universityName', 2: '' });

      const afterDelete = deleteMappingPreset(saved[0].id);
      expect(afterDelete).toHaveLength(0);
    });

    it('exports skipped and invalid rows as RFC 4180 CSV error report', () => {
      const csv = buildErrorReportCSV([
        { rowNumber: 3, severity: 'error', reason: 'Missing required University Name', rawData: ',CS,Submitted' },
        { rowNumber: 5, severity: 'warning', reason: 'Skipped duplicate of "MIT — CS"', rawData: 'MIT,CS' },
      ]);
      expect(csv).toContain('Row Number,Severity,Reason,Raw Data');
      expect(csv).toContain('3,error,Missing required University Name,",CS,Submitted"');
      expect(csv).toContain('5,warning,"Skipped duplicate of ""MIT — CS""","MIT,CS"');
    });
  });
});
