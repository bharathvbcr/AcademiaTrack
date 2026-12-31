import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  RecommenderStatus,
  TestStatus,
} from '../types';
import { ensureApplicationDefaults } from './applicationDefaults';
import { migrateData } from './dataMigration';
import { getFieldLabel } from './exportFields';

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB

export const PRESENTATION_JSON_ERROR =
  'This file was exported as a presentation report and cannot be imported — please use a backup JSON file instead.';

export type Delimiter = ',' | '\t' | ';';

export type ImportMode = 'merge' | 'replace';

export type DuplicateStrategy = 'skip' | 'update' | 'keep';

export type ImportTargetField =
  | 'universityName'
  | 'programName'
  | 'programType'
  | 'department'
  | 'location'
  | 'status'
  | 'deadline'
  | 'preferredDeadline'
  | 'decisionDeadline'
  | 'admissionTerm'
  | 'admissionYear'
  | 'applicationFee'
  | 'feeWaiverStatus'
  | 'universityRanking'
  | 'departmentRanking'
  | 'isR1'
  | 'admissionChance'
  | 'tags'
  | 'portalLink'
  | 'notes'
  | 'cv'
  | 'statementOfPurpose'
  | 'transcripts'
  | 'lor1'
  | 'lor2'
  | 'lor3'
  | 'writingSample'
  | 'greStatus'
  | 'englishTestType'
  | 'englishTestStatus'
  | 'facultyContacts'
  | 'recommenders'
  | 'preferredFaculty';

export interface ImportFieldOption {
  id: ImportTargetField;
  label: string;
  category: string;
  required?: boolean;
}

export const IMPORTABLE_FIELDS: ImportFieldOption[] = [
  { id: 'universityName', label: getFieldLabel('universityName'), category: 'Basic', required: true },
  { id: 'programName', label: getFieldLabel('programName'), category: 'Basic' },
  { id: 'programType', label: getFieldLabel('programType'), category: 'Basic' },
  { id: 'department', label: getFieldLabel('department'), category: 'Basic' },
  { id: 'location', label: getFieldLabel('location'), category: 'Basic' },
  { id: 'status', label: getFieldLabel('status'), category: 'Basic' },
  { id: 'deadline', label: getFieldLabel('deadline'), category: 'Timeline' },
  { id: 'preferredDeadline', label: getFieldLabel('preferredDeadline'), category: 'Timeline' },
  { id: 'decisionDeadline', label: getFieldLabel('decisionDeadline'), category: 'Timeline' },
  { id: 'admissionTerm', label: getFieldLabel('admissionTerm'), category: 'Timeline' },
  { id: 'admissionYear', label: getFieldLabel('admissionYear'), category: 'Timeline' },
  { id: 'applicationFee', label: getFieldLabel('applicationFee'), category: 'Financial' },
  { id: 'feeWaiverStatus', label: getFieldLabel('feeWaiverStatus'), category: 'Financial' },
  { id: 'universityRanking', label: getFieldLabel('universityRanking'), category: 'Rankings' },
  { id: 'departmentRanking', label: getFieldLabel('departmentRanking'), category: 'Rankings' },
  { id: 'isR1', label: getFieldLabel('isR1'), category: 'Rankings' },
  { id: 'admissionChance', label: getFieldLabel('admissionChance'), category: 'Assessment' },
  { id: 'tags', label: getFieldLabel('tags'), category: 'Metadata' },
  { id: 'portalLink', label: getFieldLabel('portalLink'), category: 'Links' },
  { id: 'notes', label: getFieldLabel('notes'), category: 'Additional' },
  { id: 'cv', label: getFieldLabel('cv'), category: 'Documents' },
  { id: 'statementOfPurpose', label: getFieldLabel('statementOfPurpose'), category: 'Documents' },
  { id: 'transcripts', label: getFieldLabel('transcripts'), category: 'Documents' },
  { id: 'lor1', label: getFieldLabel('lor1'), category: 'Documents' },
  { id: 'lor2', label: getFieldLabel('lor2'), category: 'Documents' },
  { id: 'lor3', label: getFieldLabel('lor3'), category: 'Documents' },
  { id: 'writingSample', label: getFieldLabel('writingSample'), category: 'Documents' },
  { id: 'greStatus', label: getFieldLabel('greStatus'), category: 'Tests' },
  { id: 'englishTestType', label: getFieldLabel('englishTestType'), category: 'Tests' },
  { id: 'englishTestStatus', label: getFieldLabel('englishTestStatus'), category: 'Tests' },
  { id: 'facultyContacts', label: getFieldLabel('facultyContacts'), category: 'Contacts' },
  { id: 'recommenders', label: getFieldLabel('recommenders'), category: 'Contacts' },
  { id: 'preferredFaculty', label: getFieldLabel('preferredFaculty'), category: 'Contacts' },
];

