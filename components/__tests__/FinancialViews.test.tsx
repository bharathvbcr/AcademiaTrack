import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, renderHook } from '@testing-library/react';
import BudgetView from '../BudgetView';
import DashboardSummary from '../DashboardSummary';
import ApplicationModal from '../ApplicationModal';
import { useAdvancedAnalytics } from '../../hooks/useAdvancedAnalytics';
import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    AssistantshipType,
    HealthInsuranceCoverage,
    ScholarshipStatus,
    StipendFrequency,
} from '../../types';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';

// Mock modal side-effect hooks and locationService for jsdom
vi.mock('../../hooks/useLockBodyScroll', () => ({
    useLockBodyScroll: vi.fn(),
}));
vi.mock('../../hooks/useFocusManagement', () => ({
    useFocusManagement: vi.fn(),
}));
vi.mock('../../utils/locationService', () => ({
    searchLocation: vi.fn().mockResolvedValue([]),
    getLocationTimezone: vi.fn().mockResolvedValue({}),
}));

// Lightweight Recharts mock for jsdom
vi.mock('recharts', () => {
    const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
    return {
        ResponsiveContainer: Passthrough,
        PieChart: Passthrough,
        Pie: Passthrough,
        Cell: () => null,
        Tooltip: () => null,
        Legend: () => null,
        BarChart: Passthrough,
        Bar: () => null,
        XAxis: () => null,
        YAxis: () => null,
        CartesianGrid: () => null,
    };
});

function createApp(overrides: Partial<Application>): Application {
    return ensureApplicationDefaults({
        id: overrides.id ?? 'app-1',
        universityName: overrides.universityName ?? 'MIT',
        programName: overrides.programName ?? 'CS PhD',
        ...overrides,
    } as Application);
}

