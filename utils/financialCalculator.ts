import {
    Application,
    ApplicationFeeWaiverStatus,
    ApplicationStatus,
    FinancialOffer,
    ScholarshipStatus,
    StipendFrequency,
} from '../types';

export const DEFAULT_CURRENCY = 'USD';
export const DISPLAY_CURRENCY_STORAGE_KEY = 'budget-display-currency';
export const EXCHANGE_RATES_STORAGE_KEY = 'budget-exchange-rates';

export interface CurrencyOption {
    code: string;
    name: string;
}

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
    { code: 'USD', name: 'US Dollar' },
    { code: 'EUR', name: 'Euro' },
    { code: 'GBP', name: 'British Pound' },
    { code: 'CAD', name: 'Canadian Dollar' },
    { code: 'AUD', name: 'Australian Dollar' },
    { code: 'CHF', name: 'Swiss Franc' },
    { code: 'JPY', name: 'Japanese Yen' },
    { code: 'INR', name: 'Indian Rupee' },
    { code: 'CNY', name: 'Chinese Yuan' },
    { code: 'SGD', name: 'Singapore Dollar' },
    { code: 'HKD', name: 'Hong Kong Dollar' },
    { code: 'KRW', name: 'South Korean Won' },
    { code: 'SEK', name: 'Swedish Krona' },
    { code: 'NZD', name: 'New Zealand Dollar' },
];

/**
 * Bundled offline baseline exchange rates expressed as USD per 1 unit of currency.
 * Users can override any rate locally in budget settings without network access.
 */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
    USD: 1.0,
    EUR: 1.09,
    GBP: 1.27,
    CAD: 0.74,
    AUD: 0.66,
    CHF: 1.13,
    JPY: 0.0067,
    INR: 0.012,
    CNY: 0.14,
    SGD: 0.75,
    HKD: 0.13,
    KRW: 0.00074,
    SEK: 0.095,
    NZD: 0.60,
};

export interface FinancialCalculationOptions {
    displayCurrency?: string;
    exchangeRates?: Record<string, number>;
}

export interface ConversionResult {
    amount: number;
    converted: boolean;
    missingRate: boolean;
    nativeAmount: number;
    nativeCurrency: string;
}

export interface CostByUniversityItem {
    id: string;
    name: string;
    value: number;
    nativeAmount: number;
    nativeCurrency: string;
    missingRate: boolean;
}

export interface ScholarshipSummaryItem {
    id: string | number;
    name: string;
    amount: number;
    nativeAmount: number;
    nativeCurrency: string;
    status: ScholarshipStatus;
    university: string;
    missingRate: boolean;
}

export interface CostPerChanceItem {
    id: string;
    name: string;
    fullName: string;
    fee: number;
    nativeFee: number;
    nativeCurrency: string;
    chance: number;
    costPerPercent: number;
    missingRate: boolean;
}

export interface AcceptedOfferComparisonItem {
    id: string;
    name: string;
    fullName: string;
    stipend: number;
    nativeStipend: number;
    nativeCurrency: string;
    tuitionWaiver: number;
    applicationFee: number;
    awardedScholarships: number;
    packageValue: number;
    hasInsurance: boolean;
    hasAssistantship: boolean;
    missingRate: boolean;
}

export interface FinancialSummary {
    displayCurrency: string;
    totalAppFees: number;
    totalTestCosts: number;
    totalCost: number;
    averageCostPerApp: number;
    averageApplicationFee: number;
    totalStipendPotential: number;
    totalAwardedScholarships: number;
    totalFundingIncome: number;
    netValue: number;
    costByUniversity: CostByUniversityItem[];
    scholarships: ScholarshipSummaryItem[];
    costPerChance: CostPerChanceItem[];
    acceptedOffers: AcceptedOfferComparisonItem[];
    missingRateCurrencies: string[];
}

export const normalizeCurrencyCode = (currency?: string | null): string => {
    const trimmed = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
    return trimmed || DEFAULT_CURRENCY;
};

export const getEffectiveExchangeRates = (overrides?: Record<string, number>): Record<string, number> => {
    const merged: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES };
    if (overrides && typeof overrides === 'object') {
        for (const [rawCode, rate] of Object.entries(overrides)) {
            const code = normalizeCurrencyCode(rawCode);
            if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
                merged[code] = rate;
            }
        }
    }
    return merged;
};