export type ColumnMapping = Record<number, ImportTargetField | ''>;

export interface ParsedTable {
  delimiter: Delimiter;
  headers: string[];
  rows: string[][];
}

export interface DuplicateMatch {
  incomingIndex: number;
  existingId: string;
  reason: 'id' | 'name';
}

export interface DuplicateAnalysis {
  matchesByIndex: Map<number, DuplicateMatch>;
  duplicateCount: number;
  uniqueCount: number;
}

export interface MergeResolutionResult {
  nextApplications: Application[];
  added: number;
  updated: number;
  skipped: number;
}

const sanitizeImportedUrl = (url: string): string => {
  if (!url) return '';
  const trimmedUrl = url.trim();
  if (/^javascript:/i.test(trimmedUrl) || /^data:/i.test(trimmedUrl)) return '';
  if (
    trimmedUrl.startsWith('http://') ||
    trimmedUrl.startsWith('https://') ||
    trimmedUrl.startsWith('mailto:')
  ) {
    return trimmedUrl;
  }
  return `https://${trimmedUrl}`;
};

export const stripBom = (text: string): string =>
  text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

/**
 * Auto-detects the delimiter (comma, tab, or semicolon) by counting
 * unquoted separator occurrences across the first few logical rows.
 */
export const detectDelimiter = (rawText: string): Delimiter => {
  const text = stripBom(rawText);
  const candidates: Delimiter[] = [',', '\t', ';'];

  const sampleRows: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length && sampleRows.length < 10; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (current.trim().length > 0) {
        sampleRows.push(current);
      }
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0 && sampleRows.length < 10) {
    sampleRows.push(current);
  }

  if (sampleRows.length === 0) return ',';

  const countUnquoted = (line: string, delim: Delimiter): number => {
    let count = 0;
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (!quoted && ch === delim) {
        count++;
      }
    }
    return count;
  };

  let bestDelimiter: Delimiter = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleRows.map(line => countUnquoted(line, delim));
    const headerCount = counts[0] ?? 0;
    if (headerCount === 0) continue;

    // Prefer delimiters that appear consistently across rows
    const consistentRows = counts.filter(c => c === headerCount).length;
    const score = headerCount * 10 + consistentRows * 5;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
};

/**
 * Stateful RFC-4180 parser that strips UTF-8 BOM, preserves quoted newlines and
 * escaped double quotes (""), and supports comma, tab, or semicolon delimiters.
 */
export const parseDelimitedText = (rawText: string, explicitDelimiter?: Delimiter): ParsedTable => {
  const text = stripBom(rawText);
  const delimiter = explicitDelimiter ?? detectDelimiter(text);

  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"' && cell.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') {
          i++;
        }
        row.push(cell);
        cell = '';
        if (row.some(c => c.trim().length > 0)) {
          records.push(row);
        }
        row = [];
      } else {
        cell += ch;
      }
    }
  }

  // Push final cell/row if non-empty
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some(c => c.trim().length > 0)) {
      records.push(row);
    }
  }

  if (records.length === 0) {
    return { delimiter, headers: [], rows: [] };
  }

  const headers = records[0].map(h => h.trim());
  const rows = records.slice(1);

  return { delimiter, headers, rows };
};

const CANONICAL_STATUS_MAP: Record<string, ApplicationStatus> = Object.values(ApplicationStatus).reduce(
  (acc, value) => {
    acc[value.toLowerCase()] = value;
    return acc;
  },
  {} as Record<string, ApplicationStatus>
);

/**
 * Normalizes arbitrary status strings into one of the 11 ApplicationStatus enum values.
 * Crucially evaluates "not started" before "in progress" / "start".
 */
