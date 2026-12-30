import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import QuickCaptureModal from '../QuickCaptureModal';
import { Application, ProgramType, ApplicationStatus } from '../../types';
import * as locationService from '../../utils/locationService';

// Mock the location service
vi.mock('../../utils/locationService', () => ({
    searchLocation: vi.fn(),
}));

// Mock useLockBodyScroll
vi.mock('../../hooks/useLockBodyScroll', () => ({
    useLockBodyScroll: vi.fn(),
}));

const mockOnClose = vi.fn();
const mockOnSave = vi.fn();

describe('QuickCaptureModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('does not render when closed', () => {
        render(<QuickCaptureModal isOpen={false} onClose={mockOnClose} onSave={mockOnSave} />);
        expect(screen.queryByText('Quick Capture')).not.toBeInTheDocument();
    });

    it('renders correctly when open', () => {
        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        expect(screen.getByText('Quick Capture')).toBeInTheDocument();
        expect(screen.getByPlaceholderText(/e.g. Stanford University/i)).toBeInTheDocument();
    });

    it('closes on escape key', () => {
        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(mockOnClose).toHaveBeenCalled();
    });

    it('parses input correctly and submits', async () => {
        // Mock location service response
        (locationService.searchLocation as any).mockResolvedValue([
            { city: 'Cambridge', state: 'MA', country: 'USA' }
        ]);

        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'MIT, PhD, in Computer Science, Dec 15' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(expect.objectContaining({
                universityName: 'MIT',
                programType: ProgramType.PhD,
                programName: 'Computer Science', // logic strips "in "
                department: 'Computer Science',
                location: 'Cambridge, MA, USA',
                status: ApplicationStatus.NotStarted
            }));
        });
    });

    it('parses Masters programs correctly', async () => {
        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'Stanford, MS, in Data Science' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalled();
            const calledArg = mockOnSave.mock.calls[0][0];
            expect(calledArg.programType).toBe(ProgramType.Masters);
            expect(calledArg.programName).toBe('Data Science');
        });
    });

    it('sets 0 ranking defaults and produces fresh nested objects across captures', async () => {
        (locationService.searchLocation as any).mockResolvedValue([]);

        const { rerender } = render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'Cornell, PhD' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledTimes(1);
        });

        rerender(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        fireEvent.change(input, { target: { value: 'Columbia, PhD' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledTimes(2);
        });

        const firstApp: Application = mockOnSave.mock.calls[0][0];
        const secondApp: Application = mockOnSave.mock.calls[1][0];

        expect(firstApp.universityRanking).toBe('0');
        expect(firstApp.departmentRanking).toBe('0');
        expect(secondApp.universityRanking).toBe('0');
        expect(secondApp.departmentRanking).toBe('0');
        expect(firstApp.documents).not.toBe(secondApp.documents);
        expect(firstApp.documents.cv).not.toBe(secondApp.documents.cv);
        expect(firstApp.financialOffer).not.toBe(secondApp.financialOffer);
        expect(firstApp.customFields).not.toBe(secondApp.customFields);
        expect(firstApp.facultyContacts).not.toBe(secondApp.facultyContacts);
    });

    it('parses explicit YYYY-MM-DD deadlines directly without appending current year', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        vi.setSystemTime(new Date(2026, 11, 14, 23, 30, 0));

        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'CMU, PhD, in Robotics, 2027-01-15' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(expect.objectContaining({
                universityName: 'CMU',
                deadline: '2027-01-15',
            }));
        });
    });

    it('serializes month/day deadlines using local calendar parts even late at night', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        vi.setSystemTime(new Date(2026, 11, 14, 23, 30, 0)); // Dec 14, 2026 23:30 local

        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'Berkeley, PhD, in EECS, Dec 14' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(expect.objectContaining({
                universityName: 'Berkeley',
                deadline: '2026-12-14',
            }));
        });
    });
});
