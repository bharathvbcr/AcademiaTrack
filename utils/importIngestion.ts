import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContact,
  FacultyContactStatus,
  ProgramType,
  Recommender,
  RecommenderStatus,
  TestStatus,
} from '../types';
import { ensureApplicationDefaults } from './applicationDefaults';
import { readJsonFromStorage, writeJsonToStorage } from './browserStorage';
import { detectDataVersion, migrateData } from './dataMigration';
import { sanitizeURL } from '../utils';
import type { ParsedWorkbookSheet } from './xlsParser';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const SUPPORTED_IMPORT_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.tsv', '.json'] as const;
export type SupportedImportExtension = (typeof SUPPORTED_IMPORT_EXTENSIONS)[number];

export type ImportFieldId =
  | 'id'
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
  id: ImportFieldId;
  label: string;
  group: 'Core' | 'Timeline & Fees' | 'Rankings & Meta' | 'Documents' | 'Tests' | 'People';
  required?: boolean;
}

export const IMPORT_FIELD_OPTIONS: ImportFieldOption[] = [
  { id: 'universityName', label: 'University Name', group: 'Core', required: true },
  { id: 'programName', label: 'Program Name', group: 'Core' },
  { id: 'programType', label: 'Program Type', group: 'Core' },
  { id: 'department', label: 'Department', group: 'Core' },
  { id: 'location', label: 'Location', group: 'Core' },
  { id: 'status', label: 'Status', group: 'Core' },
  { id: 'portalLink', label: 'Portal Link', group: 'Core' },
  { id: 'notes', label: 'Notes', group: 'Core' },
  { id: 'id', label: 'Record ID', group: 'Core' },

  { id: 'deadline', label: 'Deadline', group: 'Timeline & Fees' },
  { id: 'preferredDeadline', label: 'Preferred Deadline', group: 'Timeline & Fees' },
  { id: 'decisionDeadline', label: 'Decision Deadline', group: 'Timeline & Fees' },
  { id: 'admissionTerm', label: 'Admission Term', group: 'Timeline & Fees' },
  { id: 'admissionYear', label: 'Admission Year', group: 'Timeline & Fees' },
  { id: 'applicationFee', label: 'Application Fee', group: 'Timeline & Fees' },
  { id: 'feeWaiverStatus', label: 'Fee Waiver Status', group: 'Timeline & Fees' },

  { id: 'universityRanking', label: 'University Ranking', group: 'Rankings & Meta' },
  { id: 'departmentRanking', label: 'Department Ranking', group: 'Rankings & Meta' },
  { id: 'isR1', label: 'Is R1', group: 'Rankings & Meta' },
  { id: 'admissionChance', label: 'Admission Chance', group: 'Rankings & Meta' },
  { id: 'tags', label: 'Tags', group: 'Rankings & Meta' },

  { id: 'cv', label: 'CV Status', group: 'Documents' },
  { id: 'statementOfPurpose', label: 'SOP Status', group: 'Documents' },
  { id: 'transcripts', label: 'Transcripts Status', group: 'Documents' },
  { id: 'lor1', label: 'LOR 1 Status', group: 'Documents' },
  { id: 'lor2', label: 'LOR 2 Status', group: 'Documents' },
  { id: 'lor3', label: 'LOR 3 Status', group: 'Documents' },
  { id: 'writingSample', label: 'Writing Sample Status', group: 'Documents' },

  { id: 'greStatus', label: 'GRE Status', group: 'Tests' },
  { id: 'englishTestType', label: 'English Test Type', group: 'Tests' },
  { id: 'englishTestStatus', label: 'English Test Status', group: 'Tests' },

  { id: 'facultyContacts', label: 'Faculty Contacts', group: 'People' },
  { id: 'recommenders', label: 'Recommenders', group: 'People' },
  { id: 'preferredFaculty', label: 'Preferred Faculty', group: 'People' },
];

export type ColumnMapping = Record<number, ImportFieldId | ''>;

export interface ColumnMappingPreset {
  id: string;
  name: string;
  /** Maps normalized lowercase source header -> ImportFieldId */
  headerMap: Record<string, ImportFieldId>;
  createdAt: string;
}

export interface ImportErrorRow {
  rowNumber: number;
  severity: 'error' | 'warning';
  reason: string;
  rawData: string;
}

export type DuplicateResolution = 'skip' | 'overwrite' | 'keep_both';
export type ImportMode = 'merge' | 'replace';

export interface MappedImportRow {
  rowNumber: number;
  application: Application;
  mappedFields: ImportFieldId[];
  warnings: string[];
  rawData: string;
}

export interface ReviewImportRow extends MappedImportRow {
  duplicateOf?: Application;
  duplicateReason?: 'id' | 'university_program';
  resolution: DuplicateResolution;
}

