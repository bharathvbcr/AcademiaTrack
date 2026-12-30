import React from 'react';
import { Application } from '../types';
import { FEE_WAIVER_STATUS_OPTIONS } from '../constants';
import { useStatusRegistryContext } from '../contexts/StatusRegistryContext';
import { FieldSet, Input, Select } from './ApplicationFormUI';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../utils/financialCalculator';
import { getCurrencySymbol } from '../utils/formatters';

interface SubmissionDetailsSectionProps {
    appData: Omit<Application, 'id'>;
    handleChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
    handleNumericChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const SubmissionDetailsSection: React.FC<SubmissionDetailsSectionProps> = ({ appData, handleChange, handleNumericChange }) => {
    const activeCurrency = appData.currency || DEFAULT_CURRENCY;
    const currencySymbol = getCurrencySymbol(activeCurrency);
    const currencyOptions = SUPPORTED_CURRENCIES.some(c => c.code === activeCurrency)
        ? SUPPORTED_CURRENCIES
        : [...SUPPORTED_CURRENCIES, { code: activeCurrency, name: activeCurrency }];
    const { statuses, getStatusLabel } = useStatusRegistryContext();
    const hasCurrentStatus = statuses.some(s => s.status === appData.status);

    return (
        <FieldSet legend="Submission Details">
            <Select label="Application Status" name="status" value={appData.status} onChange={handleChange}>
                {statuses.map(s => (
                    <option key={s.id} value={s.status}>{s.name}</option>
                ))}
                {!hasCurrentStatus && appData.status && (
                    <option key={appData.status} value={appData.status}>{getStatusLabel(appData.status)}</option>
                )}
            </Select>
            <Input label="Submission Portal Link" name="portalLink" type="url" value={appData.portalLink} onChange={handleChange} />
            <div>
                <label htmlFor="applicationFee" className="block text-sm font-medium text-[#a1a1aa] mb-1.5">
                    Application Fee ({currencySymbol})
                </label>
                <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center liquid-glass-input border border-[#27272a] bg-[#18181b] rounded-lg focus-within:ring-2 focus-within:ring-[#dc2626] focus-within:border-transparent transition">
                        <span
                            className="pl-3 pr-1.5 text-sm text-[#a1a1aa] select-none shrink-0"
                            data-testid="application-fee-currency-prefix"
                        >
                            {currencySymbol}
                        </span>
                        <input
                            id="applicationFee"
                            name="applicationFee"
                            type="number"
                            value={appData.applicationFee}
                            onChange={handleNumericChange}
                            min="0"
                            className="w-full py-2 pr-3 bg-transparent text-[#f4f4f5] placeholder:text-[#a1a1aa]/50 focus:outline-none"
                        />
                    </div>
                    <select
                        name="currency"
                        aria-label="Application Fee Currency"
                        value={activeCurrency}
                        onChange={handleChange}
                        className="w-24 px-2 py-2 liquid-glass-input border border-[#27272a] bg-[#18181b] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#dc2626] text-[#f4f4f5] text-sm"
                    >
                        {currencyOptions.map(curr => (
                            <option key={curr.code} value={curr.code}>{curr.code}</option>
                        ))}
                    </select>
                </div>
            </div>
            <Select label="Fee Waiver Status" name="feeWaiverStatus" value={appData.feeWaiverStatus} onChange={handleChange}>
                {FEE_WAIVER_STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
        </FieldSet>
    );
};

export default SubmissionDetailsSection;
