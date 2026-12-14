import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../types';
import { sanitizeURL } from '../utils';
import { ensureApplicationDefaults } from './applicationDefaults';

export interface PortalUrlDraft {
  lineNumber: number;
  rawUrl: string;
  application: Application;
  matchedFromDirectory: boolean;
  warnings: string[];
}

export interface PortalUrlSkippedRow {
  lineNumber: number;
  rawUrl: string;
  reason: string;
}

export interface PortalUrlParseResult {
  drafts: PortalUrlDraft[];
  skipped: PortalUrlSkippedRow[];
}

interface DirectoryUniversity {
  name: string;
  domains?: string[];
  country?: string;
  'state-province'?: string | null;
}

let cachedDomainIndex: Map<string, { name: string; location: string }> | null = null;

async function getUniversityDomainIndex(): Promise<Map<string, { name: string; location: string }>> {
  if (cachedDomainIndex) return cachedDomainIndex;

  const index = new Map<string, { name: string; location: string }>();
  try {
    const mod = await import('../src/data/universities.json');
    const list = (mod.default ?? mod) as DirectoryUniversity[];
    for (const uni of list) {
      if (!uni?.name || !Array.isArray(uni.domains)) continue;
      const locationParts = [uni['state-province'], uni.country].filter(Boolean);
      const location = locationParts.join(', ');
      for (const domain of uni.domains) {
        const normalized = domain.trim().toLowerCase().replace(/^www\./, '');
        if (normalized && !index.has(normalized)) {
          index.set(normalized, { name: uni.name, location });
        }
      }
    }
  } catch {
    // Fallback gracefully to heuristic domain extraction if dataset unavailable
  }

  cachedDomainIndex = index;
  return index;
}

const GENERIC_PORTAL_HOSTS = new Set([
  'applyweb.com',
  'slate.org',
  'technolutions.net',
  'embark.com',
  'collegeapply.com',
  'gradcas.org',
  'liaisoncas.com',
  'commonapp.org',
  'ucas.com',
  'uni-assist.de',
]);

const GENERIC_SUBDOMAINS = new Set([
  'www',
  'apply',
  'admissions',
  'admission',
  'grad',
  'graduate',
  'gradadmissions',
  'gradschool',
  'portal',
  'app',
  'apps',
  'my',
  'slate',
  'applynow',
  'enroll',
  'gsas',
  'oge',
  'rackham',
]);

const PROGRAM_KEYWORDS: Record<string, string> = {
  cs: 'Computer Science',
  cse: 'Computer Science & Engineering',
  eecs: 'Electrical Engineering & Computer Science',
  ece: 'Electrical & Computer Engineering',
  ee: 'Electrical Engineering',
  me: 'Mechanical Engineering',
  bioe: 'Bioengineering',
  bme: 'Biomedical Engineering',
  cheme: 'Chemical Engineering',
  stat: 'Statistics',
  stats: 'Statistics',
  math: 'Mathematics',
  phys: 'Physics',
  physics: 'Physics',
  chem: 'Chemistry',
  bio: 'Biology',
  biology: 'Biology',
  econ: 'Economics',
  psych: 'Psychology',
  ml: 'Machine Learning',
  ai: 'Artificial Intelligence',
  ds: 'Data Science',
  hci: 'Human-Computer Interaction',
  robotics: 'Robotics',
  neuro: 'Neuroscience',
  neuroscience: 'Neuroscience',
  mba: 'Business Administration',
  law: 'Law',
  med: 'Medicine',
  publichealth: 'Public Health',
};

const STOP_SEGMENTS = new Set([
  'apply',
  'application',
  'applications',
  'admissions',
  'admission',
  'grad',
  'graduate',
  'portal',
  'account',
  'login',
  'register',
  'status',
  'index',
  'home',
  'en',
  'us',
  'academics',
  'programs',
  'program',
  'departments',
  'department',
  'degree',
  'degrees',
  'prospective',
  'students',
  'future-students',
  'how-to-apply',
  'start',
]);