export const normalizeApplicationStatus = (raw: string | undefined | null): ApplicationStatus => {
  if (!raw || typeof raw !== 'string') {
    return ApplicationStatus.NotStarted;
  }

  const normalized = raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!normalized) {
    return ApplicationStatus.NotStarted;
  }

  // Exact canonical match first (covers all 11 enum values)
  if (CANONICAL_STATUS_MAP[normalized]) {
    return CANONICAL_STATUS_MAP[normalized];
  }

  // Check "not started" BEFORE "in progress" / "start"
  if (
    normalized.includes('not start') ||
    normalized === 'unstarted' ||
    normalized === 'todo' ||
    normalized === 'to do' ||
    normalized === 'planned' ||
    normalized === 'new'
  ) {
    return ApplicationStatus.NotStarted;
  }

  if (
    normalized.includes('skip') ||
    normalized === 'not applying' ||
    normalized === 'dropped'
  ) {
    return ApplicationStatus.Skipping;
  }

  if (
    normalized.includes('attend') ||
    normalized.includes('enroll') ||
    normalized.includes('commit') ||
    normalized.includes('matriculat')
  ) {
    return ApplicationStatus.Attending;
  }

  if (
    normalized.includes('withdraw') ||
    normalized.includes('cancel')
  ) {
    return ApplicationStatus.Withdrawn;
  }

  if (normalized.includes('wait')) {
    return ApplicationStatus.Waitlisted;
  }

  if (
    normalized.includes('reject') ||
    normalized.includes('deni') ||
    normalized.includes('declin')
  ) {
    return ApplicationStatus.Rejected;
  }

  if (
    normalized.includes('accept') ||
    normalized.includes('admit') ||
    normalized.includes('offer')
  ) {
    return ApplicationStatus.Accepted;
  }

  if (normalized.includes('interview')) {
    return ApplicationStatus.Interview;
  }

  if (
    normalized.includes('subm') ||
    normalized.includes('applied') ||
    normalized === 'sent' ||
    normalized === 'complete' ||
    normalized === 'completed' ||
    normalized === 'done'
  ) {
    return ApplicationStatus.Submitted;
  }

  if (
    normalized.includes('pursu') ||
    normalized.includes('research') ||
    normalized.includes('consider') ||
    normalized.includes('interest') ||
    normalized.includes('shortlist')
  ) {
    return ApplicationStatus.Pursuing;
  }

  if (
    normalized.includes('progress') ||
    normalized.includes('draft') ||
    normalized.includes('working') ||
    normalized.includes('wip') ||
    normalized.includes('applying') ||
    normalized.includes('start')
  ) {
    return ApplicationStatus.InProgress;
  }

  return ApplicationStatus.NotStarted;
};

const normalizeHeaderKey = (header: string): string =>
  header
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

