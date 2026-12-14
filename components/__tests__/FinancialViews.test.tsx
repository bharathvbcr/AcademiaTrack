import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BudgetView from '../BudgetView';
import ComparisonView from '../ComparisonView';
import ComparisonModal from '../ComparisonModal';
import { WorkspaceStoreProvider, createWorkspaceStore } from '../../contexts/WorkspaceStoreContext';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';
import { Application, ApplicationStatus, ScholarshipStatus, StipendFrequency, HealthInsuranceCoverage, AssistantshipType } from '../../types';

// Stub Recharts ResponsiveContainer so charts render deterministically in jsdom
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container" style={{ width: 400, height: 300 }}>
        {children}
      </div>
    ),
  };
});

const makeFinancialApp = (overrides: Partial<Application>): Application =>
  ensureApplicationDefaults({
    id: overrides.id || 'app-1',
    universityName: overrides.universityName || 'MIT',
    programName: overrides.programName || 'CS PhD',
    ...overrides,
  } as Application);

describe('BudgetView, ComparisonView, and ComparisonModal', () => {
  it('separates shared one-time exam fees from score-report fees and shows Best Offer instead of summed competing stipends', () => {
    const store = createWorkspaceStore({
      sharedExamCosts: {
        greExamFee: 220,
        englishExamFee: 200,
        otherExamFees: 0,
        currency: 'USD',
      },
    });

    const apps: Application[] = [
      makeFinancialApp({
        id: 'mit',
        universityName: 'MIT',
        status: ApplicationStatus.Accepted,
        applicationFee: 100,
        currency: 'USD',
        estimatedTuition: 60000,
        gre: { status: 'Taken' as never, cost: 35 },
        englishTest: { type: 'TOEFL', status: 'Taken' as never, cost: 25 },
        financialOffer: {
          received: true,
          stipendAmount: 45000,
          stipendFrequency: StipendFrequency.Yearly,
          tuitionWaiver: 100,
          healthInsurance: HealthInsuranceCoverage.Full,
          assistantship: AssistantshipType.RA,
          assistantshipHours: 20,
          notes: '',
        },
        scholarships: [
          {
            id: 's1',
            name: 'Presidential Fellowship',
            amount: 5000,
            duration: '1 Year',
            deadline: null,
            status: ScholarshipStatus.Awarded,
            link: '',
            notes: '',
          },
        ],
      }),
      makeFinancialApp({
        id: 'eth',
        universityName: 'ETH Zurich',
        status: ApplicationStatus.Accepted,
        applicationFee: 150,
        currency: 'EUR',
        estimatedTuition: undefined,
        gre: { status: 'Not Applicable' as never, cost: 0 },
        financialOffer: {
          received: true,
          stipendAmount: 3000,
          stipendFrequency: StipendFrequency.Monthly, // 36,000/yr
          tuitionWaiver: 50,
          healthInsurance: HealthInsuranceCoverage.None,
          assistantship: AssistantshipType.TA,
          assistantshipHours: 10,
          notes: '',
        },
      }),
    ];

    const onEdit = vi.fn();

    render(
      <WorkspaceStoreProvider store={store}>
        <BudgetView applications={apps} onEdit={onEdit} />
      </WorkspaceStoreProvider>
    );

    // Total expenses: App fees (100 + 150 = 250) + Shared exams (220 + 200 = 420) + Score reports (35 + 25 = 60) = 730
    expect(screen.getByText('$730')).toBeInTheDocument();

    // Best Offer should be MIT ($45,000), NOT 45,000 + 36,000 = 81,000
    expect(screen.getByText('Best Offer')).toBeInTheDocument();
    expect(screen.getAllByText('$45,000').length).toBeGreaterThan(0);
    expect(screen.queryByText('$81,000')).not.toBeInTheDocument();

    // Mixed currency notice is rendered
    expect(screen.getByText(/Multiple currencies detected/i)).toBeInTheDocument();

    // Updating shared exam ledger updates totals live
    fireEvent.change(screen.getByLabelText('Other Exam Fees'), { target: { value: '70' } });
    expect(screen.getByText('$800')).toBeInTheDocument();

    // Direct edit button invokes onEdit
    const editMitButtons = screen.getAllByRole('button', { name: 'Edit MIT' });
    fireEvent.click(editMitButtons[0]);
    expect(onEdit).toHaveBeenCalledWith(apps[0]);
  });

  it('uses per-school estimatedTuition without hardcoded 50000 fallback in ComparisonView', () => {
    const apps: Application[] = [
      makeFinancialApp({
        id: 'u1',
        universityName: 'Oxford',
        status: ApplicationStatus.Accepted,
        currency: 'GBP',
        estimatedTuition: 20000,
        financialOffer: {
          received: true,
          stipendAmount: 18000,
          stipendFrequency: StipendFrequency.Yearly,
          tuitionWaiver: 50,
          healthInsurance: HealthInsuranceCoverage.Full,
          assistantship: AssistantshipType.None,
          assistantshipHours: 0,
          notes: '',
        },
      }),
      makeFinancialApp({
        id: 'u2',
        universityName: 'Toronto',
        status: ApplicationStatus.Accepted,
        currency: 'CAD',
        estimatedTuition: undefined,
        financialOffer: {
          received: true,
          stipendAmount: 25000,
          stipendFrequency: StipendFrequency.Yearly,
          tuitionWaiver: 100,
          healthInsurance: HealthInsuranceCoverage.Partial,
          assistantship: AssistantshipType.RA,
          assistantshipHours: 15,
          notes: '',
        },
      }),
    ];

    const onEdit = vi.fn();
    render(<ComparisonView applications={apps} onEdit={onEdit} />);

    // Oxford: 18,000 stipend + 50% of 20,000 tuition = £28,000
    expect(screen.getByText('£20,000')).toBeInTheDocument();
    expect(screen.getByText('£28,000')).toBeInTheDocument();

    // Toronto: no estimatedTuition -> "Tuition not set" and package value is stipend only (CA$25,000), not CA$75,000
    expect(screen.getByText('Tuition not set')).toBeInTheDocument();
    expect(screen.queryByText(/75,000/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Oxford' }));
    expect(onEdit).toHaveBeenCalledWith(apps[0]);
  });

  it('renders per-application currency, Estimated Tuition row, and edit buttons in ComparisonModal', () => {
    const apps: Application[] = [
      makeFinancialApp({
        id: 'c1',
        universityName: 'TUM',
        currency: 'EUR',
        applicationFee: 75,
        estimatedTuition: 4000,
      }),
      makeFinancialApp({
        id: 'c2',
        universityName: 'Stanford',
        currency: 'USD',
        applicationFee: 125,
        estimatedTuition: undefined,
      }),
    ];

    const onEdit = vi.fn();
    render(
      <ComparisonModal
        isOpen={true}
        onClose={vi.fn()}
        applications={apps}
        onEdit={onEdit}
      />
    );

    expect(screen.getByText(/€75/)).toBeInTheDocument();
    expect(screen.getByText(/€4,000/)).toBeInTheDocument();
    expect(screen.getByText(/\$125/)).toBeInTheDocument();
    expect(screen.getByText('Not set')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit TUM' }));
    expect(onEdit).toHaveBeenCalledWith(apps[0]);
  });
});
