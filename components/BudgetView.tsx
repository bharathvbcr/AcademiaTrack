import React, { useMemo, useState } from 'react';
import { Application, SharedExamCosts, StipendFrequency } from '../types';
import { DEFAULT_SHARED_EXAM_COSTS, SUPPORTED_CURRENCIES } from '../constants';
import { formatCurrency, getCurrencySymbol } from '../utils/formatters';
import { useOptionalWorkspaceSelector, useOptionalWorkspaceStore } from '../contexts/WorkspaceStoreContext';
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import ComparisonView from './ComparisonView';

interface BudgetViewProps {
    applications: Application[];
    onEdit?: (app: Application) => void;
}

const COLORS = ['#3b82f6', '#f59e0b', '#ef4444', '#10b981'];

const DARK_TOOLTIP_STYLE = {
    backgroundColor: '#18181b',
    borderRadius: '0.75rem',
    border: '1px solid #27272a',
    color: '#f4f4f5',
};

const BudgetView: React.FC<BudgetViewProps> = ({ applications, onEdit }) => {
    const store = useOptionalWorkspaceStore();
    const storeExamCosts = useOptionalWorkspaceSelector(
        state => state.sharedExamCosts,
        DEFAULT_SHARED_EXAM_COSTS,
    );
    const [localExamCosts, setLocalExamCosts] = useState<SharedExamCosts>(DEFAULT_SHARED_EXAM_COSTS);
    const sharedExamCosts = store ? storeExamCosts : localExamCosts;

    const updateSharedExamCosts = (patch: Partial<SharedExamCosts>) => {
        const next: SharedExamCosts = {
            ...sharedExamCosts,
            ...patch,
        };
        if (store) {
            store.dispatch({ type: 'SET_SHARED_EXAM_COSTS', costs: next });
        } else {
            setLocalExamCosts(next);
        }
    };

    const ledgerCurrency = sharedExamCosts.currency || 'USD';
    const ledgerSymbol = getCurrencySymbol(ledgerCurrency);

    const {
        totalAppFees,
        scoreReportFees,
        sharedExamTotal,
        totalCost,
        bestOffer,
        scholarships,
        costPerChance,
        distinctCurrencies,
    } = useMemo(() => {
        interface BestOfferSummary {
            annualStipend: number;
            universityName: string;
            currency: string;
            app: Application;
        }
        let totalAppFees = 0;
        let scoreReportFees = 0;
        let bestOffer: BestOfferSummary | null = null;
        const scholarships: {
            name: string;
            amount: number;
            status: string;
            university: string;
            currency: string;
            app: Application;
        }[] = [];
        const costPerChance: {
            name: string;
            fullName: string;
            fee: number;
            chance: number;
            costPerPercent: number;
            currency: string;
            app: Application;
        }[] = [];
        const currencies = new Set<string>();

        applications.forEach(app => {
            const appCurrency = app.currency || 'USD';
            currencies.add(appCurrency);

            const appFee = app.applicationFee || 0;
            const greReportFee = app.gre?.cost || 0;
            const englishReportFee = app.englishTest?.cost || 0;

            totalAppFees += appFee;
            scoreReportFees += greReportFee + englishReportFee;

            // Cost per admission chance analysis
            if (app.admissionChance && app.admissionChance > 0) {
                costPerChance.push({
                    name: app.universityName.length > 15 ? app.universityName.substring(0, 15) + '...' : app.universityName,
                    fullName: app.universityName,
                    fee: appFee,
                    chance: app.admissionChance,
                    costPerPercent: appFee / app.admissionChance,
                    currency: appCurrency,
                    app,
                });
            }

            // Track the single Best Offer (competing offers are mutually exclusive, not additive)
            if (app.financialOffer && app.financialOffer.received) {
                let annualStipend = app.financialOffer.stipendAmount || 0;
                if (app.financialOffer.stipendFrequency === StipendFrequency.Monthly) {
                    annualStipend *= 12;
                }
                const offerCurrency = app.financialOffer.currency || appCurrency;
                if (!bestOffer || annualStipend > bestOffer.annualStipend) {
                    bestOffer = {
                        annualStipend,
                        universityName: app.universityName,
                        currency: offerCurrency,
                        app,
                    };
                }
            }

            // Scholarships
            if (app.scholarships) {
                app.scholarships.forEach(sch => {
                    scholarships.push({
                        name: sch.name,
                        amount: sch.amount,
                        status: sch.status,
                        university: app.universityName,
                        currency: appCurrency,
                        app,
                    });
                });
            }
        });

        const sharedExamTotal =
            (sharedExamCosts.greExamFee || 0) +
            (sharedExamCosts.englishExamFee || 0) +
            (sharedExamCosts.otherExamFees || 0);

        return {
            totalAppFees,
            scoreReportFees,
            sharedExamTotal,
            totalCost: totalAppFees + scoreReportFees + sharedExamTotal,
            bestOffer: bestOffer as BestOfferSummary | null,
            scholarships,
            costPerChance: costPerChance.sort((a, b) => a.costPerPercent - b.costPerPercent),
            distinctCurrencies: Array.from(currencies),
        };
    }, [applications, sharedExamCosts]);

    const expenseBreakdown = [
        { name: 'Application Fees', value: totalAppFees },
        { name: 'Shared Exam Fees', value: sharedExamTotal },
        { name: 'Score Report Fees', value: scoreReportFees },
    ].filter(item => item.value > 0);

    const avgCostPerApp = applications.length > 0 ? Math.round(totalCost / applications.length) : 0;
    const netVsBestOffer = (bestOffer ? bestOffer.annualStipend : 0) - totalCost;

    return (
        <div className="space-y-6 animate-fade-in">
            {distinctCurrencies.length > 1 && (
                <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
                    <span className="material-symbols-outlined text-base" aria-hidden="true">currency_exchange</span>
                    <span>
                        Multiple currencies detected ({distinctCurrencies.join(', ')}). Individual cards display each application&apos;s own currency; workspace totals are summed without live FX conversion.
                    </span>
                </div>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Total Expenses</h3>
                    <p className="text-3xl font-bold text-[#f4f4f5] mt-2">{formatCurrency(totalCost, ledgerCurrency)}</p>
                    <p className="text-xs text-[#a1a1aa]/60 mt-1">
                        Apps {formatCurrency(totalAppFees, ledgerCurrency)} · Exams {formatCurrency(sharedExamTotal, ledgerCurrency)} · Reports {formatCurrency(scoreReportFees, ledgerCurrency)}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Avg. Cost per App</h3>
                    <p className="text-3xl font-bold text-[#f4f4f5] mt-2">
                        {formatCurrency(avgCostPerApp, ledgerCurrency)}
                    </p>
                    <p className="text-xs text-[#a1a1aa]/60 mt-1">
                        Across {applications.length} application{applications.length === 1 ? '' : 's'}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Best Offer</h3>
                        {bestOffer && onEdit && (
                            <button
                                type="button"
                                onClick={() => onEdit(bestOffer.app)}
                                aria-label={`Edit ${bestOffer.universityName}`}
                                className="text-xs text-[#a1a1aa] hover:text-[#f4f4f5] p-1 rounded-md hover:bg-[#27272a] transition-colors"
                            >
                                <span className="material-symbols-outlined text-base" aria-hidden="true">edit</span>
                            </button>
                        )}
                    </div>
                    <p className="text-3xl font-bold text-[#10b981] mt-2">
                        {bestOffer ? formatCurrency(bestOffer.annualStipend, bestOffer.currency) : '—'}
                    </p>
                    <p className="text-xs text-[#a1a1aa]/60 mt-1 truncate" title={bestOffer?.universityName}>
                        {bestOffer ? `${bestOffer.universityName} (Annualized)` : 'No offers received yet'}
                    </p>
                </div>
                <div className="liquid-glass-card p-6 rounded-2xl">
                    <h3 className="text-sm font-medium text-[#a1a1aa]/70 uppercase tracking-wider">Net vs. Best Offer</h3>
                    <p className={`text-3xl font-bold mt-2 ${netVsBestOffer >= 0 ? 'text-[#10b981]' : 'text-[#dc2626]'}`}>
                        {formatCurrency(netVsBestOffer, bestOffer?.currency || ledgerCurrency)}
                    </p>
                    <p className="text-xs text-[#a1a1aa]/60 mt-1">Best offer minus total expenses</p>
                </div>
            </div>

            {/* Workspace Shared Exam Ledger */}
            <div className="liquid-glass-card p-6 rounded-3xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                    <div>
                        <h3 className="text-lg font-semibold text-[#f4f4f5]">Workspace Shared Exam Ledger</h3>
                        <p className="text-xs text-[#a1a1aa]/70 mt-0.5">
                            One-time exam registration costs shared across all applications (tracked separately from per-school score report fees).
                        </p>
                    </div>
                    <span className="text-sm font-semibold text-[#f4f4f5]">
                        Subtotal: {formatCurrency(sharedExamTotal, ledgerCurrency)}
                    </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <label className="block space-y-1">
                        <span className="text-xs font-medium text-[#a1a1aa] uppercase tracking-wider">GRE Exam Fee ({ledgerSymbol})</span>
                        <input
                            type="number"
                            min="0"
                            aria-label="GRE Exam Fee"
                            value={sharedExamCosts.greExamFee}
                            onChange={(e) => updateSharedExamCosts({ greExamFee: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full px-3 py-2 text-sm bg-[#09090b] border border-[#27272a] rounded-xl text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        />
                    </label>
                    <label className="block space-y-1">
                        <span className="text-xs font-medium text-[#a1a1aa] uppercase tracking-wider">English Test Fee ({ledgerSymbol})</span>
                        <input
                            type="number"
                            min="0"
                            aria-label="English Test Exam Fee"
                            value={sharedExamCosts.englishExamFee}
                            onChange={(e) => updateSharedExamCosts({ englishExamFee: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full px-3 py-2 text-sm bg-[#09090b] border border-[#27272a] rounded-xl text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        />
                    </label>
                    <label className="block space-y-1">
                        <span className="text-xs font-medium text-[#a1a1aa] uppercase tracking-wider">Other Exam Fees ({ledgerSymbol})</span>
                        <input
                            type="number"
                            min="0"
                            aria-label="Other Exam Fees"
                            value={sharedExamCosts.otherExamFees}
                            onChange={(e) => updateSharedExamCosts({ otherExamFees: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full px-3 py-2 text-sm bg-[#09090b] border border-[#27272a] rounded-xl text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        />
                    </label>
                    <label className="block space-y-1">
                        <span className="text-xs font-medium text-[#a1a1aa] uppercase tracking-wider">Ledger Currency</span>
                        <select
                            aria-label="Ledger Currency"
                            value={ledgerCurrency}
                            onChange={(e) => updateSharedExamCosts({ currency: e.target.value })}
                            className="w-full px-3 py-2 text-sm bg-[#09090b] border border-[#27272a] rounded-xl text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                        >
                            {SUPPORTED_CURRENCIES.map(c => (
                                <option key={c.code} value={c.code}>{c.code} — {c.label}</option>
                            ))}
                        </select>
                    </label>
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
                                        {expenseBreakdown.map((_entry, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} stroke="none" />
                                        ))}
                                    </Pie>
                                    <Tooltip
                                        formatter={(value) => formatCurrency(Number(value ?? 0), ledgerCurrency)}
                                        contentStyle={DARK_TOOLTIP_STYLE}
                                        itemStyle={{ color: '#f4f4f5' }}
                                        labelStyle={{ color: '#a1a1aa' }}
                                    />
                                    <Legend verticalAlign="bottom" height={36} wrapperStyle={{ color: '#a1a1aa' }} />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="h-full flex items-center justify-center text-[#a1a1aa]/60 text-sm">
                                No expenses tracked yet
                            </div>
                        )}
                    </div>
                </div>

                {/* Offer Comparison charts */}
                <ComparisonView applications={applications} onEdit={onEdit} />
            </div>

            {/* Scholarships List */}
            <div className="liquid-glass-card p-6 rounded-3xl">
                <h3 className="text-lg font-semibold text-[#f4f4f5] mb-6">Scholarships & Grants</h3>
                {scholarships.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {scholarships.map((sch, index) => (
                            <div key={index} className="p-4 rounded-xl liquid-glass">
                                <div className="flex justify-between items-start gap-2 mb-2">
                                    <h4 className="font-medium text-[#f4f4f5] truncate pr-2" title={sch.name}>{sch.name}</h4>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className={`text-xs px-2 py-0.5 rounded-full ${sch.status === 'Awarded' ? 'bg-[rgba(16,185,129,0.2)] text-[#10b981]' : 'bg-[#dc2626]/10 text-[#dc2626]'}`}>
                                            {sch.status}
                                        </span>
                                        {onEdit && (
                                            <button
                                                type="button"
                                                onClick={() => onEdit(sch.app)}
                                                aria-label={`Edit ${sch.university}`}
                                                className="p-1 text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] rounded-md transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-base" aria-hidden="true">edit</span>
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <p className="text-sm text-[#a1a1aa]/70 mb-1">{sch.university}</p>
                                <p className="text-lg font-bold text-[#f4f4f5]">{formatCurrency(sch.amount, sch.currency)}</p>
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
                                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                                <XAxis
                                    type="number"
                                    stroke="#a1a1aa"
                                    tick={{ fill: '#a1a1aa', fontSize: 11 }}
                                    tickFormatter={(value) => `${ledgerSymbol}${Number(value).toFixed(2)}`}
                                    label={{ value: 'Cost per 1% Chance', position: 'bottom', offset: 0, fill: '#a1a1aa' }}
                                />
                                <YAxis type="category" dataKey="name" width={100} stroke="#a1a1aa" tick={{ fontSize: 11, fill: '#a1a1aa' }} />
                                <Tooltip
                                    formatter={(value, _name, item) => {
                                        const itemCurrency = item?.payload?.currency || ledgerCurrency;
                                        return [
                                            `${formatCurrency(Number(value ?? 0), itemCurrency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per 1%`,
                                            `Fee: ${formatCurrency(item?.payload?.fee ?? 0, itemCurrency)} | Chance: ${item?.payload?.chance}%`
                                        ];
                                    }}
                                    contentStyle={DARK_TOOLTIP_STYLE}
                                    itemStyle={{ color: '#f4f4f5' }}
                                    labelStyle={{ color: '#a1a1aa' }}
                                />
                                <Bar dataKey="costPerPercent" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                        {costPerChance.slice(0, 3).map((item, index) => (
                            <div key={item.app.id || index} className={`p-3 rounded-lg ${index === 0 ? 'bg-[rgba(16,185,129,0.2)] border border-[#10b981]/30' : 'liquid-glass'}`}>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                    <div>
                                        {index === 0 && <span className="text-[#10b981] text-xs font-medium">Best ROI</span>}
                                    </div>
                                    {onEdit && (
                                        <button
                                            type="button"
                                            onClick={() => onEdit(item.app)}
                                            aria-label={`Edit ${item.fullName}`}
                                            className="p-1 text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] rounded-md transition-colors"
                                        >
                                            <span className="material-symbols-outlined text-base" aria-hidden="true">edit</span>
                                        </button>
                                    )}
                                </div>
                                <p className="font-medium text-[#f4f4f5] truncate" title={item.fullName}>{item.name}</p>
                                <div className="flex justify-between text-sm mt-1">
                                    <span className="text-[#a1a1aa]/70">Fee: {formatCurrency(item.fee, item.currency)}</span>
                                    <span className="text-[#a1a1aa]/70">Chance: {item.chance}%</span>
                                </div>
                                <p className="text-lg font-bold text-[#dc2626]">
                                    {formatCurrency(item.costPerPercent, item.currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/1%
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
