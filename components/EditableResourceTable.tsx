import React, { useState } from 'react';
import { MaterialIcon, formInputClass, formActionBtnClass } from './ApplicationFormUI';

export interface ResourceColumn<T, D> {
    id: string;
    label: string;
    sortable?: boolean;
    renderCell: (item: T) => React.ReactNode;
    renderEditCell?: (
        draft: D,
        setDraft: React.Dispatch<React.SetStateAction<D>>,
        item: T
    ) => React.ReactNode;
}

interface EditableResourceTableProps<T, D> {
    items: T[];
    totalCount: number;
    resourceLabel: string;
    getRowKey: (item: T) => string;
    getItemName: (item: T) => string;
    columns: ResourceColumn<T, D>[];
    sortBy: string;
    sortOrder: 'asc' | 'desc';
    onToggleSort: (columnId: string) => void;
    searchQuery: string;
    onSearchChange: (query: string) => void;
    searchPlaceholder: string;
    hasActiveFilter?: boolean;
    onClearFilter?: () => void;
    addButtonLabel: string;
    onAdd?: () => void;
    addDisabled?: boolean;
    headerExtra?: React.ReactNode;
    emptyIcon: string;
    emptyMessage: string;
    filteredEmptyMessage: string;
    createDraft: (item: T) => D;
    onSaveEdit: (item: T, draft: D) => void;
    onViewApplication: (item: T) => void;
    onDelete: (item: T) => void;
    renderExtraActions?: (item: T) => React.ReactNode;
}

