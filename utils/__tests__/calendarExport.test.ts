import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadICS, generateICS } from '../calendarExport';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'Computer Science PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '1',
  departmentRanking: '1',
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'https://apply.mit.edu',
  status: ApplicationStatus.InProgress,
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
  notes: '',
  reminders: [],
  ...overrides,
});

const unfoldICS = (ics: string): string => ics.replace(/\r\n /g, '');

describe('calendarExport', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('normalizes YYYY-MM-DD and legacy ISO timestamps to YYYYMMDD VALUE=DATE while keeping UTC DTSTAMP', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0));

    const app = makeApplication({
      id: 'app-1',
      status: ApplicationStatus.Accepted,
      deadline: '2026-12-15T00:00:00.000Z',
      decisionDeadline: '2027-04-15',
      facultyContacts: [
        {
          id: 'fac-1',
          name: 'Dr. Ada',
          email: 'ada@stanford.edu',
          website: '',
          researchArea: 'AI',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: '2026-11-01',
          interviewDate: '2027-01-20T00:00:00.000Z',
        },
      ],
    });

    const ics = generateICS([app]);

    expect(ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270415');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270120');
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
  });

  it('skips events with invalid calendar dates', () => {
    const app = makeApplication({
      id: 'app-invalid',
      status: ApplicationStatus.Accepted,
      deadline: 'not-a-date',
      decisionDeadline: '2026-02-31',
      facultyContacts: [
        {
          id: 'fac-2',
          name: 'Dr. Invalid',
          email: 'invalid@stanford.edu',
          website: '',
          researchArea: 'Systems',
          contactStatus: FacultyContactStatus.MeetingScheduled,
          contactDate: null,
          interviewDate: 'bad-date',
        },
      ],
    });

    const ics = generateICS([app]);
    expect(ics).not.toContain('BEGIN:VEVENT');
  });

  describe('generateICS', () => {
    it('emits valid VCALENDAR framing with CRLF line endings for empty applications', () => {
      const ics = generateICS([]);
      const lines = ics.split('\r\n');

      expect(lines[0]).toBe('BEGIN:VCALENDAR');
      expect(lines).toContain('VERSION:2.0');
      expect(lines).toContain('PRODID:-//AcademiaTrack//Application Tracker//EN');
      expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
      expect(ics).not.toContain('BEGIN:VEVENT');
    });

    it('emits deadline, accepted-only decision, and faculty interview events', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));

      const accepted = makeApplication({
        id: 'acc-1',
        universityName: 'Stanford',
        programName: 'CS PhD',
        status: ApplicationStatus.Accepted,
        deadline: '2026-12-01',
        decisionDeadline: '2027-04-15',
        facultyContacts: [
          {
            id: 'fac-1',
            name: 'Prof. Ada Lovelace',
            website: 'https://example.edu/ada',
            email: 'ada@stanford.edu',
            researchArea: 'Algorithms',
            contactStatus: FacultyContactStatus.MeetingScheduled,
            contactDate: '2026-11-01',
            interviewDate: '2027-01-20',
            interviewNotes: 'Bring paper questions',
          },
          {
            id: 'fac-2',
            name: 'Prof. No Interview',
            website: '',
            email: 'no@stanford.edu',
            researchArea: 'Systems',
            contactStatus: FacultyContactStatus.Emailed,
            contactDate: '2026-11-01',
            interviewDate: null,
          },
        ],
      });

      const pending = makeApplication({
        id: 'pend-1',
        universityName: 'CMU',
        status: ApplicationStatus.InProgress,
        deadline: null,
        decisionDeadline: '2027-04-15',
      });

      const ics = unfoldICS(generateICS([accepted, pending]));

      expect(ics).toContain('UID:deadline-acc-1@academiatrack');
      expect(ics).toContain('DTSTAMP:20261001T120000Z');
      expect(ics).toContain('DTSTART;VALUE=DATE:20261201');
      expect(ics).toContain('SUMMARY:📅 Deadline: Stanford');
      expect(ics).toContain('CATEGORIES:DEADLINE');

      expect(ics).toContain('UID:decision-acc-1@academiatrack');
      expect(ics).toContain('DTSTART;VALUE=DATE:20270415');
      expect(ics).toContain('SUMMARY:⏰ Decision Due: Stanford');
      expect(ics).toContain('CATEGORIES:DECISION');
      expect(ics).not.toContain('UID:decision-pend-1@academiatrack');
      expect(ics).not.toContain('UID:deadline-pend-1@academiatrack');

      expect(ics).toContain('UID:interview-acc-1-fac-1@academiatrack');
      expect(ics).toContain('DTSTART;VALUE=DATE:20270120');
      expect(ics).toContain('SUMMARY:🎤 Interview: Prof. Ada Lovelace (Stanford)');
      expect(ics).toContain('CATEGORIES:INTERVIEW');
      expect(ics).not.toContain('UID:interview-acc-1-fac-2@academiatrack');
    });

    it('escapes RFC 5545 special characters (commas, semicolons, backslashes, newlines)', () => {
      const app = makeApplication({
        id: 'esc-1',
        universityName: 'University of California, Berkeley; Dept\\EECS',
        programName: 'PhD, Track; A\\B\nLine2',
        portalLink: '',
      });

      const unfolded = unfoldICS(generateICS([app]));

      expect(unfolded).toContain(
        'SUMMARY:📅 Deadline: University of California\\, Berkeley\\; Dept\\\\EECS'
      );
      expect(unfolded).toContain(
        'DESCRIPTION:PhD\\, Track\\; A\\\\B\\nLine2 - In Progress\\nPortal: N/A'
      );
    });

    it('folds lines longer than 75 UTF-8 octets without splitting multibyte characters', () => {
      const encoder = new TextEncoder();
      const emojiAndCjk = '🎓東京大学'.repeat(20);
      const app = makeApplication({
        id: 'fold-1',
        universityName: emojiAndCjk,
        programName: 'A'.repeat(180),
      });

      const ics = generateICS([app]);
      const rawLines = ics.split('\r\n');

      for (const line of rawLines) {
        expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
        expect(line).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
      }

      const unfolded = unfoldICS(ics);
      expect(unfolded).toContain(`SUMMARY:📅 Deadline: ${emojiAndCjk}`);
      expect(unfolded).toContain('A'.repeat(180));
    });

    it('respects the includeContactDetails privacy toggle for interviews', () => {
      const app = makeApplication({
        id: 'priv-1',
        deadline: null,
        facultyContacts: [
          {
            id: 'c1',
            name: 'Dr. Grace Hopper',
            website: '',
            email: 'grace@navy.mil',
            researchArea: 'Compilers',
            contactStatus: FacultyContactStatus.MeetingScheduled,
            contactDate: null,
            interviewDate: '2027-02-01',
            interviewNotes: 'Discuss COBOL compiler design',
          },
        ],
      });

      const privateICS = unfoldICS(generateICS([app], false));
      expect(privateICS).toContain(
        'DESCRIPTION:Interview with Dr. Grace Hopper\\nSee AcademiaTrack for full contact details.'
      );
      expect(privateICS).not.toContain('grace@navy.mil');
      expect(privateICS).not.toContain('Discuss COBOL compiler design');

      const detailedICS = unfoldICS(generateICS([app], true));
      expect(detailedICS).toContain(
        'DESCRIPTION:Interview with Dr. Grace Hopper\\nEmail: grace@navy.mil\\nDiscuss COBOL compiler design'
      );
    });
  });

  describe('downloadICS', () => {
    it('stamps downloaded ICS filename with the local calendar date and revokes object URL', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0));

      const createObjectURL = vi.fn().mockReturnValue('blob:mock-ics-url');
      const revokeObjectURL = vi.fn();
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL,
        revokeObjectURL,
      });

      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const appendSpy = vi.spyOn(document.body, 'appendChild');
      const removeSpy = vi.spyOn(document.body, 'removeChild');

      downloadICS([makeApplication()]);

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blobArg = createObjectURL.mock.calls[0][0];
      expect(blobArg).toBeInstanceOf(Blob);
      expect((blobArg as Blob).type).toBe('text/calendar;charset=utf-8');

      expect(appendSpy).toHaveBeenCalledTimes(1);
      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.tagName).toBe('A');
      expect(anchor.href).toBe('blob:mock-ics-url');
      expect(anchor.download).toBe('academiatrack-deadlines-2026-06-30.ics');

      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledWith(anchor);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-ics-url');
    });
  });
});