function titleCase(value: string): string {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map(word => {
      const upper = word.toUpperCase();
      if (['MIT', 'CMU', 'UCLA', 'UCSD', 'UCSB', 'NYU', 'ETH', 'EPFL', 'UIUC', 'UT', 'AI', 'ML', 'CS', 'ECE', 'EECS', 'MBA', 'LLM'].includes(upper)) {
        return upper;
      }
      if (['of', 'and', 'in', 'for', 'the', 'at'].includes(word.toLowerCase())) {
        return word.toLowerCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ')
    .replace(/^(of|and|in|for|the|at)\b/i, m => m.charAt(0).toUpperCase() + m.slice(1));
}

function detectProgramType(url: URL): ProgramType {
  const combined = `${url.hostname} ${url.pathname} ${url.search}`.toLowerCase();
  if (/(^|[\W_])(postdoc|post-doc|postdoctoral)([\W_]|$)/.test(combined)) {
    return ProgramType.Postdoc;
  }
  if (/(^|[\W_])(phd|ph-d|doctorate|doctoral|dphil)([\W_]|$)/.test(combined)) {
    return ProgramType.PhD;
  }
  if (/(^|[\W_])(masters|master|ms|msc|meng|mba|ma|mph|mfa|mpp)([\W_]|$)/.test(combined)) {
    return ProgramType.Masters;
  }
  if (/(^|[\W_])(bachelors|bachelor|undergrad|undergraduate|bs|ba|beng)([\W_]|$)/.test(combined)) {
    return ProgramType.Bachelors;
  }
  return ProgramType.PhD;
}

function extractProgramHint(url: URL): { programName: string; department: string } {
  // Check query params like ?program=computer-science or ?dept=cs
  for (const key of ['program', 'major', 'degree', 'dept', 'department', 'track']) {
    const val = url.searchParams.get(key);
    if (val && val.trim().length >= 2) {
      const cleaned = val.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const mapped = PROGRAM_KEYWORDS[cleaned];
      const name = mapped || titleCase(val.trim());
      return { programName: name, department: name };
    }
  }

  // Check subdomain hints (e.g., cs.stanford.edu, eecs.berkeley.edu)
  const hostLabels = url.hostname.toLowerCase().replace(/^www\./, '').split('.');
  for (const label of hostLabels.slice(0, -2)) {
    if (GENERIC_SUBDOMAINS.has(label)) continue;
    if (PROGRAM_KEYWORDS[label]) {
      return { programName: PROGRAM_KEYWORDS[label], department: PROGRAM_KEYWORDS[label] };
    }
  }

  // Check path segments
  const segments = url.pathname
    .split('/')
    .map(s => decodeURIComponent(s).trim())
    .filter(s => s.length > 0 && !/^\d+$/.test(s) && !/\.(html?|php|aspx?|jsp)$/i.test(s));

  for (let i = segments.length - 1; i >= 0; i--) {
    const raw = segments[i];
    const lower = raw.toLowerCase();
    if (STOP_SEGMENTS.has(lower)) continue;

    // Strip leading/trailing degree prefixes like "phd-computer-science" or "ms-data-science"
    const stripped = lower
      .replace(/^(phd|ph-d|ms|msc|ma|meng|mba|bs|ba|doctoral|masters|graduate)[-_]+/, '')
      .replace(/[-_]+(phd|ph-d|ms|msc|ma|meng|mba|bs|ba|program|admissions|apply)$/, '');

    if (!stripped || STOP_SEGMENTS.has(stripped)) continue;

    const compact = stripped.replace(/[^a-z0-9]/g, '');
    if (PROGRAM_KEYWORDS[compact]) {
      return { programName: PROGRAM_KEYWORDS[compact], department: PROGRAM_KEYWORDS[compact] };
    }

    // Only accept human-looking slug segments (letters + hyphens/spaces, reasonable length)
    if (/^[a-z][a-z\s_-]{2,48}$/.test(stripped)) {
      const formatted = titleCase(stripped);
      return { programName: formatted, department: formatted };
    }
  }

  return { programName: 'Graduate Program', department: '' };
}

function lookupDomainInDirectory(
  hostname: string,
  index: Map<string, { name: string; location: string }>
): { name: string; location: string } | null {
  const parts = hostname.toLowerCase().replace(/^www\./, '').split('.');
  // Try progressively shorter suffixes: a.b.stanford.edu -> b.stanford.edu -> stanford.edu
  for (let i = 0; i <= parts.length - 2; i++) {
    const candidate = parts.slice(i).join('.');
    const hit = index.get(candidate);
    if (hit) return hit;
  }
  return null;
}

function inferUniversityFromHost(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const parts = host.split('.');
  const rootDomain = parts.slice(-2).join('.');

  // Handle shared admissions platforms like applyweb.com/stanford or gradcas.org/...
  if (GENERIC_PORTAL_HOSTS.has(rootDomain)) {
    const firstSeg = url.pathname.split('/').filter(Boolean)[0];
    if (firstSeg && !STOP_SEGMENTS.has(firstSeg.toLowerCase())) {
      return titleCase(firstSeg);
    }
  }

  // Handle multi-part academic TLDs (.ac.uk, .edu.au, .ac.jp, .edu.sg, etc.)
  const isMultiPartTld =
    parts.length >= 3 &&
    ['ac', 'edu', 'co', 'org', 'gov'].includes(parts[parts.length - 2]) &&
    parts[parts.length - 1].length === 2;

  const coreLabel = isMultiPartTld
    ? parts[parts.length - 3]
    : parts.length >= 2
      ? parts[parts.length - 2]
      : parts[0];

  return titleCase(coreLabel || host);
}

/**
 * Offline batch parser for admissions portal URLs (one URL per line).
 * Never performs background network requests.
 */
export async function parsePortalUrls(rawText: string): Promise<PortalUrlParseResult> {
  const lines = rawText.split(/\r?\n/);
  const domainIndex = await getUniversityDomainIndex();

  const drafts: PortalUrlDraft[] = [];
  const skipped: PortalUrlSkippedRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Reject dangerous protocols explicitly before sanitizeURL
    if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
      skipped.push({
        lineNumber,
        rawUrl: trimmed,
        reason: 'Blocked unsafe URL protocol (only http/https portal links are allowed).',
      });
      continue;
    }

    // Reject strings containing whitespace (likely not a single URL)
    if (/\s/.test(trimmed)) {
      skipped.push({
        lineNumber,
        rawUrl: trimmed,
        reason: 'Malformed URL (contains whitespace). Paste one URL per line.',
      });
      continue;
    }

    const sanitized = sanitizeURL(trimmed);
    if (!sanitized || (!sanitized.startsWith('http://') && !sanitized.startsWith('https://'))) {
      skipped.push({
        lineNumber,
        rawUrl: trimmed,
        reason: 'Invalid or unsupported URL format.',
      });
      continue;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(sanitized);
    } catch {
      skipped.push({
        lineNumber,
        rawUrl: trimmed,
        reason: 'Malformed URL syntax.',
      });
      continue;
    }

    // Require a valid hostname with at least one dot and a non-numeric TLD
    const hostParts = parsedUrl.hostname.split('.').filter(Boolean);
    const tld = hostParts[hostParts.length - 1] || '';
    if (hostParts.length < 2 || !/^[a-z]{2,}$/i.test(tld)) {
      skipped.push({
        lineNumber,
        rawUrl: trimmed,
        reason: `Unrecognized domain "${parsedUrl.hostname}".`,
      });
      continue;
    }

    const directoryMatch = lookupDomainInDirectory(parsedUrl.hostname, domainIndex);
    const universityName = directoryMatch?.name ?? inferUniversityFromHost(parsedUrl);
    const location = directoryMatch?.location ?? '';
    const programType = detectProgramType(parsedUrl);
    const { programName, department } = extractProgramHint(parsedUrl);

    const warnings: string[] = [];
    if (!directoryMatch) {
      warnings.push('University name inferred from domain — review before importing.');
    }
    if (programName === 'Graduate Program') {
      warnings.push('Program name could not be inferred from URL path — edit if needed.');
    }

    const application = ensureApplicationDefaults({
      id: crypto.randomUUID(),
      universityName,
      programName,
      programType,
      department,
      location,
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
      portalLink: sanitized,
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

    drafts.push({
      lineNumber,
      rawUrl: trimmed,
      application,
      matchedFromDirectory: Boolean(directoryMatch),
      warnings,
    });
  }

  return { drafts, skipped };
}
