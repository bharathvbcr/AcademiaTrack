import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExportConfigModal from '../ExportConfigModal';
import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    DocumentStatus,
    ProgramType,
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
        status: ApplicationStatus.InProgress,
        deadline: '2026-12-15',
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
        ...overrides,
    };
}

describe('ExportConfigModal', () => {
    it('preselects ICS when initialFormat is ics and renders ICS options instead of field checkboxes', () => {
        const onExport = vi.fn();
        const onClose = vi.fn();

        render(
            <ExportConfigModal
                isOpen={true}
                onClose={onClose}
                applications={[makeApp()]}
                initialFormat="ics"
                onExport={onExport}
            />
        );

        expect(screen.getByText('Calendar (.ics) Options')).toBeInTheDocument();
        expect(screen.queryByText('Select Fields to Export')).not.toBeInTheDocument();

        const excludeClosed = screen.getByLabelText(/Exclude closed deadlines/i) as HTMLInputElement;
        const includeAlarms = screen.getByLabelText(/Include VALARM alerts/i) as HTMLInputElement;
        const includeContacts = screen.getByLabelText(/Include faculty contact details/i) as HTMLInputElement;

        expect(excludeClosed.checked).toBe(true);
        expect(includeAlarms.checked).toBe(true);
        expect(includeContacts.checked).toBe(false);

        fireEvent.click(includeContacts);
        expect(includeContacts.checked).toBe(true);

        fireEvent.click(screen.getByRole('button', { name: /Export Calendar/i }));
        expect(onExport).toHaveBeenCalledWith('ics', [], {
            excludeClosedDeadlines: true,
            includeAlarms: true,
            includeContactDetails: true,
        });
        expect(onClose).toHaveBeenCalled();
    });
});
