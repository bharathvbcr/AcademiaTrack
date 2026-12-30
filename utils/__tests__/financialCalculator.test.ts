import { describe, expect, it } from 'vitest';
import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    AssistantshipType,
    HealthInsuranceCoverage,
    ScholarshipStatus,
    StipendFrequency,
} from '../../types';
import { ensureApplicationDefaults } from '../applicationDefaults';
import {
    calculateFinancialSummary,
    convertCurrency,
    DEFAULT_EXCHANGE_RATES,
} from '../financialCalculator';
import { formatCompactCurrency, formatCurrency, getCurrencySymbol } from '../formatters';

function makeApp(overrides: Partial<Application>): Application {
    return ensureApplicationDefaults({
        id: overrides.id ?? 'app-1',
        universityName: overrides.universityName ?? 'Test University',
        programName: overrides.programName ?? 'Computer Science',
        ...overrides,
    } as Application);
}

describe('financialCalculator', () => {
    it('excludes applicationFee from totals, averages, and ROI when feeWaiverStatus is Granted', () => {
        const apps = [
            makeApp({
                id: 'waived',
                universityName: 'Stanford',
                applicationFee: 100,
                feeWaiverStatus: ApplicationFeeWaiverStatus.Granted,
                admissionChance: 25,
            }),
            makeApp({
                id: 'paid',
                universityName: 'MIT',
                applicationFee: 80,
                feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
                admissionChance: 20,
            }),
        ];

        const summary = calculateFinancialSummary(apps, { displayCurrency: 'USD' });

        expect(summary.totalAppFees).toBe(80);
        expect(summary.totalCost).toBe(80);
        expect(summary.averageCostPerApp).toBe(40);
        expect(summary.averageApplicationFee).toBe(80);

        const waivedRoi = summary.costPerChance.find(item => item.id === 'waived');
        const paidRoi = summary.costPerChance.find(item => item.id === 'paid');
        expect(waivedRoi?.fee).toBe(0);
        expect(waivedRoi?.costPerPercent).toBe(0);
        expect(paidRoi?.fee).toBe(80);
        expect(paidRoi?.costPerPercent).toBe(4);
    });

    it('includes Awarded scholarships in funding income and Net Value while excluding Applied/Pending/Rejected', () => {
        const apps = [
            makeApp({
                id: 'offer-app',
                universityName: 'Berkeley',
                status: ApplicationStatus.Accepted,
                applicationFee: 100,
                financialOffer: {
                    received: true,
                    stipendAmount: 3000,
                    stipendFrequency: StipendFrequency.Monthly,
                    tuitionWaiver: 100,
                    healthInsurance: HealthInsuranceCoverage.Full,
                    assistantship: AssistantshipType.RA,
                    assistantshipHours: 20,
                    notes: '',
                },
                scholarships: [
                    {
                        id: 's-awarded',
                        name: 'Dean Fellowship',
                        amount: 5000,
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Awarded,
                        link: '',
                        notes: '',
                    },
                    {
                        id: 's-applied',
                        name: 'External Grant',
                        amount: 3000,
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Applied,
                        link: '',
                        notes: '',
                    },
                    {
                        id: 's-pending',
                        name: 'Pending Award',
                        amount: 2000,
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Pending,
                        link: '',
                        notes: '',
                    },
                    {
                        id: 's-rejected',
                        name: 'Rejected Award',
                        amount: 4000,
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Rejected,
                        link: '',
                        notes: '',
                    },
                ],
            }),
        ];

        const summary = calculateFinancialSummary(apps, { displayCurrency: 'USD' });

        expect(summary.totalStipendPotential).toBe(36000);
        expect(summary.totalAwardedScholarships).toBe(5000);
        expect(summary.totalFundingIncome).toBe(41000);
        expect(summary.totalCost).toBe(100);
        expect(summary.netValue).toBe(40900);
    });

    it('converts mixed-currency fees, stipends, and scholarships using bundled and custom offline rates without mutating native data', () => {
        const apps = [
            makeApp({
                id: 'us',
                universityName: 'MIT',
                applicationFee: 100,
                currency: 'USD',
                feeWaiverStatus: ApplicationFeeWaiverStatus.Granted, // Waived -> 0
            }),
            makeApp({
                id: 'uk',
                universityName: 'Oxford',
                applicationFee: 100,
                currency: 'GBP',
                feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
            }),
            makeApp({
                id: 'de',
                universityName: 'TUM',
                applicationFee: 100,
                currency: 'EUR',
                feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
            }),
        ];

        const customRates = { ...DEFAULT_EXCHANGE_RATES, GBP: 1.3, EUR: 1.1 };
        const summaryUsd = calculateFinancialSummary(apps, {
            displayCurrency: 'USD',
            exchangeRates: customRates,
        });

        // 0 (waived USD) + 100 * 1.3 (GBP) + 100 * 1.1 (EUR) = 240 USD
        expect(summaryUsd.totalAppFees).toBeCloseTo(240, 5);
        expect(summaryUsd.totalCost).toBeCloseTo(240, 5);

        // Native amounts and currencies must remain untouched
        expect(apps[1].applicationFee).toBe(100);
        expect(apps[1].currency).toBe('GBP');
        expect(apps[2].applicationFee).toBe(100);
        expect(apps[2].currency).toBe('EUR');

        // Switching display currency to EUR divides by EUR rate (1.1)
        const summaryEur = calculateFinancialSummary(apps, {
            displayCurrency: 'EUR',
            exchangeRates: customRates,
        });
        expect(summaryEur.totalAppFees).toBeCloseTo(240 / 1.1, 5);
    });

    it('flags missing exchange rates and preserves native amounts', () => {
        const apps = [
            makeApp({
                id: 'br',
                universityName: 'USP',
                applicationFee: 500,
                currency: 'BRL',
                admissionChance: 50,
                scholarships: [
                    {
                        id: 'br-sch',
                        name: 'CAPES',
                        amount: 2000,
                        currency: 'BRL',
                        duration: '1 year',
                        deadline: null,
                        status: ScholarshipStatus.Awarded,
                        link: '',
                        notes: '',
                    },
                ],
            }),
        ];

        const summary = calculateFinancialSummary(apps, { displayCurrency: 'USD' });
        expect(summary.missingRateCurrencies).toContain('BRL');
        expect(summary.totalAppFees).toBe(0);
        expect(summary.totalAwardedScholarships).toBe(0);
        expect(summary.scholarships[0].missingRate).toBe(true);
        expect(summary.scholarships[0].nativeAmount).toBe(2000);
        expect(summary.scholarships[0].nativeCurrency).toBe('BRL');
        expect(summary.costPerChance[0].missingRate).toBe(true);
        expect(summary.costPerChance[0].nativeFee).toBe(500);

        const conv = convertCurrency(500, 'BRL', 'USD', DEFAULT_EXCHANGE_RATES);
        expect(conv.missingRate).toBe(true);
        expect(conv.converted).toBe(false);
        expect(conv.nativeAmount).toBe(500);
    });
});

describe('formatters', () => {
    it('formats currencies and symbols dynamically and safely falls back for unknown codes', () => {
        expect(formatCurrency(1250, 'USD')).toBe('$1,250');
        expect(formatCurrency(1250, 'EUR')).toBe('€1,250');
        expect(formatCurrency(1250, 'GBP')).toBe('£1,250');
        expect(formatCurrency(12.5, 'EUR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })).toBe('€12.50');
        expect(getCurrencySymbol('USD')).toBe('$');
        expect(getCurrencySymbol('EUR')).toBe('€');
        expect(getCurrencySymbol('GBP')).toBe('£');
        expect(formatCompactCurrency(50000, 'GBP')).toBe('£50K');
        expect(formatCurrency(100, 'NOTACURRENCY')).toBe('NOTACURRENCY 100');
    });
});
