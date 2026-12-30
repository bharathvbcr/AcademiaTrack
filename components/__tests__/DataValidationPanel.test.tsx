import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DataValidationPanel from '../DataValidationPanel';
import * as useDataValidationModule from '../../hooks/useDataValidation';
import * as dateUtils from '../../utils/dateUtils';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';

const makeApplication = (overrides: Partial<Application> = {}): Application => ({
  id: 'app-1',
  universityName: 'MIT',
  programName: 'CS PhD',
  programType: ProgramType.PhD,
  status: ApplicationStatus.InProgress,
  department: 'EECS',
  location: 'Cambridge, MA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  deadline: '2099-12-15',
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: 'https://gradadmissions.mit.edu/apply',
  documents: {
    cv: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
    statementOfPurpose: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
    transcripts: { required: true, status: DocumentStatus.Submitted, submitted: '2026-01-01' },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  facultyContacts: [],
  notes: '',
  reminders: [],
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  gre: { status: TestStatus.NotApplicable },
  ...overrides,
});

const makeDataset = (count: number): Application[] =>
  Array.from({ length: count }, (_, i) =>
    makeApplication({
      id: `app-${i}`,
      universityName: i % 25 === 0 ? 'Duplicate University' : `University ${i}`,
      programName: i % 25 === 0 ? 'CS PhD' : `Program ${i}`,
      department: i % 5 === 0 ? '' : 'Computer Science',
      deadline: '2026-01-15',
      applicationFee: i % 10 === 0 ? -5 : 75,
      portalLink: i % 7 === 0 ? 'not-a-url' : `https://portal.university-${i}.edu/apply`,
    })
  );

describe('DataValidationPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders null when applications is empty or has no validation issues or duplicates', () => {
    const { container, rerender } = render(<DataValidationPanel applications={[]} />);
    expect(container.firstChild).toBeNull();

    const cleanApps = [
      makeApplication({ id: 'clean-1', universityName: 'MIT', programName: 'CS PhD' }),
      makeApplication({ id: 'clean-2', universityName: 'Stanford', programName: 'AI PhD' }),
    ];
    rerender(<DataValidationPanel applications={cleanApps} />);
    expect(container.firstChild).toBeNull();
  });

  it('preserves collapsed-header badge counts and toggles details without re-running validation', () => {
    const getDaysUntilSpy = vi.spyOn(dateUtils, 'getDaysUntil');
    const apps = [
      makeApplication({
        id: 'app-1',
        universityName: '',
        programName: 'CS PhD',
        department: '',
        deadline: '2099-12-01',
      }),
      makeApplication({
        id: 'app-2',
        universityName: 'Stanford',
        programName: 'ML PhD',
        deadline: '2020-01-01',
        portalLink: 'bad-url',
      }),
      makeApplication({
        id: 'app-3',
        universityName: 'stanford',
        programName: 'ml phd',
        deadline: '2099-12-01',
      }),
    ];

    render(<DataValidationPanel applications={apps} />);

    // Single pass on initial mount: 1 call per non-submitted app with a deadline (never 2 * N).
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);

    // Collapsed header summary and percentage.
    expect(screen.getByText('Data Validation')).toBeInTheDocument();
    expect(
      screen.getByText('1 with errors, 1 with warnings, 1 incomplete, 1 duplicate group')
    ).toBeInTheDocument();
    expect(screen.getByText('83% complete')).toBeInTheDocument();
    expect(screen.queryByText('Possible duplicate applications')).not.toBeInTheDocument();

    // Expanding shows details and does not re-run validation.
    const toggleButton = screen.getByRole('button', { name: /^Data Validation\b/i });
    fireEvent.click(toggleButton);

    expect(screen.getByText('Possible duplicate applications')).toBeInTheDocument();
    expect(screen.getByText('University name is required')).toBeInTheDocument();
    expect(screen.getByText('Portal link must be a valid URL')).toBeInTheDocument();
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);

    // Collapsing again also does not re-run validation.
    fireEvent.click(toggleButton);
    expect(screen.queryByText('Possible duplicate applications')).not.toBeInTheDocument();
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);
  });

  it('skips re-renders and validation on unrelated parent state updates', () => {
    const useDataValidationSpy = vi.spyOn(useDataValidationModule, 'useDataValidation');
    const getDaysUntilSpy = vi.spyOn(dateUtils, 'getDaysUntil');
    const apps = [
      makeApplication({ id: 'app-1', deadline: '2020-01-01' }),
      makeApplication({ id: 'app-2', universityName: 'Stanford', deadline: '2099-12-01' }),
    ];

    let setSearchQuery!: React.Dispatch<React.SetStateAction<string>>;
    const Parent: React.FC = () => {
      const [query, _setQuery] = useState('');
      setSearchQuery = _setQuery;
      return (
        <div data-query={query}>
          <DataValidationPanel applications={apps} />
        </div>
      );
    };

    render(<Parent />);
    expect(useDataValidationSpy).toHaveBeenCalledTimes(1);
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);

    // Simulate unrelated list interactions (search typing, sorting, selection changes).
    act(() => {
      setSearchQuery('M');
    });
    act(() => {
      setSearchQuery('MI');
    });
    act(() => {
      setSearchQuery('MIT');
    });

    // React.memo prevents DataValidationPanel from re-rendering at all.
    expect(useDataValidationSpy).toHaveBeenCalledTimes(1);
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(apps.length);
  });

  it('runs a single validation pass on a 200-application benchmark across 50 unrelated parent updates', () => {
    const apps = makeDataset(200);
    const useDataValidationSpy = vi.spyOn(useDataValidationModule, 'useDataValidation');
    const getDaysUntilSpy = vi.spyOn(dateUtils, 'getDaysUntil');
    let triggerUpdate!: () => void;

    const Parent: React.FC = () => {
      const [tick, setTick] = useState(0);
      triggerUpdate = () => setTick(t => t + 1);
      return (
        <div data-tick={tick}>
          <DataValidationPanel applications={apps} />
        </div>
      );
    };

    const start = performance.now();
    render(<Parent />);
    for (let i = 0; i < 50; i++) {
      act(() => {
        triggerUpdate();
      });
    }
    const elapsedMs = performance.now() - start;

    // Regression guard: baseline made 20,400 getDaysUntil calls (200 apps * 2 passes * 51 renders);
    // memoized hook + React.memo panel must make exactly 200 calls and 1 panel render.
    expect(useDataValidationSpy).toHaveBeenCalledTimes(1);
    expect(getDaysUntilSpy).toHaveBeenCalledTimes(200);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it('derives toggle button accessible name from visible text starting with Data Validation without icon ligature text', () => {
    render(
      <DataValidationPanel
        applications={[
          makeApplication({
            universityName: 'Test University',
            programName: '',
            deadline: null,
            portalLink: 'not-a-url',
          }),
        ]}
      />
    );

    const toggle = screen.getByRole('button', { name: /^Data Validation\b/i });
    expect(toggle).not.toHaveAttribute('aria-label');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'validation-panel-content');

    // Accessible name must not include the raw "rule" icon ligature
    expect(screen.queryByRole('button', { name: /\brule\b/i })).not.toBeInTheDocument();
  });

  it('toggles validation details and updates aria-expanded on click', () => {
    render(
      <DataValidationPanel
        applications={[
          makeApplication({
            universityName: 'Test University',
            programName: '',
            deadline: null,
            portalLink: 'not-a-url',
          }),
        ]}
      />
    );

    const toggle = screen.getByRole('button', { name: /^Data Validation\b/i });
    expect(screen.queryByText('Program name is required')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Program name is required')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Program name is required')).not.toBeInTheDocument();
  });
});
