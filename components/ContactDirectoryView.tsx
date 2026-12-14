import React, { useState, useMemo } from 'react';
import { Application } from '../types';
import { MaterialIcon, formInputClass, formActionBtnClass } from './ApplicationFormUI';
import { useConfirmation } from '../hooks/useConfirmation';
import ConfirmationModal from './ConfirmationModal';

export interface ContactDirectoryRecord {
    id: string | number;
    name: string;
}

export interface ContactDirectoryItem extends ContactDirectoryRecord {
    applicationId: string;
    universityName: string;
    programName: string;
}

export type DirectorySortKey<TFourthSortKey extends string> = 'name' | 'university' | 'status' | TFourthSortKey;

export interface ContactDirectoryViewProps<
    TRecord extends ContactDirectoryRecord,
    TItem extends ContactDirectoryItem,
    TStatus extends string,
    TFourthSortKey extends string,
> {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
    getRecords: (app: Application) => TRecord[] | undefined;
    withUpdatedRecords: (app: Application, records: TRecord[]) => Application;
    mapRecordToItem: (record: TRecord, app: Application) => TItem;
    getStatus: (item: TItem) => TStatus;
    setRecordStatus: (record: TRecord, status: TStatus) => TRecord;
    statusOptions: readonly TStatus[];
    statusColors: Record<TStatus, string>;
    summaryGridClass: string;
    activeRingClass: string;
    searchPlaceholder: string;
    matchesSearch: (item: TItem, normalizedQuery: string) => boolean;
    clearSearchTitle?: string;
    emptyStateIcon: string;
    emptyStateNoItemsMessage: string;
    emptyStateNoMatchesMessage: string;
    tableContainerClass: string;
    renderFooterText?: (filteredCount: number, totalCount: number) => React.ReactNode;
    defaultSortBy: DirectorySortKey<TFourthSortKey>;
    fourthSortKey: TFourthSortKey;
    compareFourthSort: (a: TItem, b: TItem) => number;
    columnHeaders: { university: string; name: string; detail: string; status: string; fourth: string };
    renderNameCell: (item: TItem) => React.ReactNode;
    renderDetailCell: (item: TItem) => React.ReactNode;
    renderFourthCell: (item: TItem) => React.ReactNode;
    renderExtraActions?: (item: TItem) => React.ReactNode;
    statusSelectAriaLabel: (item: TItem) => string;
    statusSelectTitle?: (item: TItem) => string;
    statusSelectSrOnlyLabel?: (item: TItem) => string;
    deleteConfirmTitle: string;
    deleteButtonTitle: string;
}

const sortHeaderBtnClass =
    'flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]';

function ContactDirectoryView<
    TRecord extends ContactDirectoryRecord,
    TItem extends ContactDirectoryItem,
    TStatus extends string,
    TFourthSortKey extends string,
