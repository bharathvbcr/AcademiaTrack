import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import TimelineView from '../TimelineView';
import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    DocumentStatus,
    ProgramType,
    TestStatus,
} from '../../types';

function makeApp(deadline: string): Application {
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
        status: ApplicationStatus.InProgress,
        deadline,
        preferredDeadline: null,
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
        facultyContacts: [],
        notes: '',
        englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
        gre: { status: TestStatus.NotApplicable },
    };
}

describe('TimelineView', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('offsets month gridlines and the Today marker by SIDEBAR_WIDTH (200px)', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-15T12:00:00'));

        render(<TimelineView applications={[makeApp('2026-12-15')]} onEdit={vi.fn()} />);

        // SIDEBAR_WIDTH = 200, MONTH_WIDTH = 120
        // Gridline 0 should sit at 200 + 120 = 320px; gridline 1 at 200 + 240 = 440px
        const gridline0 = screen.getByTestId('timeline-gridline-0');
        const gridline1 = screen.getByTestId('timeline-gridline-1');
        expect(gridline0.style.left).toBe('320px');
        expect(gridline1.style.left).toBe('440px');

        // Today marker must be offset by SIDEBAR_WIDTH (200px) + todayX (> 200px)
        const todayLine = screen.getByTestId('timeline-today-line');
        const todayLeft = parseFloat(todayLine.style.left);
        expect(todayLeft).toBeGreaterThan(200);
    });
});