// Exact label/alias lookup built from exportFields.ts + common spreadsheet headers
const EXACT_HEADER_ALIASES: Record<string, ImportTargetField> = {
  // Exact labels from exportFields.ts
  'university name': 'universityName',
  'program name': 'programName',
  'program type': 'programType',
  'department': 'department',
  'location': 'location',
  'status': 'status',
  'deadline': 'deadline',
  'preferred deadline': 'preferredDeadline',
  'decision deadline': 'decisionDeadline',
  'admission term': 'admissionTerm',
  'admission year': 'admissionYear',
  'application fee': 'applicationFee',
  'fee waiver status': 'feeWaiverStatus',
  'university ranking': 'universityRanking',
  'department ranking': 'departmentRanking',
  'is r1': 'isR1',
  'admission chance': 'admissionChance',
  'tags': 'tags',
  'portal link': 'portalLink',
  'notes': 'notes',
  'cv status': 'cv',
  'sop status': 'statementOfPurpose',
  'transcripts status': 'transcripts',
  'lor 1 status': 'lor1',
  'lor 2 status': 'lor2',
  'lor 3 status': 'lor3',
  'writing sample status': 'writingSample',
  'gre status': 'greStatus',
  'english test type': 'englishTestType',
  'english test status': 'englishTestStatus',
  'faculty contacts': 'facultyContacts',
  'recommenders': 'recommenders',
  'preferred faculty': 'preferredFaculty',

  // Canonical field IDs
  universityname: 'universityName',
  programname: 'programName',
  programtype: 'programType',
  preferreddeadline: 'preferredDeadline',
  decisiondeadline: 'decisionDeadline',
  admissionterm: 'admissionTerm',
  admissionyear: 'admissionYear',
  applicationfee: 'applicationFee',
  feewaiverstatus: 'feeWaiverStatus',
  universityranking: 'universityRanking',
  departmentranking: 'departmentRanking',
  isr1: 'isR1',
  admissionchance: 'admissionChance',
  portallink: 'portalLink',
  statementofpurpose: 'statementOfPurpose',
  writingsample: 'writingSample',
  grestatus: 'greStatus',
  englishtesttype: 'englishTestType',
  englishteststatus: 'englishTestStatus',
  facultycontacts: 'facultyContacts',
  preferredfaculty: 'preferredFaculty',

  // Common spreadsheet / Notion / Airtable aliases
  'university': 'universityName',
  'school': 'universityName',
  'school name': 'universityName',
  'institution': 'universityName',
  'college': 'universityName',
  'uni': 'universityName',
  'name': 'universityName',
  'program': 'programName',
  'major': 'programName',
  'track': 'programName',
  'course': 'programName',
  'field of study': 'programName',
  'degree': 'programType',
  'degree type': 'programType',
  'dept': 'department',
  'city': 'location',
  'city/state': 'location',
  'country': 'location',
  'state': 'status',
  'stage': 'status',
  'application status': 'status',
  'due': 'deadline',
  'due date': 'deadline',
  'application deadline': 'deadline',
  'priority deadline': 'preferredDeadline',
  'early deadline': 'preferredDeadline',
  'offer deadline': 'decisionDeadline',
  'term': 'admissionTerm',
  'semester': 'admissionTerm',
  'intake': 'admissionTerm',
  'year': 'admissionYear',
  'fee': 'applicationFee',
  'cost': 'applicationFee',
  'fee waiver': 'feeWaiverStatus',
  'waiver': 'feeWaiverStatus',
  'rank': 'universityRanking',
  'ranking': 'universityRanking',
  'dept rank': 'departmentRanking',
  'dept ranking': 'departmentRanking',
  'r1': 'isR1',
  'chance': 'admissionChance',
  'probability': 'admissionChance',
  'tag': 'tags',
  'labels': 'tags',
  'label': 'tags',
  'category': 'tags',
  'portal': 'portalLink',
  'link': 'portalLink',
  'url': 'portalLink',
  'website': 'portalLink',
  'application url': 'portalLink',
  'note': 'notes',
  'research notes': 'notes',
  'comments': 'notes',
  'comment': 'notes',
  'memo': 'notes',
  'description': 'notes',
  'cv': 'cv',
  'resume': 'cv',
  'sop': 'statementOfPurpose',
  'statement of purpose': 'statementOfPurpose',
  'transcript': 'transcripts',
  'transcripts': 'transcripts',
  'lor 1': 'lor1',
  'lor1': 'lor1',
  'lor 2': 'lor2',
  'lor2': 'lor2',
  'lor 3': 'lor3',
  'lor3': 'lor3',
  'writing sample': 'writingSample',
  'gre': 'greStatus',
  'toefl/ielts': 'englishTestType',
  'english test': 'englishTestType',
  'faculty': 'facultyContacts',
  'professors': 'facultyContacts',
  'pi': 'preferredFaculty',
  'advisor': 'preferredFaculty',
  'advisors': 'preferredFaculty',
  'referees': 'recommenders',
};

/**
 * Auto-suggests target Application fields for each column header without
 * double-assigning the same target field.
 */