describe('Multi-currency financial views & ApplicationModal', () => {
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

    it('reports identical net application fee totals across BudgetView, DashboardSummary, and useAdvancedAnalytics with granted waivers', () => {
        const apps = [
            createApp({
                id: 'a1',
                universityName: 'Stanford',
                applicationFee: 100,
                currency: 'USD',
                feeWaiverStatus: ApplicationFeeWaiverStatus.Granted,
            }),
            createApp({
                id: 'a2',
                universityName: 'MIT',
                applicationFee: 85,
                currency: 'USD',
                feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
            }),
        ];

        render(<BudgetView applications={apps} />);
        expect(screen.getByTestId('budget-total-expenses')).toHaveTextContent('$85');
        expect(screen.getByTestId('budget-avg-cost')).toHaveTextContent('$43');

        render(<DashboardSummary applications={apps} />);
        expect(screen.getByText('Total Cost Spent').parentElement).toHaveTextContent('$85');

        const { result } = renderHook(() => useAdvancedAnalytics(apps));
        expect(result.current.totalSpent).toBe(85);
        expect(result.current.averageApplicationFee).toBe(85);
        const totalSpentMetric = result.current.metrics.find(m => m.id === 'total-spent');
        expect(totalSpentMetric?.value).toBe('$85');
    });

    it('includes only Awarded scholarships in BudgetView Potential Income and Net Value', () => {
        const apps = [
            createApp({
                id: 'a1',
                universityName: 'Berkeley',
                status: ApplicationStatus.Accepted,
                applicationFee: 100,
                currency: 'USD',
                scholarships: [
                    {
                        id: 's1',
                        name: 'Awarded Fellowship',
                        amount: 5000,
                        currency: 'USD',
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Awarded,
                        link: '',
                        notes: '',
                    },
                    {
                        id: 's2',
                        name: 'Applied Grant',
                        amount: 3000,
                        currency: 'USD',
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Applied,
                        link: '',
                        notes: '',
                    },
                ],
            }),
        ];

        render(<BudgetView applications={apps} />);
        expect(screen.getByTestId('budget-potential-income')).toHaveTextContent('$5,000');
        expect(screen.getByTestId('budget-net-value')).toHaveTextContent('$4,900');
    });

    it('recalculates and reformats summary cards when changing display currency in BudgetView', () => {
        const apps = [
            createApp({
                id: 'a1',
                universityName: 'Oxford',
                applicationFee: 100,
                currency: 'GBP',
                feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
            }),
        ];

        render(<BudgetView applications={apps} />);
        // Default display currency is USD (1 GBP = 1.27 USD -> $127)
        expect(screen.getByTestId('budget-total-expenses')).toHaveTextContent('$127');

        // Switch display currency to GBP -> £100
        const currencySelect = screen.getByLabelText('Display Currency');
        fireEvent.change(currencySelect, { target: { value: 'GBP' } });
        expect(screen.getByTestId('budget-total-expenses')).toHaveTextContent('£100');
    });

    it('updates currency prefixes immediately in ApplicationModal and renders + persists Decision Deadline for Accepted offers', () => {
        const onSave = vi.fn();
        const acceptedApp = createApp({
            id: 'acc-1',
            universityName: 'ETH Zurich',
            programName: 'Robotics PhD',
            status: ApplicationStatus.Accepted,
            applicationFee: 150,
            currency: 'USD',
            financialOffer: {
                received: true,
                stipendAmount: 4000,
                stipendFrequency: StipendFrequency.Monthly,
                tuitionWaiver: 100,
                healthInsurance: HealthInsuranceCoverage.Full,
                assistantship: AssistantshipType.RA,
                assistantshipHours: 20,
                notes: '',
            },
            scholarships: [
                {
                    id: 'sch-1',
                    name: 'Excellence Grant',
                    amount: 5000,
                    duration: '1 year',
                    deadline: null,
                    status: ScholarshipStatus.Awarded,
                    link: '',
                    notes: '',
                },
            ],
        });

        const { container } = render(
            <ApplicationModal
                isOpen={true}
                onClose={vi.fn()}
                applicationToEdit={acceptedApp}
                onSave={onSave}
                applications={[acceptedApp]}
            />
        );

        // Application fee currency prefix updates immediately
        expect(screen.getByTestId('application-fee-currency-prefix')).toHaveTextContent('$');
        const appCurrencySelect = container.querySelector('select[aria-label="Application Fee Currency"]') as HTMLSelectElement;
        expect(appCurrencySelect).toBeTruthy();
        fireEvent.change(appCurrencySelect, {
            target: { value: 'EUR' },
        });
        expect(screen.getByTestId('application-fee-currency-prefix')).toHaveTextContent('€');

        // Stipend currency prefix updates immediately
        const stipendCurrencySelect = container.querySelector('select[aria-label="Stipend Currency"]') as HTMLSelectElement;
        expect(stipendCurrencySelect).toBeTruthy();
        fireEvent.change(stipendCurrencySelect, {
            target: { value: 'GBP' },
        });
        expect(screen.getByTestId('stipend-currency-prefix')).toHaveTextContent('£');

        // Decision Deadline date picker is rendered for Accepted + Financial Offer Received
        expect(screen.getByText('Decision Deadline')).toBeInTheDocument();
        const deadlineSection = screen.getByText('Decision Deadline').closest('div')!.parentElement!;
        const dateInput = deadlineSection.querySelector('input[type="date"]') as HTMLInputElement;
        expect(dateInput).toBeTruthy();

        fireEvent.change(dateInput, { target: { value: '2026-04-15' } });
        const saveButton = container.querySelector('button[aria-label="Save application"]') as HTMLButtonElement;
        expect(saveButton).toBeTruthy();
        fireEvent.click(saveButton);

        expect(onSave).toHaveBeenCalledTimes(1);
        const saved = onSave.mock.calls[0][0] as Application;
        expect(saved.currency).toBe('EUR');
        expect(saved.financialOffer?.currency).toBe('GBP');
        expect(saved.decisionDeadline).toBe('2026-04-15');
    });
});
