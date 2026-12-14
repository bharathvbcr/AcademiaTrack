import React, { useMemo, useState } from 'react';
import { Application } from '../types';
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import ComparisonView from './ComparisonView';
import {
    calculateFinancialSummary,
    SUPPORTED_CURRENCIES,
} from '../utils/financialCalculator';
import { formatCurrency } from '../utils/formatters';
import { useCurrencySettings } from '../hooks/useCurrencySettings';

interface BudgetViewProps {
    applications: Application[];
}

const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b'];

const BudgetView: React.FC<BudgetViewProps> = ({ applications }) => {
    const {
        displayCurrency,
        setDisplayCurrency,
        effectiveRates,
        setExchangeRateRelativeToDisplay,
        getRateRelativeToDisplay,
        resetExchangeRates,
        hasCustomRates,
    } = useCurrencySettings();

    const [showRatesPanel, setShowRatesPanel] = useState(false);

    const {
        totalAppFees,
        totalTestCosts,
        totalCost,
        averageCostPerApp,
        totalStipendPotential,
        totalAwardedScholarships,
        totalFundingIncome,
        netValue,
        scholarships,
        costPerChance,
        missingRateCurrencies,
    } = useMemo(
        () => calculateFinancialSummary(applications, { displayCurrency, exchangeRates: effectiveRates }),
        [applications, displayCurrency, effectiveRates]
    );

    const expenseBreakdown = [
        { name: 'Application Fees', value: totalAppFees },
        { name: 'Test Costs', value: totalTestCosts },
    ].filter(item => item.value > 0);

    const editableCurrencies = useMemo(() => {
        const knownCodes = new Set(SUPPORTED_CURRENCIES.map(c => c.code));
        const extraMissing = missingRateCurrencies
            .filter(code => !knownCodes.has(code))
            .map(code => ({ code, name: code }));
        return [...SUPPORTED_CURRENCIES, ...extraMissing].filter(c => c.code !== displayCurrency);
    }, [displayCurrency, missingRateCurrencies]);

    const displayCurrencyOptions = useMemo(() => {
        const knownCodes = new Set(SUPPORTED_CURRENCIES.map(c => c.code));
        if (knownCodes.has(displayCurrency)) return SUPPORTED_CURRENCIES;
        return [...SUPPORTED_CURRENCIES, { code: displayCurrency, name: displayCurrency }];
    }, [displayCurrency]);

    return (
        <div className="space-y-6 animate-fade-in">
            {/* Currency & Offline Exchange Rate Controls */}
            <div className="liquid-glass-card p-4 rounded-2xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <label htmlFor="budget-display-currency" className="text-sm font-medium text-[#a1a1aa]">
                            Display Currency
                        </label>
                        <select
                            id="budget-display-currency"
                            aria-label="Display Currency"
                            value={displayCurrency}
                            onChange={(e) => setDisplayCurrency(e.target.value)}
                            className="px-3 py-1.5 text-sm bg-[#18181b] border border-[#27272a] rounded-lg text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        >
                            {displayCurrencyOptions.map(curr => (
                                <option key={curr.code} value={curr.code}>
                                    {curr.code} — {curr.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex items-center gap-2">
                        {hasCustomRates && (
                            <span className="text-xs px-2 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                Custom FX rates active
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => setShowRatesPanel(prev => !prev)}
                            aria-expanded={showRatesPanel}
                            className="px-3 py-1.5 text-sm font-medium text-[#f4f4f5] bg-[#27272a] hover:bg-[#3f3f46] rounded-lg transition-colors flex items-center gap-1.5"
                        >
                            <span className="material-symbols-outlined text-base" aria-hidden="true">currency_exchange</span>
                            <span>Exchange Rates</span>
                        </button>
                    </div>
                </div>

                {missingRateCurrencies.length > 0 && (
                    <div
                        role="status"
                        className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2"
                    >
                        <span>
                            Missing offline exchange rates for: <strong>{missingRateCurrencies.join(', ')}</strong>. Items in these currencies keep their native amounts visible and are excluded from converted totals until a rate is set.
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowRatesPanel(true)}
                            className="underline font-medium text-amber-300 hover:text-amber-100"
                        >
                            Configure rates
                        </button>
                    </div>
                )}

                {showRatesPanel && (
                    <div className="pt-3 border-t border-[#27272a] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-[#a1a1aa]">
                                Offline exchange rates (1 unit = {displayCurrency}). Changes are saved locally and never alter stored native amounts.
                            </p>
                            {hasCustomRates && (
                                <button
                                    type="button"
                                    onClick={resetExchangeRates}
                                    className="text-xs px-2.5 py-1 rounded-lg border border-[#3f3f46] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                                >
                                    Reset Defaults
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                            {editableCurrencies.map(curr => {
                                const rate = getRateRelativeToDisplay(curr.code);
                                return (
                                    <div key={curr.code} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#09090b] border border-[#27272a]">
                                        <label htmlFor={`fx-rate-${curr.code}`} className="text-xs font-medium text-[#f4f4f5] shrink-0">
                                            1 {curr.code} =
                                        </label>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                id={`fx-rate-${curr.code}`}
                                                aria-label={`Exchange rate for ${curr.code} to ${displayCurrency}`}
                                                type="number"
                                                step="0.0001"
                                                min="0.0001"
                                                value={rate !== undefined ? Number(rate.toFixed(4)) : ''}
                                                placeholder="Rate"
                                                onChange={(e) => {
                                                    const parsed = parseFloat(e.target.value);
                                                    if (!Number.isNaN(parsed) && parsed > 0) {
                                                        setExchangeRateRelativeToDisplay(curr.code, parsed);
                                                    }
                                                }}
                                                className="w-24 px-2 py-1 text-xs bg-[#18181b] border border-[#27272a] rounded text-[#f4f4f5] focus:outline-none focus:ring-1 focus:ring-[#dc2626]"
                                            />
                                            <span className="text-xs text-[#a1a1aa]">{displayCurrency}</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Total Expenses</h3>
                    <p className="text-3xl font-bold text-[#f4f4f5] mt-2" data-testid="budget-total-expenses">
                        {formatCurrency(totalCost, displayCurrency)}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Avg. Cost per App</h3>
                    <p className="text-3xl font-bold text-[#f4f4f5] mt-2" data-testid="budget-avg-cost">
                        {formatCurrency(Math.round(averageCostPerApp), displayCurrency)}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Potential Income</h3>
                    <p className="text-3xl font-bold text-[#10b981] mt-2" data-testid="budget-potential-income">
                        {formatCurrency(totalFundingIncome, displayCurrency)}
                    </p>
                    <p className="text-xs text-[#a1a1aa]/50 mt-1">
                        {totalAwardedScholarships > 0
                            ? `Stipends (${formatCurrency(totalStipendPotential, displayCurrency)}) + Awarded Scholarships (${formatCurrency(totalAwardedScholarships, displayCurrency)})`
                            : 'Annualized Stipends & Awarded Scholarships'}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Net Value</h3>
                    <p
                        className={`text-3xl font-bold mt-2 ${netValue >= 0 ? 'text-[#10b981]' : 'text-[#dc2626]'}`}
                        data-testid="budget-net-value"
                    >
                        {formatCurrency(netValue, displayCurrency)}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Expense Breakdown */}
                <div className="liquid-glass-card p-6 rounded-3xl">
                    <h3 className="text-lg font-semibold text-[#f4f4f5] mb-6">Expense Breakdown</h3>
                    <div className="h-80">
                        {expenseBreakdown.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={expenseBreakdown}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={60}
                                        outerRadius={100}
                                        paddingAngle={5}
                                        dataKey="value"
                                    >
                                        {expenseBreakdown.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} stroke="none" />
                                        ))}
                                    </Pie>
                                    <Tooltip
                                        formatter={(value) => formatCurrency(typeof value === 'number' ? value : Number(value ?? 0), displayCurrency)}
                                        contentStyle={{ backgroundColor: 'rgba(255, 255, 255, 0.9)', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                                        itemStyle={{ color: '#1e293b' }}
                                    />
                                    <Legend verticalAlign="bottom" height={36} />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="h-full flex items-center justify-center text-[#a1a1aa]/60 text-sm">
                                No expenses tracked yet
                            </div>
                        )}
                    </div>
                </div>

                {/* Offer Comparison charts (wired from formerly unwired ComparisonView) */}
                <ComparisonView
                    applications={applications}
                    displayCurrency={displayCurrency}
                    exchangeRates={effectiveRates}
                />
            </div>

            {/* Scholarships List */}
            <div className="liquid-glass-card p-6 rounded-3xl">
                <h3 className="text-lg font-semibold text-[#f4f4f5] mb-6">Scholarships & Grants</h3>
                {scholarships.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {scholarships.map((sch, index) => (
                            <div key={`${sch.id}-${index}`} className="p-4 rounded-xl liquid-glass">
                                <div className="flex justify-between items-start mb-2">
                                    <h4 className="font-medium text-[#f4f4f5] truncate pr-2" title={sch.name}>{sch.name}</h4>
                                    <span className={`text-xs px-2 py-0.5 rounded-full ${sch.status === 'Awarded' ? 'bg-[rgba(16,185,129,0.2)] text-[#10b981]' : 'bg-[#dc2626]/10 text-[#dc2626]'}`}>
                                        {sch.status}
                                    </span>
                                </div>
                                <p className="text-sm text-[#a1a1aa]/70 mb-1">{sch.university}</p>
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-lg font-bold text-[#f4f4f5]">
                                        {sch.missingRate
                                            ? formatCurrency(sch.nativeAmount, sch.nativeCurrency)
                                            : formatCurrency(sch.amount, displayCurrency)}
                                    </p>
                                    {sch.missingRate ? (
                                        <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                            No FX rate
                                        </span>
                                    ) : sch.nativeCurrency !== displayCurrency ? (
                                        <span className="text-xs text-[#a1a1aa]/70">
                                            Native: {formatCurrency(sch.nativeAmount, sch.nativeCurrency)}
                                        </span>
                                    ) : null}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="text-center py-8 text-[#a1a1aa]/70">
                        No scholarships tracked.
                    </div>
                )}
            </div>

            {/* Cost per Admission Chance Analysis */}
            {costPerChance.length > 0 && (
                <div className="liquid-glass-card p-6 rounded-3xl">
                    <h3 className="text-lg font-semibold text-[#f4f4f5] mb-2">Cost per Admission Chance</h3>
                    <p className="text-sm text-[#a1a1aa]/70 mb-6">
                        Lower cost per 1% admission chance = better ROI. Add admission chance estimates to your applications to see this analysis.
                    </p>
                    <div className="h-80">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={costPerChance} layout="vertical" margin={{ left: 20, right: 20 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                <XAxis
                                    type="number"
                                    tickFormatter={(value) => formatCurrency(value, displayCurrency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    label={{ value: 'Cost per 1% Chance', position: 'bottom', offset: 0 }}
                                />
                                <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11 }} />
                                <Tooltip
                                    formatter={(value, _name, item) => [
                                        `${formatCurrency(typeof value === 'number' ? value : Number(value ?? 0), displayCurrency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per 1%`,
                                        `Fee: ${formatCurrency(item?.payload?.fee, displayCurrency)} | Chance: ${item?.payload?.chance}%`
                                    ]}
                                    contentStyle={{
                                        backgroundColor: 'rgba(255, 255, 255, 0.95)',
                                        borderRadius: '8px',
                                        border: 'none',
                                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                                    }}
                                    itemStyle={{ color: '#1e293b' }}
                                />
                                <Bar dataKey="costPerPercent" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                        {costPerChance.slice(0, 3).map((app, index) => (
                            <div key={app.id} className={`p-3 rounded-lg ${index === 0 ? 'bg-[rgba(16,185,129,0.2)] border border-[#10b981]/30' : 'liquid-glass'}`}>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                    {index === 0 && <span className="text-[#10b981] text-xs font-medium">Best ROI</span>}
                                    {app.missingRate && (
                                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                            No FX rate
                                        </span>
                                    )}
                                </div>
                                <p className="font-medium text-[#f4f4f5] truncate" title={app.fullName}>{app.name}</p>
                                <div className="flex justify-between text-sm mt-1">
                                    <span className="text-[#a1a1aa]/70">
                                        Fee: {app.missingRate
                                            ? formatCurrency(app.nativeFee, app.nativeCurrency)
                                            : formatCurrency(app.fee, displayCurrency)}
                                    </span>
                                    <span className="text-[#a1a1aa]/70">Chance: {app.chance}%</span>
                                </div>
                                <p className="text-lg font-bold text-[#dc2626]">
                                    {formatCurrency(app.costPerPercent, displayCurrency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/1%
                                </p>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export default BudgetView;