export const convertCurrency = (
    amount: number,
    fromCurrency: string | undefined | null,
    toCurrency: string | undefined | null,
    exchangeRates?: Record<string, number>
): ConversionResult => {
    const nativeAmount = Number.isFinite(amount) ? amount : 0;
    const from = normalizeCurrencyCode(fromCurrency);
    const to = normalizeCurrencyCode(toCurrency);

    if (from === to) {
        return {
            amount: nativeAmount,
            converted: true,
            missingRate: false,
            nativeAmount,
            nativeCurrency: from,
        };
    }

    const rates = exchangeRates ?? DEFAULT_EXCHANGE_RATES;
    const fromRate = rates[from];
    const toRate = rates[to];

    if (
        typeof fromRate !== 'number' ||
        !Number.isFinite(fromRate) ||
        fromRate <= 0 ||
        typeof toRate !== 'number' ||
        !Number.isFinite(toRate) ||
        toRate <= 0
    ) {
        return {
            amount: nativeAmount,
            converted: false,
            missingRate: true,
            nativeAmount,
            nativeCurrency: from,
        };
    }

    return {
        amount: (nativeAmount * fromRate) / toRate,
        converted: true,
        missingRate: false,
        nativeAmount,
        nativeCurrency: from,
    };
};

export const isFeeWaived = (app: Application): boolean => {
    return app.feeWaiverStatus === ApplicationFeeWaiverStatus.Granted;
};

export const getNetApplicationFeeNative = (app: Application): number => {
    if (isFeeWaived(app)) return 0;
    const fee = app.applicationFee || 0;
    return Number.isFinite(fee) && fee > 0 ? fee : 0;
};

export const getAnnualizedStipendNative = (offer?: FinancialOffer): number => {
    if (!offer || !offer.received) return 0;
    const raw = offer.stipendAmount || 0;
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return offer.stipendFrequency === StipendFrequency.Monthly ? raw * 12 : raw;
};

const ESTIMATED_BASE_TUITION_USD = 50000;