export const suggestColumnMapping = (headers: string[]): ColumnMapping => {
  const mapping: ColumnMapping = {};
  const usedTargets = new Set<ImportTargetField>();

  const assign = (colIndex: number, target: ImportTargetField): boolean => {
    if (usedTargets.has(target)) return false;
    mapping[colIndex] = target;
    usedTargets.add(target);
    return true;
  };

  // Pass 1: exact alias / exportFields label match
  headers.forEach((rawHeader, index) => {
    const key = normalizeHeaderKey(rawHeader);
    const exact = EXACT_HEADER_ALIASES[key];
    if (exact) {
      assign(index, exact);
    }
  });

  // Pass 2: fuzzy substring fallback for unmapped columns
  headers.forEach((rawHeader, index) => {
    if (mapping[index]) return;
    const key = normalizeHeaderKey(rawHeader);
    if (!key) {
      mapping[index] = '';
      return;
    }

    if (key.includes('university') || key.includes('school') || key.includes('institution')) {
      assign(index, 'universityName');
    } else if (key.includes('program') && key.includes('type')) {
      assign(index, 'programType');
    } else if (key.includes('program') || key.includes('degree') || key.includes('major')) {
      assign(index, 'programName');
    } else if (key.includes('deadline') || key.includes('due')) {
      if (key.includes('prefer') || key.includes('early') || key.includes('priority')) {
        assign(index, 'preferredDeadline');
      } else if (key.includes('decision') || key.includes('offer')) {
        assign(index, 'decisionDeadline');
      } else {
        assign(index, 'deadline');
      }
    } else if (key.includes('waiver')) {
      assign(index, 'feeWaiverStatus');
    } else if (key.includes('fee') || key.includes('cost')) {
      assign(index, 'applicationFee');
    } else if (key.includes('portal') || key.includes('link') || key.includes('url')) {
      assign(index, 'portalLink');
    } else if (key.includes('note') || key.includes('comment') || key.includes('memo')) {
      assign(index, 'notes');
    } else if (key.includes('depart') || key.includes('dept')) {
      assign(index, 'department');
    } else if (key.includes('locat') || key.includes('city')) {
      assign(index, 'location');
    } else if (key.includes('tag') || key.includes('label')) {
      assign(index, 'tags');
    } else if (key.includes('status') && !key.includes('cv') && !key.includes('sop') && !key.includes('lor') && !key.includes('gre') && !key.includes('english') && !key.includes('transcript')) {
      assign(index, 'status');
    } else {
      mapping[index] = '';
    }
  });

  // Ensure every column has an explicit key
  headers.forEach((_, index) => {
    if (mapping[index] === undefined) {
      mapping[index] = '';
    }
  });

  return mapping;
};

/**
 * Collects up to `limit` non-empty sample cell values for a given column index.
 */
export const extractSampleValues = (rows: string[][], columnIndex: number, limit = 3): string[] => {
  const samples: string[] = [];
  for (const row of rows) {
    const val = row[columnIndex]?.trim();
    if (val) {
      samples.push(val);
      if (samples.length >= limit) break;
    }
  }
  return samples;
};

const parseBooleanCell = (value: string): boolean => {
  const lower = value.trim().toLowerCase();
  return lower === 'yes' || lower === 'true' || lower === '1' || lower === 'y' || lower === 'r1';
};

const parseAdmissionTerm = (value: string): 'Spring' | 'Fall' | 'Summer' | null => {
  const lower = value.trim().toLowerCase();
  if (lower.includes('fall') || lower.includes('autumn')) return 'Fall';
  if (lower.includes('spring')) return 'Spring';
  if (lower.includes('summer')) return 'Summer';
  return null;
};

