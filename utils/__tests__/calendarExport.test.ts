import { describe, it, expect } from 'vitest';
import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    DocumentStatus,
    FacultyContactStatus,
    ProgramType,
    ScholarshipStatus,
    TestStatus,
} from '../../types';
import { generateICS } from '../calendarExport';

function makeApp(overrides: Partial<Application> = {}): Application {
    return {
        id: 'app-1',
        universityName: 'Stanford University',
        programName: 'PhD Computer Science',
        programType: ProgramType.PhD,
        department: 'CS',
        location: 'Stanford, CA',
        isR1: true,
        universityRanking: '2',
        departmentRanking: '1',
        status: ApplicationStatus.InProgress,
        deadline: '2026-12-31',
        preferredDeadline: '2026-12-01',
        admissionTerm: 'Fall',
        admissionYear: '2027',
        applicationFee: 125,
        feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
        portalLink: 'https://gradadmissions.stanford.edu',
        documents: {
            cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor3: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        },
        facultyContacts: [
            {
                id: 'fc-1',
                name: 'Dr. Grace Hopper',
                website: '',
                email: 'grace@stanford.edu',
                researchArea: 'Compilers',
                contactStatus: FacultyContactStatus.MeetingScheduled,
                contactDate: '2026-11-01',
                interviewDate: '2024-02-28',
                interviewNotes: 'Confidential research discussion',
            },
        ],
        reminders: [
            { id: 'r-1', text: 'Submit transcripts', date: '2026-11-15', completed: false },
            { id: 'r-2', text: 'Completed task', date: '2026-11-10', completed: true },
        ],
        scholarships: [
            {
                id: 's-1',
                name: 'Knight-Hennessy',
                amount: 50000,
                duration: '3 years',
                deadline: '2026-10-15',
                status: ScholarshipStatus.Pending,
                link: 'https://knight-hennessy.stanford.edu',
                notes: '',
            },
        ],
        notes: '',
        englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
        gre: { status: TestStatus.NotApplicable },
        ...overrides,
    };
}

describe('generateICS', () => {
    it('exports all event types with exclusive next-day DTEND;VALUE=DATE and VALARM blocks', () => {
        const app = makeApp({
            status: ApplicationStatus.Accepted,
            decisionDeadline: '2027-04-15',
        });

        const ics = generateICS([app]);

        // CRLF line endings throughout
        expect(ics).toContain('\r\n');
        expect(ics.replace(/\r\n/g, '')).not.toContain('\n');

        // Year rollover: 2026-12-31 -> 20270101
        expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
        expect(ics).toContain('DTEND;VALUE=DATE:20270101');

        // Leap year: 2024-02-28 -> 20240229
        expect(ics).toContain('DTSTART;VALUE=DATE:20240228');
        expect(ics).toContain('DTEND;VALUE=DATE:20240229');

        // All 6 categories present
        expect(ics).toContain('CATEGORIES:DEADLINE');
        expect(ics).toContain('CATEGORIES:PREFERRED_DEADLINE');
        expect(ics).toContain('CATEGORIES:DECISION');
        expect(ics).toContain('CATEGORIES:INTERVIEW');
        expect(ics).toContain('CATEGORIES:REMINDER');
        expect(ics).toContain('CATEGORIES:SCHOLARSHIP');

        // VALARM blocks included by default
        expect(ics).toContain('BEGIN:VALARM');
        expect(ics).toContain('TRIGGER:-P1D');
        expect(ics).toContain('TRIGGER:PT9H');
        expect(ics).toContain('END:VALARM');

        // Completed reminder excluded
        expect(ics).not.toContain('Completed task');
    });

    it('excludes closed deadlines by default and includes them when excludeClosedDeadlines is false', () => {
        const closedApps = [
            makeApp({ id: 'a1', universityName: 'Sub U', status: ApplicationStatus.Submitted, deadline: '2026-12-01', preferredDeadline: null, facultyContacts: [], reminders: [], scholarships: [] }),
            makeApp({ id: 'a2', universityName: 'Rej U', status: ApplicationStatus.Rejected, deadline: '2026-12-02', preferredDeadline: null, facultyContacts: [], reminders: [], scholarships: [] }),
            makeApp({ id: 'a3', universityName: 'Wd U', status: ApplicationStatus.Withdrawn, deadline: '2026-12-03', preferredDeadline: null, facultyContacts: [], reminders: [], scholarships: [] }),
            makeApp({ id: 'a4', universityName: 'Skip U', status: ApplicationStatus.Skipping, deadline: '2026-12-04', preferredDeadline: null, facultyContacts: [], reminders: [], scholarships: [] }),
        ];

        const defaultIcs = generateICS(closedApps);
        expect(defaultIcs).not.toContain('BEGIN:VEVENT');

        const withClosedIcs = generateICS(closedApps, { excludeClosedDeadlines: false });
        expect(withClosedIcs.match(/BEGIN:VEVENT/g)?.length).toBe(4);
    });

    it('excludes faculty email and interview notes unless includeContactDetails is enabled', () => {
        const app = makeApp();

        const safeIcs = generateICS([app]);
        expect(safeIcs).not.toContain('grace@stanford.edu');
        expect(safeIcs).not.toContain('Confidential research discussion');

        const detailedIcs = generateICS([app], { includeContactDetails: true });
        const unfoldedDetailed = detailedIcs.replace(/\r\n /g, '');
        expect(unfoldedDetailed).toContain('grace@stanford.edu');
        expect(unfoldedDetailed).toContain('Confidential research discussion');

        // Backward-compatible boolean second argument
        const legacyBoolIcs = generateICS([app], true).replace(/\r\n /g, '');
        expect(legacyBoolIcs).toContain('grace@stanford.edu');
    });

    it('omits VALARM blocks when includeAlarms is false', () => {
        const ics = generateICS([makeApp()], { includeAlarms: false });
        expect(ics).not.toContain('BEGIN:VALARM');
    });

    it('folds lines exceeding 75 UTF-8 octets with CRLF + single space', () => {
        const longName = 'University of ' + 'A'.repeat(90);
        const ics = generateICS([makeApp({ universityName: longName })]);
        const encoder = new TextEncoder();

        for (const line of ics.split('\r\n')) {
            expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
        }
    });
});
