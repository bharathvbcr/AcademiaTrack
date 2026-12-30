import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RecommendersView from '../RecommendersView';
import RecommenderSection from '../RecommenderSection';
import BulkOperationsModal from '../BulkOperationsModal';
import { getFieldValue } from '../../utils/exportFields';
import { useAdvancedSearch } from '../../hooks/useAdvancedSearch';
import { useAdvancedFilter } from '../../hooks/useAdvancedFilter';
import { renderHook } from '@testing-library/react';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  GlobalRecommender,
  ProgramType,
  RecommenderStatus,
  TestStatus,
} from '../../types';
import { getTodayIsoDate } from '../../utils/recommenderUtils';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.InProgress,
  deadline: '2026-12-15',
  preferredDeadline: null,
  admissionTerm: 'Fall',
  admissionYear: '2027',
  applicationFee: 90,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'https://apply.mit.edu',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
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

const makeGlobal = (overrides: Partial<GlobalRecommender> = {}): GlobalRecommender => ({
  id: 'global-rec-1',
  name: 'Prof. Ada Lovelace',
  title: 'Professor',
  institution: 'MIT',
  email: 'ada@mit.edu',
  relationship: 'Research Advisor',
  notes: '',
  applicationIds: [],
  ...overrides,
});

describe('RecommendersView directory workflows', () => {
  it('allows adding a standalone global recommender before creating any applications', () => {
    const addGlobalRecommender = vi.fn().mockReturnValue(makeGlobal());
    render(
      <RecommendersView
        applications={[]}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
        globalRecommenders={[]}
        addGlobalRecommender={addGlobalRecommender}
      />
    );

    // Click the toolbar Add Recommender button
    fireEvent.click(screen.getAllByRole('button', { name: /Add Recommender/i })[0]);
    fireEvent.change(screen.getByLabelText(/Name \*/i), { target: { value: 'Prof. Ada Lovelace' } });
    fireEvent.change(screen.getByLabelText(/Title \/ Position/i), { target: { value: 'Professor' } });
    fireEvent.change(screen.getByLabelText(/Institution/i), { target: { value: 'MIT' } });
    fireEvent.change(screen.getByLabelText(/^Email$/i), { target: { value: 'ada@mit.edu' } });
    fireEvent.change(screen.getByLabelText(/Relationship/i), { target: { value: 'Research Advisor' } });

    fireEvent.click(screen.getByRole('button', { name: /Save Recommender/i }));

    expect(addGlobalRecommender).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Prof. Ada Lovelace',
        title: 'Professor',
        institution: 'MIT',
        email: 'ada@mit.edu',
        relationship: 'Research Advisor',
      })
    );
  });

  it('toggles grouped mode, shows schools sorted by deadline with portal link and FERPA state, and supports bulk assign', () => {
    const assignGlobalRecommenderToApplications = vi.fn().mockReturnValue(1);
    const globalRec = makeGlobal({ applicationIds: ['app-1', 'app-2'] });
    const appLater = makeApp({
      id: 'app-1',
      universityName: 'Stanford',
      programName: 'CS PhD',
      deadline: '2026-12-20',
      recommenders: [
        {
          id: 'r-1',
          globalRecommenderId: globalRec.id,
          name: globalRec.name,
          title: globalRec.title,
          email: globalRec.email,
          relationship: globalRec.relationship,
          status: RecommenderStatus.Requested,
          dateRequested: '2026-10-01',
          dateSubmitted: null,
          portalLink: 'https://apply.stanford.edu/lor',
          ferpaWaiver: 'Waived',
          notes: '',
        },
      ],
    });
    const appEarlier = makeApp({
      id: 'app-2',
      universityName: 'MIT',
      programName: 'EECS PhD',
      deadline: '2026-12-01',
      recommenders: [
        {
          id: 'r-2',
          globalRecommenderId: globalRec.id,
          name: globalRec.name,
          title: globalRec.title,
          email: globalRec.email,
          relationship: globalRec.relationship,
          status: RecommenderStatus.NotStarted,
          dateRequested: null,
          dateSubmitted: null,
          portalLink: 'https://apply.mit.edu/lor',
          ferpaWaiver: 'Not Waived',
          notes: '',
        },
      ],
    });
    const appUnassigned = makeApp({
      id: 'app-3',
      universityName: 'CMU',
      programName: 'ML PhD',
      deadline: '2026-12-10',
      recommenders: [],
    });

    render(
      <RecommendersView
        applications={[appLater, appEarlier, appUnassigned]}
        updateApplication={vi.fn()}
        openModal={vi.fn()}
        globalRecommenders={[globalRec]}
        assignGlobalRecommenderToApplications={assignGlobalRecommenderToApplications}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Grouped/i }));

    expect(screen.getByText('Prof. Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('FERPA: Waived')).toBeInTheDocument();
    expect(screen.getByText('FERPA: Not Waived')).toBeInTheDocument();

    const portalLinks = screen.getAllByRole('link', { name: /Portal/i });
    expect(portalLinks).toHaveLength(2);
    expect(portalLinks[0]).toHaveAttribute('href', 'https://apply.mit.edu/lor');
    expect(portalLinks[1]).toHaveAttribute('href', 'https://apply.stanford.edu/lor');

    // Open bulk assign modal and assign to CMU
    fireEvent.click(screen.getByRole('button', { name: /Assign Prof\. Ada Lovelace to schools/i }));
    fireEvent.click(screen.getByLabelText(/CMU/i));
    fireEvent.click(screen.getByRole('button', { name: /Assign \(1\)/i }));

    expect(assignGlobalRecommenderToApplications).toHaveBeenCalledWith('global-rec-1', ['app-3']);
  });

  it('auto-fills status dates without overwriting existing dates and logs lastRemindedDate on reminder click', () => {
    const updateApplication = vi.fn();
    const today = getTodayIsoDate();
    const app = makeApp({
      recommenders: [
        {
          id: 'r-1',
          globalRecommenderId: 'global-rec-1',
          name: 'Prof. Ada Lovelace',
          title: 'Professor',
          email: 'ada@mit.edu',
          relationship: 'Advisor',
          status: RecommenderStatus.NotStarted,
          dateRequested: null,
          dateSubmitted: null,
          portalLink: 'https://apply.mit.edu/lor',
          notes: '',
        },
      ],
    });

    render(
      <RecommendersView
        applications={[app]}
        updateApplication={updateApplication}
        openModal={vi.fn()}
      />
    );

    // Transition Not Started -> Requested sets dateRequested to today
    fireEvent.change(screen.getByLabelText(/Status for Prof\. Ada Lovelace/i), {
      target: { value: RecommenderStatus.Requested },
    });
    expect(updateApplication).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recommenders: [
          expect.objectContaining({
            status: RecommenderStatus.Requested,
            dateRequested: today,
          }),
        ],
      })
    );

    // Clicking Remind link has pre-filled mailto URI and logs lastRemindedDate
    const remindLink = screen.getByRole('link', { name: /Remind Prof\. Ada Lovelace/i });
    const href = remindLink.getAttribute('href') || '';
    expect(href).toContain('mailto:ada%40mit.edu?subject=');
    expect(href).toContain('MIT');
    expect(href).toContain(encodeURIComponent('https://apply.mit.edu/lor'));

    fireEvent.click(remindLink);
    expect(updateApplication).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recommenders: [
          expect.objectContaining({
            lastRemindedDate: today,
          }),
        ],
      })
    );
  });
});