const applyFieldToApplication = (
  app: Record<string, unknown>,
  field: ImportTargetField,
  rawValue: string
): void => {
  const trimmed = rawValue.trim();
  if (!trimmed) return;

  const docs = app.documents as Application['documents'];

  switch (field) {
    case 'universityName':
      app.universityName = trimmed;
      break;
    case 'programName':
      app.programName = trimmed;
      break;
    case 'programType':
      app.programType = trimmed as ProgramType;
      break;
    case 'department':
      app.department = trimmed;
      break;
    case 'location':
      app.location = trimmed;
      break;
    case 'status':
      app.status = normalizeApplicationStatus(trimmed);
      break;
    case 'deadline':
      app.deadline = trimmed;
      break;
    case 'preferredDeadline':
      app.preferredDeadline = trimmed;
      break;
    case 'decisionDeadline':
      app.decisionDeadline = trimmed;
      break;
    case 'admissionTerm':
      app.admissionTerm = parseAdmissionTerm(trimmed);
      break;
    case 'admissionYear':
      app.admissionYear = trimmed;
      break;
    case 'applicationFee': {
      const parsed = parseFloat(trimmed.replace(/[^0-9.]/g, ''));
      app.applicationFee = Number.isFinite(parsed) ? parsed : 0;
      break;
    }
    case 'feeWaiverStatus':
      app.feeWaiverStatus = trimmed as ApplicationFeeWaiverStatus;
      break;
    case 'universityRanking':
      app.universityRanking = trimmed;
      break;
    case 'departmentRanking':
      app.departmentRanking = trimmed;
      break;
    case 'isR1':
      app.isR1 = parseBooleanCell(trimmed);
      break;
    case 'admissionChance': {
      const num = parseFloat(trimmed.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(num)) {
        app.admissionChance = Math.max(0, Math.min(100, Math.round(num)));
      }
      break;
    }
    case 'tags':
      app.tags = trimmed
        .split(/[,;]/)
        .map(t => t.trim())
        .filter(Boolean);
      break;
    case 'portalLink':
      app.portalLink = sanitizeImportedUrl(trimmed);
      break;
    case 'notes':
      // Preserve exact multiline formatting inside notes
      app.notes = rawValue.trim();
      break;
    case 'cv':
    case 'statementOfPurpose':
    case 'transcripts':
    case 'lor1':
    case 'lor2':
    case 'lor3':
    case 'writingSample':
      docs[field] = {
        ...docs[field],
        status: trimmed as DocumentStatus,
      };
      break;
    case 'greStatus':
      app.gre = {
        ...((app.gre as Application['gre']) || {}),
        status: trimmed as TestStatus,
      };
      break;
    case 'englishTestType':
      app.englishTest = {
        ...((app.englishTest as Application['englishTest']) || { status: TestStatus.NotApplicable }),
        type: trimmed,
      };
      break;
    case 'englishTestStatus':
      app.englishTest = {
        ...((app.englishTest as Application['englishTest']) || { type: 'Not Required' }),
        status: trimmed as TestStatus,
      };
      break;
    case 'facultyContacts': {
      const names = trimmed.split(/[;,]/).map(n => n.trim()).filter(Boolean);
      app.facultyContacts = names.map((name, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        website: '',
        email: '',
        researchArea: '',
        contactStatus: FacultyContactStatus.NotContacted,
        contactDate: null,
        interviewDate: null,
      }));
      break;
    }
    case 'recommenders': {
      const names = trimmed.split(/[;,]/).map(n => n.trim()).filter(Boolean);
      app.recommenders = names.map((name, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        title: '',
        email: '',
        relationship: '',
        status: RecommenderStatus.NotStarted,
        dateRequested: null,
        dateSubmitted: null,
        notes: '',
      }));
      break;
    }
    case 'preferredFaculty':
      app.preferredFaculty = trimmed;
      break;
  }
};

/**
 * Converts parsed delimited rows + column mapping into normalized Applications.
 * Rows with a universityName are accepted even when programName is blank.
 */
export const buildApplicationsFromTable = (
  rows: string[][],
  mapping: ColumnMapping
): { applications: Application[]; skippedRows: number } => {
  const applications: Application[] = [];
  let skippedRows = 0;

  for (const row of rows) {
    const draft: Record<string, unknown> = {
      id: crypto.randomUUID(),
      universityName: '',
      programName: '',
      programType: ProgramType.PhD,
      status: ApplicationStatus.NotStarted,
      applicationFee: 0,
      feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
      isR1: false,
      documents: {
        cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
        lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      },
      gre: { status: TestStatus.NotApplicable },
      englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
      facultyContacts: [],
      reminders: [],
    };

    Object.entries(mapping).forEach(([indexStr, targetField]) => {
      if (!targetField) return;
      const colIdx = Number(indexStr);
      const rawValue = row[colIdx];
      if (rawValue === undefined || rawValue.trim() === '') return;
      applyFieldToApplication(draft, targetField, rawValue);
    });

    if (typeof draft.universityName === 'string' && draft.universityName.trim().length > 0) {
      applications.push(ensureApplicationDefaults(draft as unknown as Application));
    } else {
      skippedRows++;
    }
  }

  return { applications, skippedRows };
};

/**
 * Parses JSON backup files (raw array or versioned DataSchema), rejecting
 * presentation exports with a clear recovery message.
 */
