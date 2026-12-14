import React from 'react';
import { Application } from '../types';
import { STATUS_OPTIONS, FEE_WAIVER_STATUS_OPTIONS, SUPPORTED_CURRENCIES } from '../constants';
import { getCurrencySymbol } from '../utils/formatters';
import { FieldSet, Input, Select } from './ApplicationFormUI';

interface SubmissionDetailsSectionProps {
    appData: Omit<Application, 'id'>;
    handleChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
    handleNumericChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const SubmissionDetailsSection: React.FC<SubmissionDetailsSectionProps> = ({ appData, handleChange, handleNumericChange }) => {
    const currencyCode = appData.currency || 'USD';
    const currencySymbol = getCurrencySymbol(currencyCode);

    return (
        <FieldSet legend="Submission Details">
            <Select label="Application Status" name="status" value={appData.status} onChange={handleChange}>
                {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
            <Input label="Submission Portal Link" name="portalLink" type="url" value={appData.portalLink} onChange={handleChange} />
            <Select label="Currency" name="currency" value={currencyCode} onChange={handleChange}>
                {SUPPORTED_CURRENCIES.map(c => (
                    <option key={c.code} value={c.code}>{c.code} — {c.label}</option>
                ))}
            </Select>
            <Input label={`Application Fee (${currencySymbol})`} name="applicationFee" type="number" value={appData.applicationFee} onChange={handleNumericChange} min="0" />
            <Input
                label={`Estimated Annual Tuition (${currencySymbol})`}
                name="estimatedTuition"
                type="number"
                value={appData.estimatedTuition ?? ''}
                onChange={handleNumericChange}
                min="0"
                placeholder="Optional (e.g. 52000)"
            />
            <Select label="Fee Waiver Status" name="feeWaiverStatus" value={appData.feeWaiverStatus} onChange={handleChange}>
                {FEE_WAIVER_STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
        </FieldSet>
    );
};

export default SubmissionDetailsSection;
