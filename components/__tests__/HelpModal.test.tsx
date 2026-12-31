import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HelpModal from '../HelpModal';

vi.mock('../../hooks/useLockBodyScroll', () => ({
    useLockBodyScroll: vi.fn(),
}));

describe('HelpModal', () => {
    const mockOnClose = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('does not render when closed', () => {
        render(<HelpModal isOpen={false} onClose={mockOnClose} />);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('renders a keyboard-focusable scrollable documentation region', () => {
        render(<HelpModal isOpen={true} onClose={mockOnClose} />);

        const region = screen.getByRole('region', { name: 'Help documentation content' });
        expect(region).toBeInTheDocument();
        expect(region).toHaveAttribute('tabindex', '0');
    });

    it('switches documentation tabs and closes on escape', async () => {
        render(<HelpModal isOpen={true} onClose={mockOnClose} />);

        fireEvent.click(screen.getByRole('button', { name: /FAQ/i }));
        expect(await screen.findByText('Where is my data stored?')).toBeInTheDocument();

        const region = screen.getByRole('region', { name: 'Help documentation content' });
        region.focus();
        fireEvent.keyDown(region, { key: 'Escape' });
        expect(mockOnClose).toHaveBeenCalledTimes(1);
    });
});