export const parseJsonImport = (
  rawText: string
): { applications: Application[]; skippedRows: number } => {
  const cleaned = stripBom(rawText).trim();
  if (!cleaned) {
    throw new Error('File is empty');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Invalid JSON format. Please check that the file is valid JSON.');
  }

  let rawItems: unknown[];

  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { applications?: unknown }).applications)
  ) {
    const migrated = migrateData(parsed);
    rawItems = migrated.applications;
  } else {
    throw new Error('File must contain an array of applications');
  }

  if (rawItems.length === 0) {
    throw new Error('File contains no applications');
  }

  const firstItem = rawItems[0];
  if (firstItem && typeof firstItem === 'object' && 'University Name' in firstItem) {
    throw new Error(PRESENTATION_JSON_ERROR);
  }

  const applications: Application[] = [];
  let skippedRows = 0;

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      skippedRows++;
      continue;
    }

    const record = item as Record<string, unknown>;
    const rawUni =
      typeof record.universityName === 'string'
        ? record.universityName
        : typeof record.university === 'string'
          ? record.university
          : '';

    if (!rawUni.trim()) {
      skippedRows++;
      continue;
    }

    const rawProgram =
      typeof record.programName === 'string'
        ? record.programName
        : typeof record.program === 'string'
          ? record.program
          : '';

    const normalizedStatus =
      typeof record.status === 'string'
        ? normalizeApplicationStatus(record.status)
        : ApplicationStatus.NotStarted;

    const normalized = ensureApplicationDefaults({
      ...(record as unknown as Application),
      id: typeof record.id === 'string' && record.id.trim() ? record.id.trim() : crypto.randomUUID(),
      universityName: rawUni.trim(),
      programName: rawProgram.trim(),
      status: normalizedStatus,
    });

    applications.push(normalized);
  }

  if (applications.length === 0) {
    throw new Error('No valid applications found. Every row must include a university name.');
  }

  return { applications, skippedRows };
};

