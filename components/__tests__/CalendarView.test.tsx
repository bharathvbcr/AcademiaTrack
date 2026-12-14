import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CalendarView from '../CalendarView';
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

function makeApp(overrides: Partial<Application> = {}): Application {
    return {
        id: 'app-1',
        universityName: 'MIT',
        programName: 'PhD CS',
        programType: ProgramType.PhD,
        department: 'EECS',
        location: 'Cambridge, MA',
        isR1: true,
        universityRanking: '1',
        departmentRanking: '1',
        status: ApplicationStatus.Accepted,
        deadline: '2026-08-15',
        preferredDeadline: '2026-08-05',
        decisionDeadline: '2026-08-28',
        admissionTerm: 'Fall',
        admissionYear: '2027',
        applicationFee: 75,
        feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
        portalLink: '',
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
                name: 'Dr. Turing',
                website: '',
                email: 'turing@mit.edu',
                researchArea: 'Theory',
                contactStatus: FacultyContactStatus.MeetingScheduled,
                contactDate: '2026-07-01',
                interviewDate: '2026-08-18',
            },
        ],
        reminders: [
            { id: 'r-1', text: 'Send portfolio', date: '2026-08-10', completed: false },
        ],
        scholarships: [
            {
                id: 's-1',
                name: 'Hertz Fellowship',
                amount: 40000,
                duration: '5 years',
                deadline: '2026-08-22',
                status: ScholarshipStatus.Pending,
                link: '',
                notes: '',
            },
        ],
        notes: '',
        englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
        gre: { status: TestStatus.NotApplicable },
        ...overrides,
    };
}

describe('CalendarView', () => {
    it('renders 6 week rows for 6-week months (August 2026) and 5 rows for 5-week months (September 2026)', () => {
        const { unmount } = render(
            <CalendarView
                applications={[]}
                onEdit={vi.fn()}
                initialMonth={new Date(2026, 7, 1)} // August 2026: Sat Aug 1 -> Mon Aug 31 (6 weeks = 42 cells)
            />
        );

        const augGrid = screen.getByRole('grid', { name: 'Calendar' });
        expect(augGrid).toHaveAttribute('data-week-rows', '6');
        expect(augGrid.className).toContain('grid-rows-6');
        expect(screen.getAllByRole('gridcell')).toHaveLength(42);
        unmount();

        render(
            <CalendarView
                applications={[]}
                onEdit={vi.fn()}
                initialMonth={new Date(2026, 8, 1)} // September 2026: Tue Sep 1 -> Wed Sep 30 (5 weeks = 35 cells)
            />
        );

        const sepGrid = screen.getByRole('grid', { name: 'Calendar' });
        expect(sepGrid).toHaveAttribute('data-week-rows', '5');
        expect(sepGrid.className).toContain('grid-rows-5');
        expect(screen.getAllByRole('gridcell')).toHaveLength(35);
    });

    it('renders all six event types and filters them via category toggles', () => {
        const app = makeApp();
        render(
            <CalendarView
                applications={[app]}
                onEdit={vi.fn()}
                initialMonth={new Date(2026, 7, 1)}
            />
        );

        expect(screen.getByText('Deadline: MIT')).toBeInTheDocument();
        expect(screen.getByText('Priority Deadline: MIT')).toBeInTheDocument();
        expect(screen.getByText('Decision Due: MIT')).toBeInTheDocument();
        expect(screen.getByText('Interview: Dr. Turing (MIT)')).toBeInTheDocument();
        expect(screen.getByText('Reminder: Send portfolio (MIT)')).toBeInTheDocument();
        expect(screen.getByText('Scholarship: Hertz Fellowship (MIT)')).toBeInTheDocument();

        // Toggle off Reminders
        const remindersToggle = screen.getByRole('button', { name: 'Reminders' });
        expect(remindersToggle).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(remindersToggle);
        expect(remindersToggle).toHaveAttribute('aria-pressed', 'false');
        expect(screen.queryByText('Reminder: Send portfolio (MIT)')).not.toBeInTheDocument();
    });

    it('opens date action popover on cell click, creates application with prefilled date, or adds reminder', () => {
        const onEdit = vi.fn();
        const onCreateApplication = vi.fn();
        const onAddReminder = vi.fn();
        const app = makeApp();

        render(
            <CalendarView
                applications={[app]}
                onEdit={onEdit}
                onCreateApplication={onCreateApplication}
                onAddReminder={onAddReminder}
                initialMonth={new Date(2026, 7, 1)}
            />
        );

        // Clicking an event chip edits the application without opening the popover
        fireEvent.click(screen.getByText('Deadline: MIT'));
        expect(onEdit).toHaveBeenCalledWith(app);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Clicking a day cell opens the quick action popover
        const cell = screen.getByRole('gridcell', { name: /August 12, 2026/i });
        fireEvent.click(cell);
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        // Escape closes the popover
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Re-open via keyboard Enter and create application
        fireEvent.keyDown(cell, { key: 'Enter' });
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /New Application with Deadline/i }));
        expect(onCreateApplication).toHaveBeenCalledWith('2026-08-12');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Re-open and add a reminder
        fireEvent.click(cell);
        fireEvent.change(screen.getByLabelText('Reminder note'), {
            target: { value: 'Follow up with Dr. Turing' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Add Reminder' }));
        expect(onAddReminder).toHaveBeenCalledWith(
            'app-1',
            expect.objectContaining({
                text: 'Follow up with Dr. Turing',
                date: '2026-08-12',
                completed: false,
            })
        );
    });
});
