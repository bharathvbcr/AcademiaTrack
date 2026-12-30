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
import {
    extractScheduleEvents,
    groupScheduleEventsByDate,
    normalizeScheduleDate,
} from '../scheduleEvents';

function makeApp(overrides: Partial<Application> = {}): Application {
    return {
        id: 'app-1',
        universityName: 'MIT',
        programName: 'PhD Computer Science',
        programType: ProgramType.PhD,
        department: 'EECS',
        location: 'Cambridge, MA',
        isR1: true,
        universityRanking: '1',
        departmentRanking: '1',
        status: ApplicationStatus.InProgress,
        deadline: '2026-08-15',
        preferredDeadline: null,
        admissionTerm: 'Fall',
        admissionYear: '2027',
        applicationFee: 75,
        feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
        portalLink: 'https://gradadmissions.mit.edu',
        documents: {
            cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            lor3: { required: true, status: DocumentStatus.NotStarted, submitted: null },
            writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
        },
        facultyContacts: [],
        reminders: [],
        scholarships: [],
        notes: '',
        englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
        gre: { status: TestStatus.NotApplicable },
        ...overrides,
    };
}

describe('normalizeScheduleDate', () => {
    it('normalizes valid YYYY-MM-DD and ISO strings', () => {
        expect(normalizeScheduleDate('2026-08-15')).toBe('2026-08-15');
        expect(normalizeScheduleDate('2026-08-15T14:30:00Z')).toBe('2026-08-15');
        expect(normalizeScheduleDate('  2024-02-29  ')).toBe('2024-02-29');
    });

    it('rejects null, empty, and invalid calendar dates', () => {
        expect(normalizeScheduleDate(null)).toBeNull();
        expect(normalizeScheduleDate(undefined)).toBeNull();
        expect(normalizeScheduleDate('')).toBeNull();
        expect(normalizeScheduleDate('   ')).toBeNull();
        expect(normalizeScheduleDate('not-a-date')).toBeNull();
        expect(normalizeScheduleDate('2026-02-30')).toBeNull();
        expect(normalizeScheduleDate('2025-02-29')).toBeNull();
        expect(normalizeScheduleDate('2026-13-01')).toBeNull();
    });
});

describe('extractScheduleEvents', () => {
    it('extracts all six schedule event types', () => {
        const app = makeApp({
            status: ApplicationStatus.Accepted,
            deadline: '2026-08-15',
            preferredDeadline: '2026-08-05',
            decisionDeadline: '2026-08-28',
            facultyContacts: [
                {
                    id: 'fc-1',
                    name: 'Dr. Ada Lovelace',
                    website: '',
                    email: 'ada@mit.edu',
                    researchArea: 'Systems',
                    contactStatus: FacultyContactStatus.MeetingScheduled,
                    contactDate: '2026-07-01',
                    interviewDate: '2026-08-18',
                    interviewNotes: 'Prepare lab slides',
                },
            ],
            reminders: [
                { id: 'r-1', text: 'Email recommender', date: '2026-08-10', completed: false },
                { id: 'r-2', text: 'Already done', date: '2026-08-11', completed: true },
            ],
            scholarships: [
                {
                    id: 's-1',
                    name: 'NSF GRFP',
                    amount: 37000,
                    duration: '3 years',
                    deadline: '2026-08-22',
                    status: ScholarshipStatus.Pending,
                    link: 'https://nsfgrfp.org',
                    notes: '',
                },
            ],
        });

        const events = extractScheduleEvents([app]);
        const types = events.map(e => e.type);

        expect(events).toHaveLength(6);
        expect(types).toEqual([
            'preferredDeadline',
            'reminder',
            'deadline',
            'interview',
            'scholarship',
            'decisionDeadline',
        ]);
    });

    it('only includes decisionDeadline when status is Accepted', () => {
        const pendingApp = makeApp({
            status: ApplicationStatus.InProgress,
            decisionDeadline: '2026-08-28',
        });

        const events = extractScheduleEvents([pendingApp]);
        expect(events.some(e => e.type === 'decisionDeadline')).toBe(false);
    });

    it('excludes closed submission deadlines when excludeClosedDeadlines is true', () => {
        const apps = [
            makeApp({ id: 'sub', universityName: 'Submitted U', status: ApplicationStatus.Submitted, deadline: '2026-08-10', preferredDeadline: '2026-08-01' }),
            makeApp({ id: 'rej', universityName: 'Rejected U', status: ApplicationStatus.Rejected, deadline: '2026-08-11' }),
            makeApp({ id: 'wd', universityName: 'Withdrawn U', status: ApplicationStatus.Withdrawn, deadline: '2026-08-12' }),
            makeApp({ id: 'skip', universityName: 'Skipping U', status: ApplicationStatus.Skipping, deadline: '2026-08-13' }),
            makeApp({ id: 'active', universityName: 'Active U', status: ApplicationStatus.InProgress, deadline: '2026-08-14', preferredDeadline: '2026-08-04' }),
        ];

        const filtered = extractScheduleEvents(apps, { excludeClosedDeadlines: true });
        expect(filtered.map(e => e.id)).toEqual([
            'preferred-deadline-active',
            'deadline-active',
        ]);

        const unfiltered = extractScheduleEvents(apps, { excludeClosedDeadlines: false });
        expect(unfiltered).toHaveLength(7);
    });

    it('safely skips missing or malformed dates and optional arrays', () => {
        const app = makeApp({
            deadline: null,
            preferredDeadline: '',
            decisionDeadline: 'invalid',
            facultyContacts: [
                {
                    id: 'fc-1',
                    name: 'Dr. No Date',
                    website: '',
                    email: '',
                    researchArea: '',
                    contactStatus: FacultyContactStatus.NotContacted,
                    contactDate: null,
                    interviewDate: null,
                },
            ],
            reminders: undefined,
            scholarships: undefined,
        });

        expect(extractScheduleEvents([app])).toEqual([]);
    });

    it('filters by categories and groups events by date', () => {
        const app = makeApp({
            deadline: '2026-08-15',
            preferredDeadline: '2026-08-15',
            reminders: [{ id: 'r-1', text: 'Check portal', date: '2026-08-15', completed: false }],
        });

        const events = extractScheduleEvents([app], { categories: ['deadline', 'reminder'] });
        expect(events).toHaveLength(2);

        const grouped = groupScheduleEventsByDate(events);
        expect(grouped.get('2026-08-15')?.map(e => e.type)).toEqual(['deadline', 'reminder']);
    });
});
