import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import QuickCaptureModal, { QUICK_CAPTURE_DRAFT_KEY } from '../QuickCaptureModal';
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
        window.sessionStorage.clear();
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

    it('closes immediately on backdrop click when clean', () => {
        const { container } = render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        const dialog = container.querySelector('dialog')!;
        fireEvent.mouseDown(dialog);
        fireEvent.click(dialog);
        expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('prompts before discarding unsaved input on Escape and backdrop click, and stacks Escape', async () => {
        const { container } = render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        const quickCaptureDialog = container.querySelector('dialog')!;
        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'Stanford, PhD in CS' } });

        // Escape opens confirmation instead of closing immediately
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(mockOnClose).not.toHaveBeenCalled();
        expect(screen.getByText('Discard quick capture?')).toBeInTheDocument();

        // ConfirmationModal renders as a top-layer native alertdialog above QuickCaptureModal
        const confirmDialog = screen.getByRole('alertdialog', { name: 'Discard quick capture?' });
        expect(confirmDialog.tagName).toBe('DIALOG');
        expect(confirmDialog).toHaveAttribute('open');

        // Pressing Escape inside the confirmation dismisses only the confirmation
        fireEvent.keyDown(document, { key: 'Escape' });
        await waitFor(() => {
            expect(screen.queryByText('Discard quick capture?')).not.toBeInTheDocument();
        });
        expect(mockOnClose).not.toHaveBeenCalled();

        // Backdrop click opens confirmation again
        fireEvent.mouseDown(quickCaptureDialog);
        fireEvent.click(quickCaptureDialog);
        expect(screen.getByText('Discard quick capture?')).toBeInTheDocument();

        // Confirming discard clears sessionStorage draft and closes modal
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
        expect(mockOnClose).toHaveBeenCalledTimes(1);
        expect(window.sessionStorage.getItem(QUICK_CAPTURE_DRAFT_KEY)).toBeNull();
    });

    it('persists non-empty drafts to sessionStorage and restores on reopen', () => {
        const { rerender } = render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'Berkeley, PhD in EECS' } });

        expect(window.sessionStorage.getItem(QUICK_CAPTURE_DRAFT_KEY)).toBe('Berkeley, PhD in EECS');

        // Simulate external close without discard (e.g. unmount/remount) and reopen
        rerender(<QuickCaptureModal isOpen={false} onClose={mockOnClose} onSave={mockOnSave} />);
        rerender(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        expect(screen.getByPlaceholderText(/e.g. Stanford University/i)).toHaveValue('Berkeley, PhD in EECS');
        expect(screen.getByText('Draft restored')).toBeInTheDocument();
    });

    it('handles sessionStorage errors gracefully without blocking input', () => {
        const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('SecurityError');
        });

        try {
            render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);
            const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
            fireEvent.change(input, { target: { value: 'CMU, PhD in Robotics' } });
            expect(input).toHaveValue('CMU, PhD in Robotics');
        } finally {
            setItemSpy.mockRestore();
            getItemSpy.mockRestore();
        }
    });

    it('parses input correctly and submits, clearing the saved draft', async () => {
        // Mock location service response
        (locationService.searchLocation as any).mockResolvedValue([
            { city: 'Cambridge', state: 'MA', country: 'USA' }
        ]);

        render(<QuickCaptureModal isOpen={true} onClose={mockOnClose} onSave={mockOnSave} />);

        const input = screen.getByPlaceholderText(/e.g. Stanford University/i);
        fireEvent.change(input, { target: { value: 'MIT, PhD, in Computer Science, Dec 15' } });
        expect(window.sessionStorage.getItem(QUICK_CAPTURE_DRAFT_KEY)).toBe('MIT, PhD, in Computer Science, Dec 15');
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
        expect(window.sessionStorage.getItem(QUICK_CAPTURE_DRAFT_KEY)).toBeNull();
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
