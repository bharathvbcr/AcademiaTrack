import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import SettingsModal from '../SettingsModal';
import ApplicationModal from '../ApplicationModal';
import { CommandProvider } from '../../contexts/CommandContext';
import { ProgramType } from '../../types';
import { SAMPLE_DATA_TAG } from '../../utils/sampleApplications';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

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

const renderApp = () =>
  render(
    <CommandProvider>
      <App />
    </CommandProvider>
  );

describe('OnboardingWizard and workspace setup flows', () => {
  it('opens Step 1 on a fresh workspace without stacked empty cards or full header chrome', async () => {
    renderApp();

    expect(await screen.findByRole('heading', { name: 'Configure your workspace defaults' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'View tabs' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search applications...')).not.toBeInTheDocument();
    expect(screen.queryByText('Welcome to AcademiaTrack')).not.toBeInTheDocument();
    expect(screen.queryByText('No applications yet')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip Setup' })).toBeInTheDocument();
  });

  it('persists defaultProgramType, prefills Step 2 from selected template, adds an application, and finishes into chosen view', async () => {
    const { unmount } = renderApp();

    await screen.findByRole('heading', { name: 'Configure your workspace defaults' });

    // Select Master's as default program type -> auto-matches Master's with Funding ($60 fee)
    fireEvent.click(screen.getByRole('radio', { name: ProgramType.Masters }));
    expect(JSON.parse(localStorage.getItem('default-program-type') || 'null')).toBe(ProgramType.Masters);

    // Go to Step 2
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(await screen.findByRole('heading', { name: 'Add your first application' })).toBeInTheDocument();

    // Verify Step 2 fee is prefilled from Master's with Funding template ($60)
    const feeInput = screen.getByLabelText('Application Fee ($)') as HTMLInputElement;
    expect(feeInput.value).toBe('60');

    // Fill 4-field form and submit
    fireEvent.change(screen.getByLabelText('University Name'), { target: { value: 'MIT' } });
    fireEvent.change(screen.getByLabelText('Program Name'), { target: { value: 'EECS' } });
    fireEvent.change(screen.getByLabelText('Deadline (optional)'), { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Program' }));

    const feedbackMatches = await screen.findAllByText(/Added MIT — EECS/i);
    expect(feedbackMatches.length).toBeGreaterThanOrEqual(1);

    // Advance to Step 3 and choose Kanban view
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(await screen.findByRole('heading', { name: 'Review setup and choose your view' })).toBeInTheDocument();
    expect(screen.getByText('1 application')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Kanban Board/i }));
    fireEvent.click(screen.getByRole('button', { name: /Open Workspace/i }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Workspace setup wizard' })).not.toBeInTheDocument();
    });
    expect(JSON.parse(localStorage.getItem('onboarding-completed') || 'false')).toBe(true);
    expect(JSON.parse(localStorage.getItem('view-mode') || 'null')).toBe('kanban');

    // Reloading the app should not reopen OnboardingWizard
    unmount();
    renderApp();
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Workspace setup wizard' })).not.toBeInTheDocument();
    });
  });

  it('skips setup from any step, persists onboarding-completed, and shows a single compact empty state with direct actions', async () => {
    const { unmount } = renderApp();

    await screen.findByRole('heading', { name: 'Configure your workspace defaults' });
    fireEvent.click(screen.getByRole('button', { name: 'Skip Setup' }));

    expect(await screen.findByText('No applications yet')).toBeInTheDocument();
    expect(screen.queryByText('Welcome to AcademiaTrack')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add New/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Quick Capture' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('onboarding-completed') || 'false')).toBe(true);

    // Reloading stays in compact empty state and does not restart wizard
    unmount();
    renderApp();
    expect(await screen.findByText('No applications yet')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Workspace setup wizard' })).not.toBeInTheDocument();
  });

  it('loads clearly tagged sample data and removes only sample records without affecting manually added applications', async () => {
    renderApp();

    await screen.findByRole('heading', { name: 'Configure your workspace defaults' });
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    // Add 1 manual application
    fireEvent.change(screen.getByLabelText('University Name'), { target: { value: 'Manual University' } });
    fireEvent.change(screen.getByLabelText('Program Name'), { target: { value: 'Bioinformatics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Program' }));

    // Also load sample workspace
    fireEvent.click(screen.getByRole('button', { name: 'Load Sample' }));
    await waitFor(() => {
      expect(screen.getByText(/3 tagged sample programs loaded/i)).toBeInTheDocument();
    });

    // Finish setup in List view
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    fireEvent.click(screen.getByRole('button', { name: /Open Workspace/i }));

    expect(await screen.findByText(/Sample workspace active/i)).toBeInTheDocument();
    expect(screen.getByText('Manual University')).toBeInTheDocument();
    expect(screen.getByText('Stanford University')).toBeInTheDocument();
    expect(screen.getAllByText(SAMPLE_DATA_TAG).length).toBeGreaterThanOrEqual(1);

    // Click Remove Sample Data -> sample records removed, manual record preserved
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sample Data' }));

    await waitFor(() => {
      expect(screen.queryByText('Stanford University')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Manual University')).toBeInTheDocument();
    expect(screen.queryByText(/Sample workspace active/i)).not.toBeInTheDocument();
  });

  it('allows creating a custom template in SettingsModal and using it in ApplicationModal', async () => {
    const { rerender } = render(
      <CommandProvider>
        <SettingsModal isOpen onClose={vi.fn()} initialTab="general" />
        <ApplicationModal isOpen={false} onClose={vi.fn()} onSave={vi.fn()} applications={[]} />
      </CommandProvider>
    );

    // Create a custom template in SettingsModal
    fireEvent.click(screen.getByText('New Template'));
    fireEvent.change(screen.getByLabelText('Template Name'), { target: { value: 'Custom Robotics PhD' } });
    fireEvent.change(screen.getByLabelText('Default Application Fee ($)'), { target: { value: '95' } });
    const saveBtn = screen.getByText('Save Template');
    fireEvent.submit(saveBtn.closest('form')!);

    expect(screen.getByText('Custom Robotics PhD')).toBeInTheDocument();

    // Open already-mounted ApplicationModal and verify the new custom template is immediately available
    rerender(
      <CommandProvider>
        <SettingsModal isOpen={false} onClose={vi.fn()} initialTab="general" />
        <ApplicationModal isOpen onClose={vi.fn()} onSave={vi.fn()} applications={[]} />
      </CommandProvider>
    );

    const templateSelect = document.getElementById('application-template') as HTMLSelectElement | null;
    expect(templateSelect).not.toBeNull();
    expect(Array.from(templateSelect!.options).map(o => o.text)).toContain('Custom Robotics PhD');
  });

  it('allows restarting onboarding from SettingsModal and HelpModal', async () => {
    localStorage.setItem('onboarding-completed', JSON.stringify(true));
    renderApp();

    // Open HelpModal from minimal header and click Restart Onboarding
    fireEvent.click(await screen.findByLabelText('Help and documentation'));
    fireEvent.click(await screen.findByText('Restart Onboarding', {}, { timeout: 5000 }));
    expect(await screen.findByText('Configure your workspace defaults')).toBeInTheDocument();

    // Skip again, then reopen from SettingsModal
    fireEvent.click(screen.getByText('Skip Setup'));
    fireEvent.click(await screen.findByLabelText('Open settings'));
    const generalButtons = await screen.findAllByText(/^general$/i, {}, { timeout: 5000 });
    fireEvent.click(generalButtons[0]);
    fireEvent.click(screen.getByText('Restart Onboarding'));
    expect(await screen.findByText('Configure your workspace defaults')).toBeInTheDocument();
  });
});
