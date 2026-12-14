import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsModal from '../SettingsModal';
import ApplicationModal from '../ApplicationModal';
import { CommandProvider } from '../../contexts/CommandContext';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

vi.mock('../../utils/locationService', () => ({
  searchLocation: vi.fn().mockResolvedValue([]),
  getLocationTimezone: vi.fn().mockResolvedValue({ timezone: 'UTC', utcOffset: 0 }),
}));

const sampleApp: Application = {
  id: 'app-template-source',
  universityName: 'Carnegie Mellon University',
  programName: 'MS in Machine Learning',
  programType: ProgramType.Masters,
  department: 'Machine Learning',
  location: 'Pittsburgh, PA',
  isR1: true,
  universityRanking: '5',
  departmentRanking: '1',
  status: ApplicationStatus.InProgress,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 100,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  documents: {
    cv: { required: true, status: DocumentStatus.Submitted, submitted: '2026-10-01' },
    statementOfPurpose: { required: true, status: DocumentStatus.Drafting, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.Waived },
  englishTest: { type: 'TOEFL', status: TestStatus.Required },
  facultyContacts: [],
  recommenders: [],
  reminders: [],
  notes: '',
};

describe('Template management and cross-component sync', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it('creates, edits, and deletes custom templates in SettingsModal and syncs immediately to ApplicationModal', async () => {
    render(
      <CommandProvider>
        <SettingsModal isOpen onClose={vi.fn()} initialTab="general" />
        <ApplicationModal
          isOpen
          onClose={vi.fn()}
          onSave={vi.fn()}
          applications={[]}
        />
      </CommandProvider>
    );

    // Built-in templates are protected from deletion
    expect(screen.getByLabelText(/Built-in template PhD in Computer Science cannot be deleted/i)).toBeDisabled();
    expect(screen.getByLabelText(/Built-in template Master's with Funding cannot be deleted/i)).toBeDisabled();

    // Create a custom template
    fireEvent.click(screen.getByText('New Template'));
    fireEvent.change(screen.getByLabelText(/Template Name/i), { target: { value: 'MS Data Science' } });
    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Data science track defaults' } });
    fireEvent.change(document.getElementById('template-program-type') as HTMLSelectElement, {
      target: { value: ProgramType.Masters },
    });
    fireEvent.change(screen.getByLabelText(/Default Application Fee/i), { target: { value: '95' } });
    fireEvent.click(screen.getByText('Save Template'));

    // Immediately appears in SettingsModal AND in mounted ApplicationModal select without reload
    expect(screen.getAllByText('MS Data Science').length).toBeGreaterThanOrEqual(2);
    const templateSelect = screen.getByLabelText('Application Template') as HTMLSelectElement;
    await waitFor(() => {
      expect(Array.from(templateSelect.options).some(opt => opt.text === 'MS Data Science')).toBe(true);
    });

    // Persisted in localStorage under application-templates
    const saved = JSON.parse(localStorage.getItem('application-templates') || '[]');
    expect(saved.some((t: { name: string }) => t.name === 'MS Data Science')).toBe(true);

    // Edit the custom template
    fireEvent.click(screen.getByLabelText(/Edit template MS Data Science/i));
    fireEvent.change(screen.getByLabelText(/Template Name/i), { target: { value: 'MS Data Science Updated' } });
    fireEvent.click(screen.getByText('Update Template'));

    expect(screen.getAllByText('MS Data Science Updated').length).toBeGreaterThanOrEqual(2);
    await waitFor(() => {
      expect(Array.from(templateSelect.options).some(opt => opt.text === 'MS Data Science Updated')).toBe(true);
    });

    // Delete the custom template
    fireEvent.click(screen.getByLabelText(/Delete template MS Data Science Updated/i));
    expect(screen.queryByText('MS Data Science Updated')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(Array.from(templateSelect.options).some(opt => opt.text === 'MS Data Science Updated')).toBe(false);
    });
  });

  it('saves an existing application as a template with validation and toast feedback and syncs to SettingsModal', async () => {
    const onShowToast = vi.fn();
    render(
      <CommandProvider>
        <ApplicationModal
          isOpen
          onClose={vi.fn()}
          onSave={vi.fn()}
          onShowToast={onShowToast}
          applicationToEdit={sampleApp}
          applications={[sampleApp]}
        />
        <SettingsModal isOpen onClose={vi.fn()} initialTab="general" />
      </CommandProvider>
    );

    fireEvent.click(screen.getByLabelText(/Save current application as a reusable template/i));

    // Empty name validation
    fireEvent.click(screen.getByText('Save Template'));
    expect(screen.getByText('Please enter a template name.')).toBeInTheDocument();

    // Enter valid name and confirm
    fireEvent.change(screen.getByLabelText('Template Name'), { target: { value: 'CMU ML Track' } });
    fireEvent.click(screen.getByText('Save Template'));

    expect(onShowToast).toHaveBeenCalledWith(
      'success',
      expect.stringContaining('CMU ML Track'),
      'Template Saved'
    );

    // Immediately appears in SettingsModal without reload
    await waitFor(() => {
      expect(screen.getByText('CMU ML Track')).toBeInTheDocument();
    });
  });
});