export interface ImportFileValidation {
  valid: boolean;
  extension?: SupportedImportExtension;
  error?: string;
}

const MAPPING_PRESETS_STORAGE_KEY = 'academia-track-import-mapping-presets';

export function getFileExtension(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  return dotIdx === -1 ? '' : lower.slice(dotIdx);
}

/**
 * Enforces the 10 MB file size cap, rejects macro-enabled `.xlsm` files,
 * and ensures the file extension is supported.
 */
export function validateImportFile(file: { name: string; size: number }): ImportFileValidation {
  const ext = getFileExtension(file.name);

  if (ext === '.xlsm' || ext === '.xlsb') {
    return {
      valid: false,
      error: `Macro-enabled Excel files (${ext}) are rejected for security reasons. Please save your workbook as .xlsx or .csv and try again.`,
    };
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      valid: false,
      error: `File is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum supported size is 10 MB.`,
    };
  }

  if (!(SUPPORTED_IMPORT_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file type "${ext || 'unknown'}". Supported formats: .xlsx, .xls, .csv, .tsv, and .json.`,
    };
  }

  return { valid: true, extension: ext as SupportedImportExtension };
}

/**
 * RFC 4180 compliant delimited text parser.
 * Properly handles quoted fields with embedded newlines (`\n` / `\r\n`),
 * escaped double quotes (`""`), UTF-8 BOM, and comma or tab delimiters.
 */
export function parseDelimitedText(text: string, explicitDelimiter?: ',' | '\t'): string[][] {
  if (!text) return [];
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (cleaned.trim().length === 0) return [];

  const delimiter = explicitDelimiter ?? detectDelimiter(cleaned);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      if (currentRow.some(cell => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      if (currentRow.some(cell => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some(cell => cell.trim() !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

function detectDelimiter(text: string): ',' | '\t' {
  // Inspect the first line outside quotes
  let commas = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      break;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === '\t') tabs++;
    }
  }

  return tabs > commas ? '\t' : ',';
}

const CANONICAL_STATUS_BY_LOWER = new Map<string, ApplicationStatus>(
  Object.values(ApplicationStatus).map(status => [status.toLowerCase(), status])
);

/**
 * Maps arbitrary status strings to canonical `ApplicationStatus` values.
 * Checks exact enum matches first so "Not Started" never matches "In Progress".
 */
export function mapCanonicalApplicationStatus(raw: string | undefined | null): ApplicationStatus {
  if (!raw) return ApplicationStatus.NotStarted;
  const trimmed = raw.trim();
  if (!trimmed) return ApplicationStatus.NotStarted;

  const lower = trimmed.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const exact = CANONICAL_STATUS_BY_LOWER.get(lower);
  if (exact) return exact;

  if (lower.includes('not start') || lower.includes('not yet') || lower === 'todo' || lower === 'new' || lower === 'planned') {
    return ApplicationStatus.NotStarted;
  }
  if (lower.includes('pursu')) return ApplicationStatus.Pursuing;
  if (lower.includes('in progress') || lower.includes('progress') || lower === 'started' || lower === 'wip' || lower.includes('draft')) {
    return ApplicationStatus.InProgress;
  }
  if (lower.includes('attend') || lower.includes('enroll') || lower.includes('commit')) {
    return ApplicationStatus.Attending;
  }
  if (lower.includes('interview')) return ApplicationStatus.Interview;
  if (lower.includes('withdraw') || lower.includes('withdrew')) return ApplicationStatus.Withdrawn;
  if (lower.includes('skip')) return ApplicationStatus.Skipping;
  if (lower.includes('waitlist') || lower.includes('wait list') || lower === 'wait') {
    return ApplicationStatus.Waitlisted;
  }
  if (lower.includes('accept') || lower.includes('admit') || lower.includes('offer')) {
    return ApplicationStatus.Accepted;
  }
  if (lower.includes('reject') || lower.includes('deni') || lower.includes('declin')) {
    return ApplicationStatus.Rejected;
  }
  if (lower.includes('subm') || lower.includes('appli') || lower === 'sent' || lower === 'complete' || lower === 'completed') {
    return ApplicationStatus.Submitted;
  }

  return ApplicationStatus.NotStarted;
}

const EXACT_HEADER_MAP: Record<string, ImportFieldId> = {
  // Canonical exportFields.ts labels (lowercased)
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
  'statement of purpose status': 'statementOfPurpose',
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

  // CLI camelCase headers from src-tauri/src/store.rs (lowercased)
  'id': 'id',
  'universityname': 'universityName',
  'programname': 'programName',
  'programtype': 'programType',
  'preferreddeadline': 'preferredDeadline',
  'decisiondeadline': 'decisionDeadline',
  'admissionterm': 'admissionTerm',
  'admissionyear': 'admissionYear',
  'applicationfee': 'applicationFee',
  'feewaiverstatus': 'feeWaiverStatus',
  'universityranking': 'universityRanking',
  'departmentranking': 'departmentRanking',
  'isr1': 'isR1',
  'admissionchance': 'admissionChance',
  'portallink': 'portalLink',
  'grestatus': 'greStatus',
  'englishtesttype': 'englishTestType',
  'englishteststatus': 'englishTestStatus',
  'facultycontacts': 'facultyContacts',
  'preferredfaculty': 'preferredFaculty',
  'statementofpurpose': 'statementOfPurpose',
  'writingsample': 'writingSample',

  // Snake_case variants
  'university_name': 'universityName',
  'program_name': 'programName',
  'program_type': 'programType',
  'preferred_deadline': 'preferredDeadline',
  'decision_deadline': 'decisionDeadline',
  'admission_term': 'admissionTerm',
  'admission_year': 'admissionYear',
  'application_fee': 'applicationFee',
  'fee_waiver_status': 'feeWaiverStatus',
  'university_ranking': 'universityRanking',
  'department_ranking': 'departmentRanking',
  'is_r1': 'isR1',
  'admission_chance': 'admissionChance',
  'portal_link': 'portalLink',
  'gre_status': 'greStatus',
  'english_test_type': 'englishTestType',
  'english_test_status': 'englishTestStatus',
  'faculty_contacts': 'facultyContacts',
  'preferred_faculty': 'preferredFaculty',
  'cv_status': 'cv',
  'sop_status': 'statementOfPurpose',
  'transcripts_status': 'transcripts',
  'lor1_status': 'lor1',
  'lor2_status': 'lor2',
  'lor3_status': 'lor3',
  'writing_sample_status': 'writingSample',
};

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Automatically maps source column indices to AcademiaTrack `ImportFieldId`s.
 * Handles exact `exportFields.ts` labels, CLI camelCase headers, snake_case, and common aliases.
 */
export function autoMapHeaders(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const usedFields = new Set<ImportFieldId>();

  headers.forEach((rawHeader, index) => {
    const norm = normalizeHeaderKey(rawHeader);
    const compact = norm.replace(/[\s_-]+/g, '');
    if (!norm) {
      mapping[index] = '';
      return;
    }

    let matched: ImportFieldId | '' = EXACT_HEADER_MAP[norm] || EXACT_HEADER_MAP[compact] || '';

    if (!matched) {
      // Heuristic fallback matching — ordered specifically to prevent collisions
      if (norm === 'university' || norm === 'school' || norm === 'institution' || norm === 'college' || norm === 'name') {
        matched = 'universityName';
      } else if (norm.includes('university') && norm.includes('rank')) {
        matched = 'universityRanking';
      } else if (norm.includes('department') && norm.includes('rank')) {
        matched = 'departmentRanking';
      } else if (norm.includes('university') || norm.includes('school') || norm.includes('institution')) {
        matched = 'universityName';
      } else if (norm === 'degree' || norm === 'degree type' || (norm.includes('program') && norm.includes('type'))) {
        matched = 'programType';
      } else if (norm === 'program' || norm === 'major' || norm === 'field' || norm.includes('program')) {
        matched = 'programName';
      } else if (norm.includes('dept') || norm.includes('department')) {
        matched = 'department';
      } else if (norm.includes('city') || norm.includes('location') || norm.includes('state') || norm.includes('country')) {
        matched = 'location';
      } else if (norm.includes('preferred') && norm.includes('deadline')) {
        matched = 'preferredDeadline';
      } else if (norm.includes('decision') && norm.includes('deadline')) {
        matched = 'decisionDeadline';
      } else if (norm.includes('deadline') || norm.includes('due date') || norm === 'due') {
        matched = 'deadline';
      } else if (norm.includes('waiver')) {
        matched = 'feeWaiverStatus';
      } else if (norm.includes('fee') || norm === 'cost') {
        matched = 'applicationFee';
      } else if (norm.includes('portal') || norm.includes('url') || norm.includes('link') || norm.includes('website')) {
        matched = 'portalLink';
      } else if (norm.includes('term') || norm.includes('semester')) {
        matched = 'admissionTerm';
      } else if (norm.includes('year') || norm.includes('cycle')) {
        matched = 'admissionYear';
      } else if (norm.includes('r1')) {
        matched = 'isR1';
      } else if (norm.includes('chance') || norm.includes('probability')) {
        matched = 'admissionChance';
      } else if (norm.includes('tag') || norm.includes('label')) {
        matched = 'tags';
      } else if (norm.includes('preferred') && (norm.includes('faculty') || norm.includes('advisor') || norm.includes('prof'))) {
        matched = 'preferredFaculty';
      } else if (norm.includes('faculty') || norm.includes('professor') || norm.includes('advisor')) {
        matched = 'facultyContacts';
      } else if (norm.includes('recommend') || norm.includes('referee')) {
        matched = 'recommenders';
      } else if (norm.includes('note') || norm.includes('comment')) {
        matched = 'notes';
      } else if (norm === 'application status' || norm === 'app status') {
        matched = 'status';
      }
    }

    if (matched && !usedFields.has(matched)) {
      mapping[index] = matched;
      usedFields.add(matched);
    } else {
      mapping[index] = '';
    }
  });

  return mapping;
}

function parseBooleanCell(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower === 'yes' || lower === 'true' || lower === '1' || lower === 'y' || lower === 'r1';
}

function parseAdmissionTerm(value: string): 'Spring' | 'Fall' | 'Summer' | null {
  const lower = value.trim().toLowerCase();
  if (lower.startsWith('fall') || lower.startsWith('autumn')) return 'Fall';
  if (lower.startsWith('spring')) return 'Spring';
  if (lower.startsWith('summer')) return 'Summer';
  return null;
}

function parseFacultyContactsCell(value: string): FacultyContact[] {
  return value
    .split(/[;,]/)
    .map(name => name.trim())
    .filter(Boolean)
    .map(name => ({
      id: crypto.randomUUID(),
      name,
      website: '',
      email: '',
      researchArea: '',
      contactStatus: FacultyContactStatus.NotContacted,
      contactDate: null,
      interviewDate: null,
    }));
}

function parseRecommendersCell(value: string): Recommender[] {
  return value
    .split(/[;,]/)
    .map(name => name.trim())
    .filter(Boolean)
    .map(name => ({
      id: crypto.randomUUID(),
      name,
      title: '',
      email: '',
      relationship: '',
      status: RecommenderStatus.NotStarted,
      dateRequested: null,
      dateSubmitted: null,
      notes: '',
    }));
}

function createEmptyApplicationShell(): Application {
  return ensureApplicationDefaults({
    id: crypto.randomUUID(),
    universityName: '',
    programName: '',
    programType: ProgramType.PhD,
    department: '',
    location: '',
    isR1: false,
    universityRanking: '',
    departmentRanking: '',
    status: ApplicationStatus.NotStarted,
    deadline: null,
    preferredDeadline: null,
    admissionTerm: null,
    admissionYear: null,
    applicationFee: 0,
    feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
    portalLink: '',
    documents: {
      cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
      writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    },
    facultyContacts: [],
    recommenders: [],
    reminders: [],
    notes: '',
    gre: { status: TestStatus.NotApplicable },
    englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  });
}

function mapSingleRow(
  row: string[],
  columnMapping: ColumnMapping,
  rowNumber: number
): { mapped?: MappedImportRow; error?: ImportErrorRow } {
  const app = createEmptyApplicationShell();
  const mappedFields: ImportFieldId[] = [];
  const warnings: string[] = [];

  for (const [indexStr, fieldId] of Object.entries(columnMapping)) {
    if (!fieldId) continue;
    const colIndex = Number(indexStr);
    const rawValue = row[colIndex];
    const value = rawValue !== undefined && rawValue !== null ? String(rawValue).trim() : '';
    if (!value) continue;

    mappedFields.push(fieldId);

    switch (fieldId) {
      case 'id':
        app.id = value;
        break;
      case 'universityName':
        app.universityName = value;
        break;
      case 'programName':
        app.programName = value;
        break;
      case 'programType':
        // Preserve canonical enum or exact user value (e.g. "Masters", "PhD", custom degree)
        app.programType = value as ProgramType;
        break;
      case 'department':
        app.department = value;
        break;
      case 'location':
        app.location = value;
        break;
      case 'status':
        app.status = mapCanonicalApplicationStatus(value);
        break;
      case 'deadline':
        app.deadline = value;
        break;
      case 'preferredDeadline':
        app.preferredDeadline = value;
        break;
      case 'decisionDeadline':
        app.decisionDeadline = value;
        break;
      case 'admissionTerm':
        app.admissionTerm = parseAdmissionTerm(value);
        break;
      case 'admissionYear':
        app.admissionYear = value;
        break;
      case 'applicationFee': {
        const parsedFee = parseFloat(value.replace(/[^0-9.-]/g, ''));
        if (!Number.isNaN(parsedFee) && parsedFee >= 0) {
          app.applicationFee = parsedFee;
        } else {
          warnings.push(`Could not parse fee "${value}"`);
        }
        break;
      }
      case 'feeWaiverStatus':
        app.feeWaiverStatus = value as ApplicationFeeWaiverStatus;
        break;
      case 'universityRanking':
        app.universityRanking = value;
        break;
      case 'departmentRanking':
        app.departmentRanking = value;
        break;
      case 'isR1':
        app.isR1 = parseBooleanCell(value);
        break;
      case 'admissionChance': {
        const parsedChance = parseFloat(value.replace(/[^0-9.]/g, ''));
        if (!Number.isNaN(parsedChance)) {
          app.admissionChance = Math.min(100, Math.max(0, parsedChance));
        }
        break;
      }
      case 'tags':
        app.tags = value.split(/[,;]/).map(t => t.trim()).filter(Boolean);
        break;
      case 'portalLink': {
        const sanitized = sanitizeURL(value);
        if (!sanitized) {
          warnings.push(`Blocked unsafe portal URL "${value}"`);
        } else {
          app.portalLink = sanitized;
        }
        break;
      }
      case 'notes':
        app.notes = value;
        break;
      case 'cv':
        app.documents.cv.status = value as DocumentStatus;
        break;
      case 'statementOfPurpose':
        app.documents.statementOfPurpose.status = value as DocumentStatus;
        break;
      case 'transcripts':
        app.documents.transcripts.status = value as DocumentStatus;
        break;
      case 'lor1':
        app.documents.lor1.status = value as DocumentStatus;
        break;
      case 'lor2':
        app.documents.lor2.status = value as DocumentStatus;
        break;
      case 'lor3':
        app.documents.lor3.status = value as DocumentStatus;
        break;
      case 'writingSample':
        app.documents.writingSample.status = value as DocumentStatus;
        break;
      case 'greStatus':
        app.gre = { ...app.gre, status: value as TestStatus };
        break;
      case 'englishTestType':
        app.englishTest = { ...app.englishTest, type: value };
        break;
      case 'englishTestStatus':
        app.englishTest = { ...app.englishTest, status: value as TestStatus };
        break;
      case 'facultyContacts':
        app.facultyContacts = parseFacultyContactsCell(value);
        break;
      case 'recommenders':
        app.recommenders = parseRecommendersCell(value);
        break;
      case 'preferredFaculty':
        app.preferredFaculty = value;
        break;
    }
  }

  const rawData = row.join(' | ');

  if (!app.universityName.trim()) {
    return {
      error: {
        rowNumber,
        severity: 'error',
        reason: 'Missing required University Name',
        rawData,
      },
    };
  }

  if (!app.programName.trim()) {
    warnings.push('Program Name was empty; you can fill it in before importing.');
  }

  return {
    mapped: {
      rowNumber,
      application: ensureApplicationDefaults(app),
      mappedFields,
      warnings,
      rawData,
    },
  };
}

/**
 * Synchronous row mapper (used by legacy `parseCSV` callers).
 */
export function mapRowsToApplicationsSync(
  rows: string[][],
  columnMapping: ColumnMapping
): { valid: MappedImportRow[]; skipped: ImportErrorRow[] } {
  const valid: MappedImportRow[] = [];
  const skipped: ImportErrorRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const res = mapSingleRow(rows[i], columnMapping, i + 2);
    if (res.mapped) valid.push(res.mapped);
    else if (res.error) skipped.push(res.error);
  }

  return { valid, skipped };
}

function yieldToMainThread(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * Chunked asynchronous row mapper so large workbooks keep the UI responsive.
 */
export async function mapRowsToApplicationsAsync(
  rows: string[][],
  columnMapping: ColumnMapping,
  chunkSize = 250,
  onProgress?: (processed: number, total: number) => void
): Promise<{ valid: MappedImportRow[]; skipped: ImportErrorRow[] }> {
  const valid: MappedImportRow[] = [];
  const skipped: ImportErrorRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const res = mapSingleRow(rows[i], columnMapping, i + 2);
    if (res.mapped) valid.push(res.mapped);
    else if (res.error) skipped.push(res.error);

    if ((i + 1) % chunkSize === 0 && i + 1 < rows.length) {
      onProgress?.(i + 1, rows.length);
      await yieldToMainThread();
    }
  }

  onProgress?.(rows.length, rows.length);
  return { valid, skipped };
}

function formatExcelCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

async function toArrayBuffer(input: File | ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer> {
  if (typeof (input as File).arrayBuffer === 'function') {
    return (input as File).arrayBuffer();
  }
  if (ArrayBuffer.isView(input)) {
    return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  }
  return input as ArrayBuffer;
}

/**
 * Asynchronously decodes `.xlsx`, `.xls`, `.csv`, or `.tsv` files into workbook sheets.
 * Spreadsheet libraries are dynamically imported so the initial app bundle stays small.
 */
export async function loadSpreadsheetWorkbook(
  input: File | ArrayBuffer | ArrayBufferView,
  fileName: string
): Promise<ParsedWorkbookSheet[]> {
  const ext = getFileExtension(fileName);

  if (ext === '.xlsx') {
    const { default: readXlsxFile } = await import('read-excel-file/universal-single-thread');
    const buffer = await toArrayBuffer(input);
    const sheets = await readXlsxFile(buffer);
    return sheets.map((s, idx) => ({
      name: s.sheet || `Sheet ${idx + 1}`,
      rows: s.data
        .map(row => row.map(cell => formatExcelCell(cell)))
        .filter(row => row.some(cell => cell.trim() !== '')),
    }));
  }

  if (ext === '.xls') {
    const { parseXlsWorkbook } = await import('./xlsParser');
    const buffer = await toArrayBuffer(input);
    return parseXlsWorkbook(buffer);
  }

  if (ext === '.csv' || ext === '.tsv') {
    const text =
      typeof (input as File).text === 'function'
        ? await (input as File).text()
        : new TextDecoder('utf-8').decode(await toArrayBuffer(input));
    const delimiter = ext === '.tsv' ? '\t' : undefined;
    const rows = parseDelimitedText(text, delimiter);
    return [{ name: fileName, rows }];
  }

  throw new Error(`Unsupported spreadsheet extension "${ext}".`);
}

export interface JsonBackupParseResult {
  valid: MappedImportRow[];
  skipped: ImportErrorRow[];
  detectedVersion: number;
}

/**
 * Parses and migrates raw Application arrays, unversioned backup objects,
 * and versioned `DataSchema` (`data.json`) backups via `migrateData`.
 */
export function parseJsonBackup(jsonText: string): JsonBackupParseResult {
  if (!jsonText || jsonText.trim().length === 0) {
    throw new Error('JSON file is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File does not contain valid JSON.');
  }

  // Detect presentation report exports (flat label-key objects like {"University Name": ...})
  const firstCandidate = Array.isArray(parsed)
    ? parsed[0]
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { applications?: unknown }).applications)
      ? (parsed as { applications: unknown[] }).applications[0]
      : null;

  if (
    firstCandidate &&
    typeof firstCandidate === 'object' &&
    'University Name' in firstCandidate &&
    !('universityName' in firstCandidate)
  ) {
    throw new Error(
      'This JSON file was exported as a presentation report and cannot be restored directly. Please use a backup JSON file or CSV/Excel export instead.'
    );
  }

  const detectedVersion = detectDataVersion(parsed);
  const isRecognizedShape =
    Array.isArray(parsed) ||
    (parsed !== null &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { applications?: unknown }).applications));

  if (!isRecognizedShape) {
    throw new Error(
      'JSON file must be an array of applications or an AcademiaTrack versioned backup object containing an "applications" array.'
    );
  }

  const migrated = migrateData(parsed);
  const valid: MappedImportRow[] = [];
  const skipped: ImportErrorRow[] = [];

  migrated.applications.forEach((rawItem, idx) => {
    const rowNumber = idx + 1;
    if (!rawItem || typeof rawItem !== 'object') {
      skipped.push({
        rowNumber,
        severity: 'error',
        reason: 'Entry is not a valid application object',
        rawData: String(rawItem),
      });
      return;
    }

    const item = rawItem as Partial<Application> & { university?: string; program?: string };
    const universityName = (item.universityName ?? item.university ?? '').trim();
    const programName = (item.programName ?? item.program ?? '').trim();

    if (!universityName) {
      skipped.push({
        rowNumber,
        severity: 'error',
        reason: 'Missing required universityName',
        rawData: JSON.stringify(rawItem).slice(0, 200),
      });
      return;
    }

    const warnings: string[] = [];
    if (!programName) {
      warnings.push('Missing programName — defaulted to empty string for review.');
    }

    const normalized = ensureApplicationDefaults({
      ...item,
      id: item.id || crypto.randomUUID(),
      universityName,
      programName,
      status: mapCanonicalApplicationStatus(item.status),
      portalLink: item.portalLink ? sanitizeURL(item.portalLink) : '',
    } as Application);

    valid.push({
      rowNumber,
      application: normalized,
      mappedFields: [],
      warnings,
      rawData: `${universityName} — ${programName || 'N/A'}`,
    });
  });

  return { valid, skipped, detectedVersion };
}

function normalizePairKey(universityName: string, programName: string): string {
  return `${universityName.trim().toLowerCase()}||${programName.trim().toLowerCase()}`;
}

/**
 * Flags incoming rows that match an existing application by ID or (universityName, programName).
 */
export function detectDuplicates(
  incoming: MappedImportRow[],
  existing: Application[]
): ReviewImportRow[] {
  const byId = new Map<string, Application>();
  const byPair = new Map<string, Application>();

  for (const app of existing) {
    if (app.id) byId.set(app.id, app);
    byPair.set(normalizePairKey(app.universityName, app.programName), app);
  }

  return incoming.map(row => {
    const matchById = row.application.id ? byId.get(row.application.id) : undefined;
    if (matchById) {
      return {
        ...row,
        duplicateOf: matchById,
        duplicateReason: 'id',
        resolution: 'skip',
      };
    }

    const pairKey = normalizePairKey(row.application.universityName, row.application.programName);
    const matchByPair = byPair.get(pairKey);
    if (matchByPair) {
      return {
        ...row,
        duplicateOf: matchByPair,
        duplicateReason: 'university_program',
        resolution: 'skip',
      };
    }

    return {
      ...row,
      resolution: 'keep_both',
    };
  });
}

/**
 * Merges incoming fields onto an existing application when the user chooses "Overwrite Existing".
 * If `mappedFields` is populated (spreadsheet/CSV), only overwrites fields that were actually
 * present in the import so unmapped data (e.g., essays, reminders, financial offers) is preserved.
 */
export function mergeApplicationForOverwrite(
  existing: Application,
  incoming: Application,
  mappedFields: ImportFieldId[]
): Application {
  if (mappedFields.length === 0) {
    // Full JSON backup or URL draft overwrite — keep the existing ID
    return ensureApplicationDefaults({
      ...existing,
      ...incoming,
      id: existing.id,
    });
  }

  const merged: Application = {
    ...existing,
    documents: {
      cv: { ...existing.documents.cv },
      statementOfPurpose: { ...existing.documents.statementOfPurpose },
      transcripts: { ...existing.documents.transcripts },
      lor1: { ...existing.documents.lor1 },
      lor2: { ...existing.documents.lor2 },
      lor3: { ...existing.documents.lor3 },
      writingSample: { ...existing.documents.writingSample },
    },
    gre: { ...existing.gre },
    englishTest: { ...existing.englishTest },
  };

  for (const field of mappedFields) {
    switch (field) {
      case 'universityName':
        merged.universityName = incoming.universityName;
        break;
      case 'programName':
        merged.programName = incoming.programName;
        break;
      case 'programType':
        merged.programType = incoming.programType;
        break;
      case 'department':
        merged.department = incoming.department;
        break;
      case 'location':
        merged.location = incoming.location;
        break;
      case 'status':
        merged.status = incoming.status;
        break;
      case 'deadline':
        merged.deadline = incoming.deadline;
        break;
      case 'preferredDeadline':
        merged.preferredDeadline = incoming.preferredDeadline;
        break;
      case 'decisionDeadline':
        merged.decisionDeadline = incoming.decisionDeadline;
        break;
      case 'admissionTerm':
        merged.admissionTerm = incoming.admissionTerm;
        break;
      case 'admissionYear':
        merged.admissionYear = incoming.admissionYear;
        break;
      case 'applicationFee':
        merged.applicationFee = incoming.applicationFee;
        break;
      case 'feeWaiverStatus':
        merged.feeWaiverStatus = incoming.feeWaiverStatus;
        break;
      case 'universityRanking':
        merged.universityRanking = incoming.universityRanking;
        break;
      case 'departmentRanking':
        merged.departmentRanking = incoming.departmentRanking;
        break;
      case 'isR1':
        merged.isR1 = incoming.isR1;
        break;
      case 'admissionChance':
        merged.admissionChance = incoming.admissionChance;
        break;
      case 'tags':
        merged.tags = incoming.tags;
        break;
      case 'portalLink':
        merged.portalLink = incoming.portalLink;
        break;
      case 'notes':
        merged.notes = incoming.notes;
        break;
      case 'cv':
        merged.documents.cv.status = incoming.documents.cv.status;
        break;
      case 'statementOfPurpose':
        merged.documents.statementOfPurpose.status = incoming.documents.statementOfPurpose.status;
        break;
      case 'transcripts':
        merged.documents.transcripts.status = incoming.documents.transcripts.status;
        break;
      case 'lor1':
        merged.documents.lor1.status = incoming.documents.lor1.status;
        break;
      case 'lor2':
        merged.documents.lor2.status = incoming.documents.lor2.status;
        break;
      case 'lor3':
        merged.documents.lor3.status = incoming.documents.lor3.status;
        break;
      case 'writingSample':
        merged.documents.writingSample.status = incoming.documents.writingSample.status;
        break;
      case 'greStatus':
        merged.gre.status = incoming.gre.status;
        break;
      case 'englishTestType':
        merged.englishTest.type = incoming.englishTest.type;
        break;
      case 'englishTestStatus':
        merged.englishTest.status = incoming.englishTest.status;
        break;
      case 'facultyContacts':
        merged.facultyContacts = incoming.facultyContacts;
        break;
      case 'recommenders':
        merged.recommenders = incoming.recommenders;
        break;
      case 'preferredFaculty':
        merged.preferredFaculty = incoming.preferredFaculty;
        break;
    }
  }

  return ensureApplicationDefaults(merged);
}

export interface ImportCommitPlan {
  mode: ImportMode;
  toInsert: Application[];
  toUpdate: Application[];
  skippedCount: number;
}

export function buildImportCommitPlan(
  rows: ReviewImportRow[],
  mode: ImportMode,
  initialSkippedCount = 0
): ImportCommitPlan {
  const toInsert: Application[] = [];
  const toUpdate: Application[] = [];
  let skippedCount = initialSkippedCount;

  if (mode === 'replace') {
    for (const row of rows) {
      toInsert.push(
        ensureApplicationDefaults({
          ...row.application,
          id: row.application.id || crypto.randomUUID(),
        })
      );
    }
    return { mode, toInsert, toUpdate, skippedCount };
  }

  for (const row of rows) {
    if (row.duplicateOf) {
      if (row.resolution === 'skip') {
        skippedCount++;
      } else if (row.resolution === 'overwrite') {
        toUpdate.push(
          mergeApplicationForOverwrite(row.duplicateOf, row.application, row.mappedFields)
        );
      } else {
        // keep_both: guarantee a fresh unique ID so it does not collide with existing
        toInsert.push(
          ensureApplicationDefaults({
            ...row.application,
            id: crypto.randomUUID(),
          })
        );
      }
    } else {
      toInsert.push(
        ensureApplicationDefaults({
          ...row.application,
          id: row.application.id || crypto.randomUUID(),
        })
      );
    }
  }

  return { mode, toInsert, toUpdate, skippedCount };
}

// --- Mapping Presets Persistence (localStorage) ---

export function loadMappingPresets(): ColumnMappingPreset[] {
  const saved = readJsonFromStorage<ColumnMappingPreset[]>(MAPPING_PRESETS_STORAGE_KEY);
  return Array.isArray(saved) ? saved : [];
}

export function saveMappingPreset(
  name: string,
  headers: string[],
  mapping: ColumnMapping
): ColumnMappingPreset[] {
  const trimmedName = name.trim();
  if (!trimmedName) return loadMappingPresets();

  const headerMap: Record<string, ImportFieldId> = {};
  headers.forEach((h, idx) => {
    const field = mapping[idx];
    const norm = normalizeHeaderKey(h);
    if (norm && field) {
      headerMap[norm] = field;
    }
  });

  const existing = loadMappingPresets().filter(
    p => p.name.toLowerCase() !== trimmedName.toLowerCase()
  );
  const next: ColumnMappingPreset[] = [
    {
      id: crypto.randomUUID(),
      name: trimmedName,
      headerMap,
      createdAt: new Date().toISOString(),
    },
    ...existing,
  ];
  writeJsonToStorage(MAPPING_PRESETS_STORAGE_KEY, next);
  return next;
}

export function deleteMappingPreset(id: string): ColumnMappingPreset[] {
  const next = loadMappingPresets().filter(p => p.id !== id);
  writeJsonToStorage(MAPPING_PRESETS_STORAGE_KEY, next);
  return next;
}

export function applyMappingPreset(
  headers: string[],
  preset: ColumnMappingPreset
): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<ImportFieldId>();

  headers.forEach((h, idx) => {
    const norm = normalizeHeaderKey(h);
    const field = preset.headerMap[norm];
    if (field && !used.has(field)) {
      mapping[idx] = field;
      used.add(field);
    } else {
      mapping[idx] = '';
    }
  });

  return mapping;
}

// --- CSV Error Report Export ---

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildErrorReportCSV(errors: ImportErrorRow[]): string {
  const header = ['Row Number', 'Severity', 'Reason', 'Raw Data'].join(',');
  const lines = errors.map(err =>
    [
      String(err.rowNumber),
      escapeCsvField(err.severity),
      escapeCsvField(err.reason),
      escapeCsvField(err.rawData),
    ].join(',')
  );
  return [header, ...lines].join('\n');
}

export function downloadErrorReportCSV(errors: ImportErrorRow[]): void {
  const csv = buildErrorReportCSV(errors);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const dateTag = new Date().toISOString().split('T')[0];
  link.setAttribute('download', `import-error-report-${dateTag}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