export const calculateFinancialSummary = (
    applications: Application[],
    options?: FinancialCalculationOptions
): FinancialSummary => {
    const displayCurrency = normalizeCurrencyCode(options?.displayCurrency);
    const rates = getEffectiveExchangeRates(options?.exchangeRates);

    let totalAppFees = 0;
    let totalTestCosts = 0;
    let totalStipendPotential = 0;
    let totalAwardedScholarships = 0;
    const positiveConvertedFees: number[] = [];

    const costByUniversity: CostByUniversityItem[] = [];
    const scholarships: ScholarshipSummaryItem[] = [];
    const costPerChance: CostPerChanceItem[] = [];
    const acceptedOffers: AcceptedOfferComparisonItem[] = [];
    const missingRateSet = new Set<string>();

    const recordMissingRate = (currency: string, result: ConversionResult) => {
        if (result.missingRate) {
            if (!rates[result.nativeCurrency]) {
                missingRateSet.add(result.nativeCurrency);
            }
            if (!rates[displayCurrency]) {
                missingRateSet.add(displayCurrency);
            }
        }
    };

    applications.forEach(app => {
        const appCurrency = normalizeCurrencyCode(app.currency);
        const netFeeNative = getNetApplicationFeeNative(app);
        const greCostNative = Number.isFinite(app.gre?.cost) ? (app.gre?.cost || 0) : 0;
        const englishCostNative = Number.isFinite(app.englishTest?.cost) ? (app.englishTest?.cost || 0) : 0;
        const testCostsNative = greCostNative + englishCostNative;
        const appTotalNative = netFeeNative + testCostsNative;

        const feeConv = convertCurrency(netFeeNative, appCurrency, displayCurrency, rates);
        const testConv = convertCurrency(testCostsNative, appCurrency, displayCurrency, rates);
        const totalConv = convertCurrency(appTotalNative, appCurrency, displayCurrency, rates);

        if (netFeeNative > 0) {
            recordMissingRate(appCurrency, feeConv);
        }
        if (testCostsNative > 0) {
            recordMissingRate(appCurrency, testConv);
        }

        if (feeConv.converted) {
            totalAppFees += feeConv.amount;
            if (feeConv.amount > 0) {
                positiveConvertedFees.push(feeConv.amount);
            }
        }

        if (testConv.converted) {
            totalTestCosts += testConv.amount;
        }

        if (appTotalNative > 0) {
            costByUniversity.push({
                id: app.id,
                name: app.universityName,
                value: totalConv.converted ? totalConv.amount : 0,
                nativeAmount: appTotalNative,
                nativeCurrency: appCurrency,
                missingRate: totalConv.missingRate,
            });
        }

        // Cost per admission chance analysis (waiver-aware)
        if (app.admissionChance && app.admissionChance > 0) {
            const feeForChart = feeConv.converted ? feeConv.amount : 0;
            costPerChance.push({
                id: app.id,
                name: app.universityName.length > 15 ? app.universityName.substring(0, 15) + '...' : app.universityName,
                fullName: app.universityName,
                fee: feeForChart,
                nativeFee: netFeeNative,
                nativeCurrency: appCurrency,
                chance: app.admissionChance,
                costPerPercent: feeForChart / app.admissionChance,
                missingRate: netFeeNative > 0 && feeConv.missingRate,
            });
        }

        // Financial Offers
        let appAwardedScholarshipsConverted = 0;
        if (app.scholarships) {
            app.scholarships.forEach(sch => {
                const schCurrency = normalizeCurrencyCode(sch.currency || appCurrency);
                const schAmountNative = Number.isFinite(sch.amount) ? sch.amount : 0;
                const schConv = convertCurrency(schAmountNative, schCurrency, displayCurrency, rates);
                if (schAmountNative > 0) {
                    recordMissingRate(schCurrency, schConv);
                }

                scholarships.push({
                    id: sch.id,
                    name: sch.name,
                    amount: schConv.converted ? schConv.amount : schAmountNative,
                    nativeAmount: schAmountNative,
                    nativeCurrency: schCurrency,
                    status: sch.status,
                    university: app.universityName,
                    missingRate: schAmountNative > 0 && schConv.missingRate,
                });

                if (sch.status === ScholarshipStatus.Awarded && schConv.converted) {
                    totalAwardedScholarships += schConv.amount;
                    appAwardedScholarshipsConverted += schConv.amount;
                }
            });
        }

        if (app.financialOffer && app.financialOffer.received) {
            const offer = app.financialOffer;
            const offerCurrency = normalizeCurrencyCode(offer.currency || appCurrency);
            const annualStipendNative = getAnnualizedStipendNative(offer);
            const stipendConv = convertCurrency(annualStipendNative, offerCurrency, displayCurrency, rates);

            if (annualStipendNative > 0) {
                recordMissingRate(offerCurrency, stipendConv);
            }

            if (stipendConv.converted) {
                totalStipendPotential += stipendConv.amount;
            }

            if (app.status === ApplicationStatus.Accepted) {
                const tuitionConv = convertCurrency(ESTIMATED_BASE_TUITION_USD, DEFAULT_CURRENCY, displayCurrency, rates);
                const estimatedTuition = tuitionConv.converted ? tuitionConv.amount : ESTIMATED_BASE_TUITION_USD;
                const tuitionSavings = estimatedTuition * ((offer.tuitionWaiver || 0) / 100);
                const stipendValue = stipendConv.converted ? stipendConv.amount : 0;
                const totalPackageValue = stipendValue + tuitionSavings + appAwardedScholarshipsConverted;

                acceptedOffers.push({
                    id: app.id,
                    name: app.universityName.length > 20
                        ? app.universityName.substring(0, 20) + '...'
                        : app.universityName,
                    fullName: app.universityName,
                    stipend: stipendValue,
                    nativeStipend: annualStipendNative,
                    nativeCurrency: offerCurrency,
                    tuitionWaiver: offer.tuitionWaiver || 0,
                    applicationFee: feeConv.converted ? feeConv.amount : 0,
                    awardedScholarships: appAwardedScholarshipsConverted,
                    packageValue: totalPackageValue,
                    hasInsurance: offer.healthInsurance !== 'None',
                    hasAssistantship: offer.assistantship !== 'None',
                    missingRate: annualStipendNative > 0 && stipendConv.missingRate,
                });
            }
        }
    });

    const totalCost = totalAppFees + totalTestCosts;
    const averageCostPerApp = applications.length > 0 ? totalCost / applications.length : 0;
    const averageApplicationFee = positiveConvertedFees.length > 0
        ? positiveConvertedFees.reduce((sum, fee) => sum + fee, 0) / positiveConvertedFees.length
        : 0;
    const totalFundingIncome = totalStipendPotential + totalAwardedScholarships;
    const netValue = totalFundingIncome - totalCost;

    return {
        displayCurrency,
        totalAppFees,
        totalTestCosts,
        totalCost,
        averageCostPerApp,
        averageApplicationFee,
        totalStipendPotential,
        totalAwardedScholarships,
        totalFundingIncome,
        netValue,
        costByUniversity: costByUniversity.sort((a, b) => b.value - a.value),
        scholarships,
        costPerChance: costPerChance.sort((a, b) => a.costPerPercent - b.costPerPercent),
        acceptedOffers,
        missingRateCurrencies: Array.from(missingRateSet).sort(),
    };
};
