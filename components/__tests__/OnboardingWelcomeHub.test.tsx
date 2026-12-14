import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { CommandProvider } from '../../contexts/CommandContext';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

describe('First-run OnboardingWelcomeHub and empty states', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it('renders a single OnboardingWelcomeHub with zero stacked EmptyState cards on first run', async () => {
    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    const welcomeHeadings = await screen.findAllByText('Welcome to AcademiaTrack');
    expect(welcomeHeadings).toHaveLength(1);
    expect(screen.queryByText('No applications yet')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Add Your First Application/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Import CSV or JSON/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Load Sample Data/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start application from PhD in Computer Science template/i })).toBeInTheDocument();
  });

  it('triggers the shared file import input when clicking Import CSV or JSON', async () => {
    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    const fileInput = document.getElementById('file-import') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    const clickSpy = vi.spyOn(fileInput, 'click');

    fireEvent.click(await screen.findByRole('button', { name: /Import CSV or JSON/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('opens ApplicationModal with starter template defaults applied when clicking a template card', async () => {
    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    fireEvent.click(
      await screen.findByRole('button', { name: /Start application from PhD in Computer Science template/i })
    );

    const templateSelect = await screen.findByLabelText('Application Template') as HTMLSelectElement;
    await waitFor(() => {
      expect(templateSelect.value).toBe('phd-cs');
    });

    const feeInput = document.getElementById('applicationFee') as HTMLInputElement;
    expect(feeInput).not.toBeNull();
    expect(feeInput.value).toBe('75');
  });

  it('loads sample data, shows populated dashboard and list, supports Ctrl+Z undo, and shows filter empty state', async () => {
    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Load Sample Data/i }));

    expect(await screen.findByText('Stanford University')).toBeInTheDocument();
    expect(screen.getByText('Massachusetts Institute of Technology')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Load Sample Data/i })).not.toBeInTheDocument();
    expect(await screen.findByText('Total Applications')).toBeInTheDocument();

    // Filter to zero results -> must render filter empty state, not welcome hub
    const searchInput = screen.getByLabelText('Filter applications in list');
    fireEvent.change(searchInput, { target: { value: 'zzzz-no-match-university' } });

    expect(await screen.findByText('No matching applications found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Load Sample Data/i })).not.toBeInTheDocument();

    // Clear filter and undo via Ctrl+Z
    fireEvent.change(searchInput, { target: { value: '' } });
    expect((await screen.findAllByText('Stanford University')).length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    expect(await screen.findByRole('button', { name: /Load Sample Data/i })).toBeInTheDocument();
    expect(screen.queryByText('Stanford University')).not.toBeInTheDocument();
  });
});
