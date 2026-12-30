import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { CommandProvider } from '../../contexts/CommandContext';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application>): Application => ({
  id: overrides.id ?? 'app-1',
  universityName: overrides.universityName ?? 'Stanford University',
  programName: overrides.programName ?? 'Computer Science',
  programType: ProgramType.PhD,
  department: overrides.department ?? 'CS',
  location: overrides.location ?? 'Palo Alto, CA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: overrides.status ?? ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: [],
  recommenders: [],
  reminders: [],
  notes: overrides.notes ?? '',
  tags: overrides.tags ?? [],
  customFields: {},
  ...overrides,
});

describe('App search and filter composition', () => {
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

  afterEach(() => {
    localStorage.clear();
  });

  it('refreshes indexed search results automatically when an application is edited during an active list search', async () => {
    const initialApps = [
      makeApp({ id: '1', universityName: 'Stanford University', programName: 'Computer Science', notes: 'quantum lab' }),
      makeApp({ id: '2', universityName: 'MIT', programName: 'EECS', notes: 'robotics lab' }),
    ];
    localStorage.setItem('phd-applications', JSON.stringify(initialApps));

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    // Wait for both cards to appear
    expect(await screen.findByText('Stanford University')).toBeInTheDocument();
    expect(screen.getByText('MIT')).toBeInTheDocument();

    // Filter list by "quantum" (debounced 200ms)
    const listFilter = screen.getByLabelText('Filter applications in list');
    fireEvent.change(listFilter, { target: { value: 'quantum' } });

    await waitFor(() => {
      expect(screen.getByText('Stanford University')).toBeInTheDocument();
      expect(screen.queryByText('MIT')).not.toBeInTheDocument();
    }, { timeout: 5000 });

    // Edit Stanford University via clicking the card -> change university name to "Quantum State" and clear "quantum" from notes,
    // or rename "Stanford University" -> "Caltech" (removing "stanford" & changing notes)
    // Open context menu on Stanford University and rename university to verify index revision refreshes search results
    const stanfordCard = screen.getByRole('button', { name: /Stanford University, Computer Science/i });
    fireEvent.contextMenu(stanfordCard);

    const renameOption = await screen.findByRole('button', { name: /Rename University/i });
    fireEvent.click(renameOption);

    const renameInput = await screen.findByDisplayValue('Stanford University');
    fireEvent.change(renameInput, { target: { value: 'Caltech' } });
    fireEvent.submit(renameInput.closest('form')!);

    // Still searching "quantum" (which is in notes) -> renamed card "Caltech" should appear immediately with updated data
    await waitFor(() => {
      expect(screen.getByText('Caltech')).toBeInTheDocument();
      expect(screen.queryByText('Stanford University')).not.toBeInTheDocument();
    }, { timeout: 5000 });

    // Now search for "caltech" -> index was updated incrementally so "Caltech" is found!
    fireEvent.change(listFilter, { target: { value: 'caltech' } });
    await waitFor(() => {
      expect(screen.getByText('Caltech')).toBeInTheDocument();
      expect(screen.queryByText('MIT')).not.toBeInTheDocument();
    }, { timeout: 5000 });

    // Searching old name "stanford" returns no matches (stale terms were removed)
    fireEvent.change(listFilter, { target: { value: 'stanford' } });
    await waitFor(() => {
      expect(screen.queryByText('Caltech')).not.toBeInTheDocument();
      expect(screen.getByText('No matching applications found')).toBeInTheDocument();
    }, { timeout: 5000 });
  });

  it('preserves active advanced filter rules when AdvancedSearchBar runs a query', async () => {
    const initialApps = [
      makeApp({ id: '1', universityName: 'Stanford University', programName: 'Computer Science', status: ApplicationStatus.Submitted }),
      makeApp({ id: '2', universityName: 'Stanford Medical', programName: 'Bioengineering', status: ApplicationStatus.NotStarted }),
      makeApp({ id: '3', universityName: 'MIT', programName: 'Computer Science', status: ApplicationStatus.Submitted }),
    ];
    localStorage.setItem('phd-applications', JSON.stringify(initialApps));
    localStorage.setItem(
      'saved-filters',
      JSON.stringify([
        {
          id: 'submitted-only',
          name: 'Submitted Only',
          createdAt: new Date().toISOString(),
          filter: {
            id: 'group-1',
            operator: 'AND',
            conditions: [
              { field: 'status', operator: 'equals', value: ApplicationStatus.Submitted },
            ],
          },
        },
      ])
    );

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    expect(await screen.findByText('Stanford University')).toBeInTheDocument();
    expect(screen.getByText('Stanford Medical')).toBeInTheDocument();

    // Open Advanced Filter Builder via command palette
    act(() => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    });

    const filterCmd = await screen.findByText(/Advanced Filter/i);
    fireEvent.click(filterCmd);

    // Load the saved "Submitted Only" filter
    const loadFilterBtn = await screen.findByRole('button', { name: 'Load filter: Submitted Only' });
    fireEvent.click(loadFilterBtn);

    // Close the filter modal with Escape
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    // Verify filter alone hides "Stanford Medical" (NotStarted)
    await waitFor(() => {
      expect(screen.getByText('Stanford University')).toBeInTheDocument();
      expect(screen.getByText('MIT')).toBeInTheDocument();
      expect(screen.queryByText('Stanford Medical')).not.toBeInTheDocument();
    });

    // Now run a header AdvancedSearchBar query for "Stanford"
    const headerSearch = screen.getByRole('combobox', { name: 'Advanced search' });
    fireEvent.change(headerSearch, { target: { value: 'Stanford' } });

    // Only "Stanford University" (Submitted + matches "Stanford") should appear;
    // "Stanford Medical" (NotStarted) must remain filtered out!
    await waitFor(() => {
      expect(screen.getByText('Stanford University')).toBeInTheDocument();
      expect(screen.queryByText('MIT')).not.toBeInTheDocument();
      expect(screen.queryByText('Stanford Medical')).not.toBeInTheDocument();
    }, { timeout: 5000 });
  });
});
