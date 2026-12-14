import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  id: 'app-1',
  universityName: 'MIT',
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 0,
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
  notes: '',
  tags: [],
  customFields: {},
  ...overrides,
});

describe('App consolidated search and filter pipeline', () => {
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

  it('spawns zero Web Workers on startup', () => {
    const workerSpy = vi.fn();
    vi.stubGlobal('Worker', workerSpy);

    try {
      render(
        <CommandProvider>
          <App />
        </CommandProvider>
      );
      expect(workerSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves active useAdvancedFilter rules when header AdvancedSearchBar is used', async () => {
    const apps = [
      makeApp({
        id: 'app-1',
        universityName: 'MIT',
        programName: 'Computer Science',
        status: ApplicationStatus.Submitted,
      }),
      makeApp({
        id: 'app-2',
        universityName: 'MIT Media Lab',
        programName: 'Computer Science',
        status: ApplicationStatus.NotStarted,
      }),
      makeApp({
        id: 'app-3',
        universityName: 'Stanford',
        programName: 'Physics',
        status: ApplicationStatus.Submitted,
      }),
    ];

    localStorage.setItem('phd-applications', JSON.stringify(apps));
    localStorage.setItem(
      'saved-filters',
      JSON.stringify([
        {
          id: 'filter-submitted',
          name: 'Submitted Only',
          filter: {
            id: 'root',
            operator: 'AND',
            conditions: [
              { field: 'status', operator: 'equals', value: ApplicationStatus.Submitted },
            ],
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    // Wait for applications to load
    await screen.findByText('MIT Media Lab');

    // Activate saved filter via Command Palette (Ctrl+K)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const filterOption = await screen.findByText(/Filter: Submitted Only/i);
    fireEvent.click(filterOption);

    // Only Submitted applications remain
    await waitFor(() => {
      expect(screen.queryByText('MIT Media Lab')).not.toBeInTheDocument();
      expect(screen.getByText('MIT')).toBeInTheDocument();
      expect(screen.getByText('Stanford')).toBeInTheDocument();
    });

    // Now enter header search query "MIT" — should match ONLY MIT (not MIT Media Lab, not Stanford)
    const headerSearch = screen.getByLabelText('Advanced search');
    fireEvent.change(headerSearch, { target: { value: 'MIT' } });

    await waitFor(() => {
      expect(screen.getByText('MIT')).toBeInTheDocument();
      expect(screen.queryByText('Stanford')).not.toBeInTheDocument();
      expect(screen.queryByText('MIT Media Lab')).not.toBeInTheDocument();
    });
  }, 15000);

  it('updates list search results immediately after editing an application without stale entries', async () => {
    const apps = [
      makeApp({
        id: 'app-1',
        universityName: 'Harvard University',
        programName: 'Robotics',
      }),
      makeApp({
        id: 'app-2',
        universityName: 'Yale University',
        programName: 'Physics',
      }),
    ];

    localStorage.setItem('phd-applications', JSON.stringify(apps));

    render(
      <CommandProvider>
        <App />
      </CommandProvider>
    );

    await screen.findByText('Harvard University');

    const listFilter = screen.getByLabelText('Filter applications in list');
    fireEvent.change(listFilter, { target: { value: 'Harvard' } });

    await waitFor(() => {
      expect(screen.getByText('Harvard University')).toBeInTheDocument();
      expect(screen.queryByText('Yale University')).not.toBeInTheDocument();
    });

    // Rename Harvard University to Princeton University via context menu while "Harvard" list search is active
    fireEvent.contextMenu(screen.getByRole('button', { name: /Application for Harvard University/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename university' }));
    const uniInput = await screen.findByDisplayValue('Harvard University');
    fireEvent.change(uniInput, { target: { value: 'Princeton University' } });
    fireEvent.click(screen.getByRole('button', { name: /^Rename$/i }));

    // Immediately disappears from "Harvard" list search (zero stale entry)
    await waitFor(() => {
      expect(screen.queryByText('Harvard University')).not.toBeInTheDocument();
      expect(screen.queryByText('Princeton University')).not.toBeInTheDocument();
    });

    // Changing search to "Princeton" immediately finds the edited record
    fireEvent.change(listFilter, { target: { value: 'Princeton' } });
    await waitFor(() => {
      expect(screen.getByText('Princeton University')).toBeInTheDocument();
    });
  }, 15000);
});
