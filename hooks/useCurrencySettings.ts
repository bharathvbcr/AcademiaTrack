import { useCallback, useMemo } from 'react';
import { useLocalStorage } from './useLocalStorage';
import {
    DEFAULT_CURRENCY,
    DISPLAY_CURRENCY_STORAGE_KEY,
    EXCHANGE_RATES_STORAGE_KEY,
    getEffectiveExchangeRates,
    normalizeCurrencyCode,
} from '../utils/financialCalculator';

export const useCurrencySettings = () => {
    const [storedDisplayCurrency, setStoredDisplayCurrency] = useLocalStorage<string>(
        DISPLAY_CURRENCY_STORAGE_KEY,
        DEFAULT_CURRENCY
    );
    const [customRates, setCustomRates] = useLocalStorage<Record<string, number>>(
        EXCHANGE_RATES_STORAGE_KEY,
        {}
    );

    const displayCurrency = normalizeCurrencyCode(storedDisplayCurrency);

    const effectiveRates = useMemo(
        () => getEffectiveExchangeRates(customRates),
        [customRates]
    );

    const setDisplayCurrency = useCallback(
        (currency: string) => {
            setStoredDisplayCurrency(normalizeCurrencyCode(currency));
        },
        [setStoredDisplayCurrency]
    );

    /**
     * Sets the exchange rate for `currency` expressed in units of `displayCurrency`
     * (i.e. 1 `currency` = `rateInDisplayCurrency` `displayCurrency`).
     */
    const setExchangeRateRelativeToDisplay = useCallback(
        (currency: string, rateInDisplayCurrency: number) => {
            const code = normalizeCurrencyCode(currency);
            if (!Number.isFinite(rateInDisplayCurrency) || rateInDisplayCurrency <= 0) {
                return;
            }
            const displayRateInUsd = effectiveRates[displayCurrency] || 1;
            const rateInUsd = rateInDisplayCurrency * displayRateInUsd;
            setCustomRates(prev => ({
                ...prev,
                [code]: rateInUsd,
            }));
        },
        [displayCurrency, effectiveRates, setCustomRates]
    );

    const getRateRelativeToDisplay = useCallback(
        (currency: string): number | undefined => {
            const code = normalizeCurrencyCode(currency);
            if (code === displayCurrency) return 1;
            const fromRate = effectiveRates[code];
            const toRate = effectiveRates[displayCurrency];
            if (!fromRate || !toRate) return undefined;
            return fromRate / toRate;
        },
        [displayCurrency, effectiveRates]
    );

    const resetExchangeRates = useCallback(() => {
        setCustomRates({});
    }, [setCustomRates]);

    const hasCustomRates = Object.keys(customRates || {}).length > 0;

    return {
        displayCurrency,
        setDisplayCurrency,
        customRates,
        effectiveRates,
        setExchangeRateRelativeToDisplay,
        getRateRelativeToDisplay,
        resetExchangeRates,
        hasCustomRates,
    };
};