export const normalizeIdentityPart = (value: string | undefined | null): string =>
  (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export const buildNameKey = (universityName: string, programName: string): string =>
  `${normalizeIdentityPart(universityName)}||${normalizeIdentityPart(programName)}`;

/**
 * Detects duplicate rows against existing applications by normalized
 * (universityName, programName), and also by `id` when `matchById` is true (JSON backups).
 */
export const detectDuplicates = (
  incoming: Application[],
  existing: Application[],
  matchById = false
): DuplicateAnalysis => {
  const existingById = new Map<string, Application>();
  const existingByName = new Map<string, Application>();

  for (const app of existing) {
    if (app.id) {
      existingById.set(app.id, app);
    }
    const key = buildNameKey(app.universityName, app.programName);
    if (!existingByName.has(key)) {
      existingByName.set(key, app);
    }
  }

  const matchesByIndex = new Map<number, DuplicateMatch>();

  incoming.forEach((app, index) => {
    if (matchById && app.id && existingById.has(app.id)) {
      matchesByIndex.set(index, {
        incomingIndex: index,
        existingId: app.id,
        reason: 'id',
      });
      return;
    }

    const nameKey = buildNameKey(app.universityName, app.programName);
    const matched = existingByName.get(nameKey);
    if (matched) {
      matchesByIndex.set(index, {
        incomingIndex: index,
        existingId: matched.id,
        reason: 'name',
      });
    }
  });

  const duplicateCount = matchesByIndex.size;
  return {
    matchesByIndex,
    duplicateCount,
    uniqueCount: incoming.length - duplicateCount,
  };
};

const mergeMappedFields = (
  existing: Application,
  incoming: Application,
  mappedFields?: Set<ImportTargetField>
): Application => {
  if (!mappedFields || mappedFields.size === 0) {
    return ensureApplicationDefaults({
      ...incoming,
      id: existing.id,
    });
  }

  const updated: Application = {
    ...existing,
    documents: { ...existing.documents },
    gre: { ...existing.gre },
    englishTest: { ...existing.englishTest },
  };

  mappedFields.forEach(field => {
    switch (field) {
      case 'universityName':
        updated.universityName = incoming.universityName;
        break;
      case 'programName':
        updated.programName = incoming.programName;
        break;
      case 'programType':
        updated.programType = incoming.programType;
        break;
      case 'department':
        updated.department = incoming.department;
        break;
      case 'location':
        updated.location = incoming.location;
        break;
      case 'status':
        updated.status = incoming.status;
        break;
      case 'deadline':
        updated.deadline = incoming.deadline;
        break;
      case 'preferredDeadline':
        updated.preferredDeadline = incoming.preferredDeadline;
        break;
      case 'decisionDeadline':
        updated.decisionDeadline = incoming.decisionDeadline;
        break;
      case 'admissionTerm':
        updated.admissionTerm = incoming.admissionTerm;
        break;
      case 'admissionYear':
        updated.admissionYear = incoming.admissionYear;
        break;
      case 'applicationFee':
        updated.applicationFee = incoming.applicationFee;
        break;
      case 'feeWaiverStatus':
        updated.feeWaiverStatus = incoming.feeWaiverStatus;
        break;
      case 'universityRanking':
        updated.universityRanking = incoming.universityRanking;
        break;
      case 'departmentRanking':
        updated.departmentRanking = incoming.departmentRanking;
        break;
      case 'isR1':
        updated.isR1 = incoming.isR1;
        break;
      case 'admissionChance':
        updated.admissionChance = incoming.admissionChance;
        break;
      case 'tags':
        updated.tags = incoming.tags;
        break;
      case 'portalLink':
        updated.portalLink = incoming.portalLink;
        break;
      case 'notes':
        updated.notes = incoming.notes;
        break;
      case 'cv':
      case 'statementOfPurpose':
      case 'transcripts':
      case 'lor1':
      case 'lor2':
      case 'lor3':
      case 'writingSample':
        updated.documents[field] = {
          ...existing.documents[field],
          status: incoming.documents[field].status,
        };
        break;
      case 'greStatus':
        updated.gre = { ...existing.gre, status: incoming.gre.status };
        break;
      case 'englishTestType':
        updated.englishTest = { ...updated.englishTest, type: incoming.englishTest.type };
        break;
      case 'englishTestStatus':
        updated.englishTest = { ...updated.englishTest, status: incoming.englishTest.status };
        break;
      case 'facultyContacts':
        updated.facultyContacts = incoming.facultyContacts;
        break;
      case 'recommenders':
        updated.recommenders = incoming.recommenders;
        break;
      case 'preferredFaculty':
        updated.preferredFaculty = incoming.preferredFaculty;
        break;
    }
  });

  return ensureApplicationDefaults(updated);
};

/**
 * Resolves merging incoming applications into existing applications according to
 * the selected duplicate strategy ('skip', 'update', or 'keep').
 */
export const resolveMergeApplications = (
  existing: Application[],
  incoming: Application[],
  strategy: DuplicateStrategy,
  matchById = false,
  mappedFields?: Set<ImportTargetField>
): MergeResolutionResult => {
  const analysis = detectDuplicates(incoming, existing, matchById);
  const next = [...existing];
  const existingIds = new Set(existing.map(a => a.id));
  const indexById = new Map(existing.map((a, i) => [a.id, i]));

  let added = 0;
  let updated = 0;
  let skipped = 0;

  incoming.forEach((rawApp, idx) => {
    const normalized = ensureApplicationDefaults({
      ...rawApp,
      id: rawApp.id || crypto.randomUUID(),
    });
    const match = analysis.matchesByIndex.get(idx);

    if (!match) {
      const finalId = existingIds.has(normalized.id) ? crypto.randomUUID() : normalized.id;
      existingIds.add(finalId);
      next.push({ ...normalized, id: finalId });
      added++;
      return;
    }

    if (strategy === 'skip') {
      skipped++;
      return;
    }

    if (strategy === 'update') {
      const targetIndex = indexById.get(match.existingId);
      if (targetIndex !== undefined) {
        next[targetIndex] = mergeMappedFields(next[targetIndex], normalized, mappedFields);
        updated++;
      } else {
        const finalId = existingIds.has(normalized.id) ? crypto.randomUUID() : normalized.id;
        existingIds.add(finalId);
        next.push({ ...normalized, id: finalId });
        added++;
      }
      return;
    }

    // strategy === 'keep': append with a guaranteed unique id
    const uniqueId = existingIds.has(normalized.id) ? crypto.randomUUID() : normalized.id;
    existingIds.add(uniqueId);
    next.push({ ...normalized, id: uniqueId });
    added++;
  });

  return { nextApplications: next, added, updated, skipped };
};
