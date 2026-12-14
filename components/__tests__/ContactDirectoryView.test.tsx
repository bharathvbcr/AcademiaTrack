import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FacultyView from '../FacultyView';
import RecommendersView from '../RecommendersView';
import { formatLocalDate } from '../../utils/dateUtils';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  RecommenderStatus,
  TestStatus,
} from '../../types';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'Stanford',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'Stanford',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
  deadline: '2026-12-01',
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
  ...overrides,
});

const getTableRowTexts = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map(row => row.textContent || '');

describe('FacultyView via ContactDirectoryView', () => {
  const buildApps = (): Application[] => [
    makeApp({
      id: 'app-mit',
      universityName: 'MIT',
      programName: 'EECS PhD',
      facultyContacts: [
        {
          id: 'fac-z',
          name: 'Dr. Zoe',
          website: 'https://mit.edu/zoe',
          email: 'zoe@mit.edu',
          researchArea: 'Robotics',
          contactStatus: FacultyContactStatus.Replied,
          contactDate: '2026-09-15',
          interviewDate: null,
        },
      ],
    }),
    makeApp({
      id: 'app-caltech',
      universityName: 'Caltech',
      programName: 'CS PhD',
      facultyContacts: [
        {
          id: 'fac-a',
          name: 'Dr. Alan',
          website: '',
          email: 'alan@caltech.edu',
          researchArea: 'Systems',
          contactStatus: FacultyContactStatus.NotContacted,
          contactDate: null,
          interviewDate: null,
        },
        {
          id: 'fac-m',
          name: 'Dr. Maya',
          website: 'javascript:alert(1)',
          email: 'maya@caltech.edu',
          researchArea: 'NLP',
          contactStatus: FacultyContactStatus.Emailed,
          contactDate: '2026-08-01',
          interviewDate: null,
        },
      ],
    }),
  ];

  it('defaults to university asc sort, renders footer count, website links, and handles all 4 sort columns', () => {
    render(
      <FacultyView
        applications={buildApps()}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
      />
    );

    // Default sort: university asc (Caltech before MIT)
    let rows = getTableRowTexts();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('Caltech');
    expect(rows[2]).toContain('MIT');

    // Footer count bar
    expect(screen.getByText('Showing 3 of 3 faculty contacts')).toBeInTheDocument();

    // Website links: valid https preserved, javascript sanitized
    const visitLinks = screen.getAllByTitle('Visit Website');
    expect(visitLinks).toHaveLength(2);
    expect(visitLinks.some(link => link.getAttribute('href') === 'https://mit.edu/zoe')).toBe(true);
    expect(visitLinks.every(link => !link.getAttribute('href')?.startsWith('javascript:'))).toBe(true);

    // Toggle university desc
    fireEvent.click(screen.getByRole('button', { name: /University/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('MIT');

    // Sort by name asc / desc
    fireEvent.click(screen.getByRole('button', { name: /Faculty Name/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Alan');
    expect(rows[1]).toContain('Dr. Maya');
    expect(rows[2]).toContain('Dr. Zoe');

    fireEvent.click(screen.getByRole('button', { name: /Faculty Name/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Zoe');

    // Sort by status asc
    fireEvent.click(screen.getByRole('button', { name: /Status/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Maya'); // Emailed
    expect(rows[1]).toContain('Dr. Alan'); // Not Contacted
    expect(rows[2]).toContain('Dr. Zoe'); // Replied

    // Sort by contactDate asc (null date falls back to 0 -> first)
    fireEvent.click(screen.getByRole('button', { name: /Contact Date/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Alan');
    expect(rows[1]).toContain('Dr. Maya');
    expect(rows[2]).toContain('Dr. Zoe');
  });

  it('filters by status card, search query, and clears filters', () => {
    render(
      <FacultyView
        applications={buildApps()}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
      />
    );

    // Filter by status card
    fireEvent.click(screen.getByRole('button', { name: /Replied/i }));
    expect(getTableRowTexts()).toHaveLength(1);
    expect(screen.getByText('Dr. Zoe')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 3 faculty contacts')).toBeInTheDocument();

    // Clear Filter button
    fireEvent.click(screen.getByRole('button', { name: /Clear Filter/i }));
    expect(getTableRowTexts()).toHaveLength(3);

    // Search by research area
    const searchInput = screen.getByPlaceholderText(
      'Search faculty by name, university, research area, or email...'
    );
    fireEvent.change(searchInput, { target: { value: 'systems' } });
    expect(getTableRowTexts()).toHaveLength(1);
    expect(screen.getByText('Dr. Alan')).toBeInTheDocument();

    // Clear search button has title attribute in FacultyView
    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    expect(clearBtn).toHaveAttribute('title', 'Clear search');
    fireEvent.click(clearBtn);
    expect(getTableRowTexts()).toHaveLength(3);

    // Empty search results state
    fireEvent.change(searchInput, { target: { value: 'nonexistent-xyz' } });
    expect(screen.getByText('No faculty contacts match your search criteria.')).toBeInTheDocument();
  });

  it('updates status inline, opens application modal, and confirms delete', () => {
    const apps = buildApps();
    const updateApplication = vi.fn();
    const openModal = vi.fn();

    render(
      <FacultyView
        applications={apps}
        updateApplication={updateApplication}
        openModal={openModal}
      />
    );

    // Inline status update
    const select = screen.getByLabelText('Change contact status for Dr. Alan');
    fireEvent.change(select, { target: { value: FacultyContactStatus.PositiveReply } });
    expect(updateApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'app-caltech',
        facultyContacts: expect.arrayContaining([
          expect.objectContaining({ id: 'fac-a', contactStatus: FacultyContactStatus.PositiveReply }),
          expect.objectContaining({ id: 'fac-m', contactStatus: FacultyContactStatus.Emailed }),
        ]),
      })
    );

    // Open parent application modal
    fireEvent.click(screen.getByRole('button', { name: 'View application for Dr. Zoe' }));
    expect(openModal).toHaveBeenCalledWith(apps[0]);

    // Delete with confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Delete Dr. Alan' }));
    expect(screen.getByText('Delete faculty contact')).toBeInTheDocument();
    expect(screen.getByText('Remove Dr. Alan from Caltech?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(updateApplication).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'app-caltech',
        facultyContacts: [expect.objectContaining({ id: 'fac-m' })],
      })
    );
  });

  it('handles empty and missing facultyContacts arrays safely', () => {
    const appWithUndefined = { ...makeApp(), facultyContacts: undefined as unknown as Application['facultyContacts'] };
    render(
      <FacultyView
        applications={[appWithUndefined]}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
      />
    );

    expect(
      screen.getByText('No faculty contacts yet. Add faculty contacts to your applications to see them here.')
    ).toBeInTheDocument();
  });
});

describe('RecommendersView via ContactDirectoryView', () => {
  const buildApps = (): Application[] => [
    makeApp({
      id: 'app-z',
      universityName: 'Yale',
      programName: 'Bio PhD',
      deadline: null,
      recommenders: [
        {
          id: 'rec-null',
          name: 'Dr. Zara',
          title: 'Chair',
          email: 'zara@yale.edu',
          relationship: 'Mentor',
          status: RecommenderStatus.Submitted,
          dateRequested: null,
          dateSubmitted: null,
          notes: '',
        },
      ],
    }),
    makeApp({
      id: 'app-a',
      universityName: 'Berkeley',
      programName: 'CS PhD',
      deadline: '2026-11-15',
      recommenders: [
        {
          id: 'rec-early',
          name: 'Dr. Grace',
          title: 'Associate Professor',
          email: 'grace@berkeley.edu',
          relationship: 'Advisor',
          status: RecommenderStatus.Requested,
          dateRequested: null,
          dateSubmitted: null,
          notes: '',
        },
      ],
    }),
    makeApp({
      id: 'app-b',
      universityName: 'Harvard',
      programName: 'Stats PhD',
      deadline: '2026-12-20',
      recommenders: [
        {
          id: 'rec-late',
          name: 'Dr. Ben',
          title: 'Principal Scientist',
          email: 'ben@harvard.edu',
          relationship: 'Manager',
          status: RecommenderStatus.NotStarted,
          dateRequested: null,
          dateSubmitted: null,
          notes: '',
        },
      ],
    }),
  ];

  it('defaults to deadline asc with null last, renders sr-only labels and formatted dates, and sorts all 4 columns', () => {
    render(
      <RecommendersView
        applications={buildApps()}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
      />
    );

    // Default sort: deadline asc (Nov 15, Dec 20, null/MAX_VALUE last)
    let rows = getTableRowTexts();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('Dr. Grace');
    expect(rows[1]).toContain('Dr. Ben');
    expect(rows[2]).toContain('Dr. Zara');

    // Uses formatLocalDate and omits footer count
    expect(screen.getByText(formatLocalDate('2026-11-15'))).toBeInTheDocument();
    expect(screen.queryByText(/Showing \d+ of \d+/)).not.toBeInTheDocument();

    // Preserves sr-only label linked to select
    const srLabel = screen.getByText('Recommender status for Dr. Grace');
    expect(srLabel).toHaveClass('sr-only');
    expect(srLabel).toHaveAttribute('for', 'status-app-a-rec-early');

    // Toggle deadline desc (null/MAX_VALUE comes first)
    fireEvent.click(screen.getByRole('button', { name: /Deadline/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Zara');

    // Sort by university asc
    fireEvent.click(screen.getByRole('button', { name: /University \/ Program/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Berkeley');
    expect(rows[1]).toContain('Harvard');
    expect(rows[2]).toContain('Yale');

    // Sort by recommender name asc
    fireEvent.click(screen.getByRole('button', { name: /Recommender/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Ben');
    expect(rows[1]).toContain('Dr. Grace');
    expect(rows[2]).toContain('Dr. Zara');

    // Sort by status asc
    fireEvent.click(screen.getByRole('button', { name: /Status/i }));
    rows = getTableRowTexts();
    expect(rows[0]).toContain('Dr. Ben'); // Not Requested
    expect(rows[1]).toContain('Dr. Grace'); // Requested
    expect(rows[2]).toContain('Dr. Zara'); // Submitted
  });

  it('filters by status card and search query, updates status inline, opens modal, and confirms delete', () => {
    const apps = buildApps();
    const updateApplication = vi.fn();
    const openModal = vi.fn();

    render(
      <RecommendersView
        applications={apps}
        updateApplication={updateApplication}
        openModal={openModal}
      />
    );

    // Filter by status card
    const statusButton = screen.getByRole('button', { name: /1\s*Submitted/i });
    fireEvent.click(statusButton);
    expect(getTableRowTexts()).toHaveLength(1);
    expect(screen.getByText('Dr. Zara')).toBeInTheDocument();

    // Toggle same card off
    fireEvent.click(statusButton);
    expect(getTableRowTexts()).toHaveLength(3);

    // Search by title
    const searchInput = screen.getByPlaceholderText(
      'Search recommenders by name, university, email...'
    );
    fireEvent.change(searchInput, { target: { value: 'principal scientist' } });
    expect(getTableRowTexts()).toHaveLength(1);
    expect(screen.getByText('Dr. Ben')).toBeInTheDocument();

    // Clear search button omits title in RecommendersView
    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    expect(clearBtn).not.toHaveAttribute('title');
    fireEvent.click(clearBtn);
    expect(getTableRowTexts()).toHaveLength(3);

    // Inline status change
    const row = screen.getByText('Dr. Grace').closest('tr')!;
    const select = within(row).getByRole('combobox');
    fireEvent.change(select, { target: { value: RecommenderStatus.Submitted } });
    expect(updateApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'app-a',
        recommenders: [expect.objectContaining({ id: 'rec-early', status: RecommenderStatus.Submitted })],
      })
    );

    // Open application modal
    fireEvent.click(screen.getByRole('button', { name: 'View application for Dr. Ben' }));
    expect(openModal).toHaveBeenCalledWith(apps[2]);

    // Delete with confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Delete Dr. Zara' }));
    expect(screen.getByText('Delete recommender')).toBeInTheDocument();
    expect(screen.getByText('Remove Dr. Zara from Yale?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(updateApplication).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'app-z',
        recommenders: [],
      })
    );
  });

  it('handles empty and missing recommenders arrays safely', () => {
    const appWithUndefined = { ...makeApp(), recommenders: undefined as unknown as Application['recommenders'] };
    render(
      <RecommendersView
        applications={[appWithUndefined]}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
      />
    );

    expect(
      screen.getByText('No recommenders added yet. Add recommenders to your applications to see them here.')
    ).toBeInTheDocument();
  });
});