>(props: ContactDirectoryViewProps<TRecord, TItem, TStatus, TFourthSortKey>) {
    const {
        applications, updateApplication, openModal,
        getRecords, withUpdatedRecords, mapRecordToItem, getStatus, setRecordStatus,
        statusOptions, statusColors, summaryGridClass, activeRingClass,
        searchPlaceholder, matchesSearch, clearSearchTitle,
        emptyStateIcon, emptyStateNoItemsMessage, emptyStateNoMatchesMessage,
        tableContainerClass, renderFooterText,
        defaultSortBy, fourthSortKey, compareFourthSort, columnHeaders,
        renderNameCell, renderDetailCell, renderFourthCell, renderExtraActions,
        statusSelectAriaLabel, statusSelectTitle, statusSelectSrOnlyLabel,
        deleteConfirmTitle, deleteButtonTitle,
    } = props;

    const { confirmation, showConfirmation, closeConfirmation } = useConfirmation();
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<TStatus | 'all'>('all');
    const [sortBy, setSortBy] = useState<DirectorySortKey<TFourthSortKey>>(defaultSortBy);
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    const allItems = useMemo((): TItem[] => {
        const items: TItem[] = [];
        applications.forEach(app => {
            (getRecords(app) || []).forEach(record => {
                items.push(mapRecordToItem(record, app));
            });
        });
        return items;
    }, [applications, getRecords, mapRecordToItem]);

    const filteredItems = useMemo(() => {
        let result = [...allItems];
        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            result = result.filter(item => matchesSearch(item, query));
        }
        if (statusFilter !== 'all') {
            result = result.filter(item => getStatus(item) === statusFilter);
        }
        result.sort((a, b) => {
            let comparison = 0;
            if (sortBy === 'name') comparison = a.name.localeCompare(b.name);
            else if (sortBy === 'university') comparison = a.universityName.localeCompare(b.universityName);
            else if (sortBy === 'status') comparison = getStatus(a).localeCompare(getStatus(b));
            else if (sortBy === fourthSortKey) comparison = compareFourthSort(a, b);
            return sortOrder === 'asc' ? comparison : -comparison;
        });
        return result;
    }, [allItems, searchQuery, statusFilter, sortBy, sortOrder, matchesSearch, getStatus, fourthSortKey, compareFourthSort]);

    const statusCounts = useMemo(() => {
        const counts = {} as Record<TStatus, number>;
        statusOptions.forEach(status => { counts[status] = 0; });
        allItems.forEach(item => {
            const status = getStatus(item);
            counts[status] = (counts[status] || 0) + 1;
        });
        return counts;
    }, [allItems, statusOptions, getStatus]);

    const handleStatusChange = (item: TItem, newStatus: TStatus) => {
        const app = applications.find(a => a.id === item.applicationId);
        if (!app) return;
        const updated = (getRecords(app) || []).map(r => (r.id === item.id ? setRecordStatus(r, newStatus) : r));
        updateApplication(withUpdatedRecords(app, updated));
    };

    const handleDelete = (item: TItem) => {
        const app = applications.find(a => a.id === item.applicationId);
        if (!app) return;
        showConfirmation(
            deleteConfirmTitle,
            `Remove ${item.name} from ${item.universityName}?`,
            () => {
                const remaining = (getRecords(app) || []).filter(r => r.id !== item.id);
                updateApplication(withUpdatedRecords(app, remaining));
            },
            true,
        );
    };

    const handleViewApplication = (item: TItem) => {
        const app = applications.find(a => a.id === item.applicationId);
        if (app) openModal(app);
    };

    const toggleSort = (field: DirectorySortKey<TFourthSortKey>) => {
        if (sortBy === field) {
            setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortBy(field);
            setSortOrder('asc');
        }
    };

    const getSortIcon = (field: DirectorySortKey<TFourthSortKey>) =>
        sortBy !== field ? 'unfold_more' : sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward';

    const renderSortableHeader = (field: DirectorySortKey<TFourthSortKey>, label: string) => (
        <th className="px-4 py-3 text-left">
            <button onClick={() => toggleSort(field)} className={sortHeaderBtnClass}>
                {label}
                <MaterialIcon name={getSortIcon(field)} className="text-sm" />
            </button>
        </th>
    );

    return (
        <div className="space-y-6">
            {/* Status Summary Cards */}
            <div className={summaryGridClass}>
                {statusOptions.map(status => (
                    <button
                        key={status}
                        onClick={() => setStatusFilter(statusFilter === status ? 'all' : status)}
                        className={`p-3 rounded-xl border transition-all ${statusFilter === status
                                ? `ring-2 ${activeRingClass} ring-offset-2 ring-offset-[#09090b]`
                                : 'hover:shadow-md'
                            } ${statusColors[status]} border-current`}
                    >
                        <div className="text-2xl font-bold">{statusCounts[status]}</div>
                        <div className="text-xs truncate">{status}</div>
                    </button>
                ))}
            </div>

            {/* Search and Filter Bar */}
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <MaterialIcon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a1aa]" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={searchPlaceholder}
                        className={`${formInputClass} pl-10 pr-10 py-2.5 rounded-xl focus:ring-offset-2 focus:ring-offset-[#09090b]`}
                    />
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a1a1aa] hover:text-[#f4f4f5]"
                            aria-label="Clear search"
                            title={clearSearchTitle}
                        >
                            <MaterialIcon name="close" className="text-lg" />
                        </button>
                    )}
                </div>
                {statusFilter !== 'all' && (
                    <button
                        onClick={() => setStatusFilter('all')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${formActionBtnClass}`}
                    >
                        <MaterialIcon name="filter_alt_off" className="text-lg" />
                        Clear Filter
                    </button>
                )}
            </div>

            {/* Directory Table */}
            {filteredItems.length === 0 ? (
                <div className="text-center py-12 liquid-glass-card rounded-2xl">
                    <MaterialIcon name={emptyStateIcon} className="text-6xl text-[#a1a1aa]/50" />
                    <p className="mt-4 text-[#a1a1aa]">
                        {allItems.length === 0 ? emptyStateNoItemsMessage : emptyStateNoMatchesMessage}
                    </p>
                </div>
            ) : (
                <div className={tableContainerClass}>
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-[#27272a]/50">
                                <tr>
                                    {renderSortableHeader('university', columnHeaders.university)}
                                    {renderSortableHeader('name', columnHeaders.name)}
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                        {columnHeaders.detail}
                                    </th>
                                    {renderSortableHeader('status', columnHeaders.status)}
                                    {renderSortableHeader(fourthSortKey, columnHeaders.fourth)}
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#27272a]">
                                {filteredItems.map((item) => {
                                    const rowKey = `${item.applicationId}-${item.id}`;
                                    const currentStatus = getStatus(item);
                                    const selectId = statusSelectSrOnlyLabel ? `status-${rowKey}` : undefined;
                                    return (
                                        <tr key={rowKey} className="hover:bg-[#27272a]/30 transition-colors">
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-[#f4f4f5] truncate max-w-[200px]">
                                                    {item.universityName}
                                                </div>
                                                <div className="text-xs text-[#a1a1aa] truncate max-w-[200px]">
                                                    {item.programName}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">{renderNameCell(item)}</td>
                                            <td className="px-4 py-3">{renderDetailCell(item)}</td>
                                            <td className="px-4 py-3">
                                                {statusSelectSrOnlyLabel && selectId && (
                                                    <label htmlFor={selectId} className="sr-only">
                                                        {statusSelectSrOnlyLabel(item)}
                                                    </label>
                                                )}
                                                <select
                                                    id={selectId}
                                                    value={currentStatus}
                                                    onChange={(e) => handleStatusChange(item, e.target.value as TStatus)}
                                                    className={`text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer ${statusColors[currentStatus]}`}
                                                    aria-label={statusSelectAriaLabel(item)}
                                                    title={statusSelectTitle?.(item)}
                                                >
                                                    {statusOptions.map(status => (
                                                        <option key={status} value={status}>{status}</option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="px-4 py-3 text-sm text-[#a1a1aa]">
                                                {renderFourthCell(item)}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    {renderExtraActions?.(item)}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleViewApplication(item)}
                                                        className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                        title="View Application"
                                                        aria-label={`View application for ${item.name}`}
                                                    >
                                                        <MaterialIcon name="visibility" className="text-lg" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(item)}
                                                        className="p-1.5 text-[#a1a1aa] hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors"
                                                        title={deleteButtonTitle}
                                                        aria-label={`Delete ${item.name}`}
                                                    >
                                                        <MaterialIcon name="delete" className="text-lg" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderFooterText && (
                        <div className="px-4 py-3 border-t border-[#27272a] text-sm text-[#a1a1aa]">
                            {renderFooterText(filteredItems.length, allItems.length)}
                        </div>
                    )}
                </div>
            )}
            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={closeConfirmation}
                onConfirm={confirmation.onConfirm}
                title={confirmation.title}
                message={confirmation.message}
                isDanger={confirmation.isDanger}
                confirmLabel="Delete"
            />
        </div>
    );
}

export default ContactDirectoryView;