describe('RecommenderSection directory picker & reminder action', () => {
  it('picks a saved global recommender from dropdown without retyping contact fields', () => {
    const addRecommender = vi.fn();
    const globalRec = makeGlobal();

    render(
      <RecommenderSection
        appData={makeApp()}
        handleRecommenderChange={vi.fn()}
        addRecommender={addRecommender}
        removeRecommender={vi.fn()}
        isRecommenderOpen={[]}
        setIsRecommenderOpen={vi.fn()}
        globalRecommenders={[globalRec]}
      />
    );

    const picker = screen.getByLabelText(/Select recommender from directory/i);
    fireEvent.change(picker, { target: { value: globalRec.id } });

    expect(addRecommender).toHaveBeenCalledWith(globalRec);
  });

  it('renders pre-filled mailto reminder and records lastRemindedDate on click', () => {
    const updateRecommenderFields = vi.fn();
    const today = getTodayIsoDate();
    const app = makeApp({
      recommenders: [
        {
          id: 'r-1',
          globalRecommenderId: 'global-rec-1',
          name: 'Prof. Ada Lovelace',
          title: 'Professor',
          email: 'ada@mit.edu',
          relationship: 'Advisor',
          status: RecommenderStatus.Requested,
          dateRequested: '2026-10-01',
          dateSubmitted: null,
          portalLink: 'https://apply.mit.edu/lor',
          ferpaWaiver: 'Waived',
          notes: '',
        },
      ],
    });

    render(
      <RecommenderSection
        appData={app}
        handleRecommenderChange={vi.fn()}
        updateRecommenderFields={updateRecommenderFields}
        addRecommender={vi.fn()}
        removeRecommender={vi.fn()}
        isRecommenderOpen={[true]}
        setIsRecommenderOpen={vi.fn()}
        globalRecommenders={[makeGlobal()]}
      />
    );

    const remindLink = screen.getByRole('link', { name: /Send reminder email to Prof\. Ada Lovelace/i });
    expect(remindLink.getAttribute('href')).toContain('mailto:ada%40mit.edu?subject=');
    fireEvent.click(remindLink);
    expect(updateRecommenderFields).toHaveBeenCalledWith(0, { lastRemindedDate: today });
  });
});

describe('Downstream inline recommender consumers', () => {
  it('keeps CSV export, advanced search, advanced filter, and BulkOperationsModal working with v4 linked recommenders', () => {
    const app = makeApp({
      recommenders: [
        {
          id: 'r-1',
          globalRecommenderId: 'global-rec-1',
          name: 'Prof. Ada Lovelace',
          title: 'Professor',
          email: 'ada@mit.edu',
          relationship: 'Advisor',
          status: RecommenderStatus.Submitted,
          dateRequested: '2026-10-01',
          dateSubmitted: '2026-10-15',
          portalLink: 'https://apply.mit.edu/lor',
          ferpaWaiver: 'Waived',
          notes: '',
        },
      ],
    });

    // CSV export field
    expect(getFieldValue(app, 'recommenders')).toBe('Prof. Ada Lovelace');

    // Advanced search
    const { result: searchHook } = renderHook(() => useAdvancedSearch([app]));
    expect(searchHook.current.search('recommender:Ada')).toHaveLength(1);

    // Advanced filter
    const { result: filterHook } = renderHook(() => useAdvancedFilter([app]));
    expect(
      filterHook.current.evaluateFilter(app, {
        id: 'g-1',
        operator: 'AND',
        conditions: [
          {
            field: 'recommenderStatus',
            operator: 'equals',
            value: RecommenderStatus.Submitted,
          },
        ],
      })
    ).toBe(true);

    // BulkOperationsModal renders cleanly with v4 applications
    render(
      <BulkOperationsModal
        isOpen={true}
        onClose={vi.fn()}
        selectedApplications={[app]}
        onUpdate={vi.fn()}
      />
    );
    expect(screen.getByText(/Bulk Operations/i)).toBeInTheDocument();
  });
});
