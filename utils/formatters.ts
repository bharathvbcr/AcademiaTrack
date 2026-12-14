export interface FormatCurrencyOptions {
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
}

export const formatCurrency = (
    amount: number | undefined | null,
    currency: string = 'USD',
    options?: FormatCurrencyOptions
): string => {
    if (amount === undefined || amount === null || Number.isNaN(amount)) return '-';
    const normalizedCurrency = (currency || 'USD').trim().toUpperCase();
    const minimumFractionDigits = options?.minimumFractionDigits ?? 0;
    const maximumFractionDigits = options?.maximumFractionDigits ?? minimumFractionDigits;

    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalizedCurrency,
            minimumFractionDigits,
            maximumFractionDigits,
        }).format(amount);
    } catch {
        const formattedNumber = new Intl.NumberFormat('en-US', {
            minimumFractionDigits,
            maximumFractionDigits,
        }).format(amount);
        return `${normalizedCurrency} ${formattedNumber}`;
    }
};

export const getCurrencySymbol = (currency: string = 'USD'): string => {
    const normalizedCurrency = (currency || 'USD').trim().toUpperCase();
    try {
        const parts = new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalizedCurrency,
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
        }).formatToParts(0);
        const symbolPart = parts.find(part => part.type === 'currency');
        return symbolPart?.value || normalizedCurrency;
    } catch {
        return normalizedCurrency;
    }
};

export const formatCompactCurrency = (amount: number | undefined | null, currency: string = 'USD'): string => {
    if (amount === undefined || amount === null || Number.isNaN(amount)) return '-';
    const normalizedCurrency = (currency || 'USD').trim().toUpperCase();
    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalizedCurrency,
            notation: 'compact',
            minimumFractionDigits: 0,
            maximumFractionDigits: 1,
        }).format(amount);
    } catch {
        return `${normalizedCurrency} ${amount.toLocaleString()}`;
    }
};

