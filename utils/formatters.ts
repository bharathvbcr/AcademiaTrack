export interface FormatCurrencyOptions {
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
}

export const getCurrencySymbol = (currency: string = 'USD'): string => {
    const normalized = (currency || 'USD').trim().toUpperCase();
    try {
        const parts = new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalized,
            currencyDisplay: 'narrowSymbol',
        }).formatToParts(0);
        const symbol = parts.find(part => part.type === 'currency')?.value;
        return symbol || normalized;
    } catch {
        return normalized;
    }
};

export const formatCurrency = (
    amount: number | undefined | null,
    currency: string = 'USD',
    options?: FormatCurrencyOptions,
): string => {
    if (amount === undefined || amount === null || Number.isNaN(amount)) return '-';
    const normalized = (currency || 'USD').trim().toUpperCase();
    const minDigits = options?.minimumFractionDigits ?? 0;
    const maxDigits = options?.maximumFractionDigits ?? minDigits;
    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalized,
            minimumFractionDigits: minDigits,
            maximumFractionDigits: maxDigits,
        }).format(amount);
    } catch {
        return `${normalized} ${amount.toLocaleString('en-US', {
            minimumFractionDigits: minDigits,
            maximumFractionDigits: maxDigits,
        })}`;
    }
};