function EditableResourceTable<T, D>({
    items,
    totalCount,
    resourceLabel,
    getRowKey,
    getItemName,
    columns,
    sortBy,
    sortOrder,
    onToggleSort,
    searchQuery,
    onSearchChange,
    searchPlaceholder,
    hasActiveFilter = false,
    onClearFilter,
    addButtonLabel,
    onAdd,
    addDisabled = false,
    headerExtra,
    emptyIcon,
    emptyMessage,
    filteredEmptyMessage,
    createDraft,
    onSaveEdit,
    onViewApplication,
    onDelete,
    renderExtraActions,
}: EditableResourceTableProps<T, D>) {
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [draft, setDraft] = useState<D | null>(null);

    const startEditing = (item: T) => {
        setEditingKey(getRowKey(item));
        setDraft(createDraft(item));
    };

    const cancelEditing = () => {
        setEditingKey(null);
        setDraft(null);
    };

    const commitEditing = (item: T) => {
        if (draft !== null) {
            onSaveEdit(item, draft);
        }
        setEditingKey(null);
        setDraft(null);
    };

    const getSortIcon = (columnId: string) => {
        if (sortBy !== columnId) return 'unfold_more';
        return sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward';
    };

    return (
        <div className="space-y-4">
            {/* Search, Filter, and Add Toolbar */}
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <MaterialIcon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a1aa]" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder={searchPlaceholder}
                        className={`${formInputClass} pl-10 pr-10 py-2.5 rounded-xl focus:ring-offset-2 focus:ring-offset-[#09090b]`}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a1a1aa] hover:text-[#f4f4f5]"
                            aria-label="Clear search"
                            title="Clear search"
                        >
                            <MaterialIcon name="close" className="text-lg" />
                        </button>
                    )}
                </div>
                {hasActiveFilter && onClearFilter && (
                    <button
                        type="button"
                        onClick={onClearFilter}
                        className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${formActionBtnClass}`}
                    >
                        <MaterialIcon name="filter_alt_off" className="text-lg" />
                        Clear Filter
                    </button>
                )}
                {onAdd && (
                    <button
                        type="button"
                        onClick={onAdd}
                        disabled={addDisabled}
                        className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#dc2626] text-white hover:bg-[#b91c1c] disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b]"
                    >
                        <MaterialIcon name="add" className="text-lg" />
                        {addButtonLabel}
                    </button>
                )}
            </div>

            {headerExtra}

            {/* Table or Actionable Empty State */}
            {items.length === 0 ? (
                <div className="text-center py-12 px-6 liquid-glass-card rounded-2xl">
                    <MaterialIcon name={emptyIcon} className="text-6xl text-[#a1a1aa]/50" />
                    <p className="mt-4 text-[#a1a1aa]">
                        {totalCount === 0 ? emptyMessage : filteredEmptyMessage}
                    </p>
                    <div className="mt-5 flex items-center justify-center gap-3">
                        {totalCount === 0 && onAdd && (
                            <button
                                type="button"
                                onClick={onAdd}
                                disabled={addDisabled}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#dc2626] text-white hover:bg-[#b91c1c] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                                <MaterialIcon name="add" className="text-lg" />
                                {addButtonLabel}
                            </button>
                        )}
                        {totalCount > 0 && hasActiveFilter && onClearFilter && (
                            <button
                                type="button"
                                onClick={onClearFilter}
                                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${formActionBtnClass}`}
                            >
                                <MaterialIcon name="filter_alt_off" className="text-lg" />
                                Clear Filters
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <div className="liquid-glass-card rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-[#27272a]/50">
                                <tr>
                                    {columns.map(col => (
                                        <th key={col.id} className="px-4 py-3 text-left">
                                            {col.sortable ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onToggleSort(col.id)}
                                                    className="flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]"
                                                >
                                                    {col.label}
                                                    <MaterialIcon name={getSortIcon(col.id)} className="text-sm" />
                                                </button>
                                            ) : (
                                                <span className="text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                                    {col.label}
                                                </span>
                                            )}
                                        </th>
                                    ))}
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#27272a]">
                                {items.map((item) => {
                                    const rowKey = getRowKey(item);
                                    const itemName = getItemName(item);
                                    const isEditing = editingKey === rowKey && draft !== null;

                                    return (
                                        <tr
                                            key={rowKey}
                                            className={`transition-colors ${isEditing ? 'bg-[#27272a]/50' : 'hover:bg-[#27272a]/30'}`}
                                            onKeyDown={isEditing ? (e) => {
                                                if (e.key === 'Escape') {
                                                    e.preventDefault();
                                                    cancelEditing();
                                                } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                                                    e.preventDefault();
                                                    commitEditing(item);
                                                }
                                            } : undefined}
                                        >
                                            {columns.map(col => (
                                                <td key={col.id} className="px-4 py-3 align-top">
                                                    {isEditing && col.renderEditCell
                                                        ? col.renderEditCell(draft as D, setDraft as React.Dispatch<React.SetStateAction<D>>, item)
                                                        : col.renderCell(item)}
                                                </td>
                                            ))}
                                            <td className="px-4 py-3 text-right align-top">
                                                <div className="flex items-center justify-end gap-1">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => commitEditing(item)}
                                                                className="p-1.5 text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors"
                                                                title="Save changes"
                                                                aria-label={`Save ${itemName}`}
                                                            >
                                                                <MaterialIcon name="check" className="text-lg" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={cancelEditing}
                                                                className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] rounded-lg transition-colors"
                                                                title="Cancel editing"
                                                                aria-label={`Cancel editing ${itemName}`}
                                                            >
                                                                <MaterialIcon name="close" className="text-lg" />
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <>
                                                            {renderExtraActions?.(item)}
                                                            <button
                                                                type="button"
                                                                onClick={() => startEditing(item)}
                                                                className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                                title="Edit inline"
                                                                aria-label={`Edit ${itemName}`}
                                                            >
                                                                <MaterialIcon name="edit" className="text-lg" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => onViewApplication(item)}
                                                                className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                                title="View Application"
                                                                aria-label={`View application for ${itemName}`}
                                                            >
                                                                <MaterialIcon name="visibility" className="text-lg" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => onDelete(item)}
                                                                className="p-1.5 text-[#a1a1aa] hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors"
                                                                title={`Delete ${itemName}`}
                                                                aria-label={`Delete ${itemName}`}
                                                            >
                                                                <MaterialIcon name="delete" className="text-lg" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-4 py-3 border-t border-[#27272a] text-sm text-[#a1a1aa]">
                        Showing {items.length} of {totalCount} {resourceLabel}
                    </div>
                </div>
            )}
        </div>
    );
}

export default EditableResourceTable;
