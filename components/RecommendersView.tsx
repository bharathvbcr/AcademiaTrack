import React, { useState, useMemo } from 'react';
import { Application, Recommender, RecommenderStatus } from '../types';
import { RECOMMENDER_STATUS_OPTIONS, RECOMMENDER_STATUS_COLORS } from '../constants';
import { formatLocalDate } from '../utils/dateUtils';
import { formInputClass } from './ApplicationFormUI';
import { useConfirmation } from '../hooks/useConfirmation';
import ConfirmationModal from './ConfirmationModal';
import EditableResourceTable, { ResourceColumn } from './EditableResourceTable';

interface RecommendersViewProps {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
}

interface RecommenderWithContext extends Recommender {
    applicationId: string;
    universityName: string;
    programName: string;
    deadline: string | null;
}

interface RecommenderEditDraft {
    name: string;
    relationship: string;
    email: string;
    title: string;
}

const RecommendersView: React.FC<RecommendersViewProps> = ({ applications, updateApplication, openModal }) => {
    const { confirmation, showConfirmation, closeConfirmation } = useConfirmation();
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<RecommenderStatus | 'all'>('all');
    const [sortBy, setSortBy] = useState<'name' | 'university' | 'status' | 'deadline'>('deadline');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    // Inline Add Recommender form state
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [targetAppId, setTargetAppId] = useState('');
    const [newName, setNewName] = useState('');
    const [newEmail, setNewEmail] = useState('');
    const [newTitle, setNewTitle] = useState('');
    const [newRelationship, setNewRelationship] = useState('');

    // Extract all recommenders with their parent application context
    const allRecommenders = useMemo((): RecommenderWithContext[] => {
        const recommenders: RecommenderWithContext[] = [];
        applications.forEach(app => {
            (app.recommenders || []).forEach(rec => {
                recommenders.push({
                    ...rec,
                    applicationId: app.id,
                    universityName: app.universityName,
                    programName: app.programName,
                    deadline: app.deadline,
                });
            });
        });
        return recommenders;
    }, [applications]);

    // Filter and sort recommenders
    const filteredRecommenders = useMemo(() => {
        let result = [...allRecommenders];

        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            result = result.filter(r =>
                r.name.toLowerCase().includes(query) ||
                r.universityName.toLowerCase().includes(query) ||
                r.email.toLowerCase().includes(query) ||
                r.title.toLowerCase().includes(query)
            );
        }

        if (statusFilter !== 'all') {
            result = result.filter(r => r.status === statusFilter);
        }

        result.sort((a, b) => {
            let comparison = 0;
            switch (sortBy) {
                case 'name':
                    comparison = a.name.localeCompare(b.name);
                    break;
                case 'university':
                    comparison = a.universityName.localeCompare(b.universityName);
                    break;
                case 'status':
                    comparison = a.status.localeCompare(b.status);
                    break;
                case 'deadline': {
                    const dateA = a.deadline ? new Date(a.deadline).getTime() : Number.MAX_VALUE;
                    const dateB = b.deadline ? new Date(b.deadline).getTime() : Number.MAX_VALUE;
                    comparison = dateA - dateB;
                    break;
                }
            }
            return sortOrder === 'asc' ? comparison : -comparison;
        });

        return result;
    }, [allRecommenders, searchQuery, statusFilter, sortBy, sortOrder]);

    // Status counts for summary cards
    const statusCounts = useMemo(() => {
        const counts: Record<RecommenderStatus, number> = {} as Record<RecommenderStatus, number>;
        RECOMMENDER_STATUS_OPTIONS.forEach(status => {
            counts[status] = 0;
        });
        allRecommenders.forEach(r => {
            counts[r.status]++;
        });
        return counts;
    }, [allRecommenders]);

    const handleStatusChange = (recommender: RecommenderWithContext, newStatus: RecommenderStatus) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (!app) return;

        const updatedRecommenders = (app.recommenders || []).map(r =>
            r.id === recommender.id ? { ...r, status: newStatus } : r
        );

        updateApplication({
            ...app,
            recommenders: updatedRecommenders,
        });
    };

    const handleSaveEdit = (recommender: RecommenderWithContext, draft: RecommenderEditDraft) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (!app) return;

        const updatedRecommenders = (app.recommenders || []).map(r =>
            r.id === recommender.id
                ? {
                    ...r,
                    name: draft.name.trim() || r.name,
                    relationship: draft.relationship.trim(),
                    email: draft.email.trim(),
                    title: draft.title.trim(),
                }
                : r
        );

        updateApplication({
            ...app,
            recommenders: updatedRecommenders,
        });
    };

    const handleDelete = (recommender: RecommenderWithContext) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (!app) return;
        showConfirmation(
            'Delete recommender',
            `Remove ${recommender.name} from ${recommender.universityName}?`,
            () => {
                updateApplication({
                    ...app,
                    recommenders: (app.recommenders || []).filter(item => item.id !== recommender.id),
                });
            },
            true,
        );
    };

    const handleViewApplication = (recommender: RecommenderWithContext) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (app) {
            openModal(app);
        }
    };

    const handleOpenAdd = () => {
        setTargetAppId(applications[0]?.id || '');
        setIsAddOpen(prev => !prev);
    };

    const handleAddSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const appId = targetAppId || applications[0]?.id;
        const app = applications.find(a => a.id === appId);
        if (!app || !newName.trim()) return;

        const newRecommender: Recommender = {
            id: crypto.randomUUID(),
            name: newName.trim(),
            title: newTitle.trim(),
            email: newEmail.trim(),
            relationship: newRelationship.trim(),
            status: RecommenderStatus.NotStarted,
            dateRequested: null,
            dateSubmitted: null,
            notes: '',
        };

        updateApplication({
            ...app,
            recommenders: [...(app.recommenders || []), newRecommender],
        });

        setNewName('');
        setNewEmail('');
        setNewTitle('');
        setNewRelationship('');
        setIsAddOpen(false);
    };

    const toggleSort = (field: string) => {
        const typedField = field as typeof sortBy;
        if (sortBy === typedField) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortBy(typedField);
            setSortOrder('asc');
        }
    };

    const columns: ResourceColumn<RecommenderWithContext, RecommenderEditDraft>[] = [
        {
            id: 'university',
            label: 'University / Program',
            sortable: true,
            renderCell: (rec) => (
                <>
                    <div className="font-medium text-[#f4f4f5] truncate max-w-[200px]">
                        {rec.universityName}
                    </div>
                    <div className="text-xs text-[#a1a1aa] truncate max-w-[200px]">
                        {rec.programName}
                    </div>
                </>
            ),
        },
        {
            id: 'name',
            label: 'Recommender',
            sortable: true,
            renderCell: (rec) => (
                <>
                    <div className="font-medium text-[#f4f4f5]">{rec.name}</div>
                    <div className="text-xs text-[#a1a1aa]">{rec.relationship}</div>
                </>
            ),
            renderEditCell: (draft, setDraft) => (
                <div className="space-y-1.5 min-w-[160px]">
                    <input
                        type="text"
                        aria-label="Recommender name"
                        value={draft.name}
                        onChange={(e) => setDraft(prev => ({ ...prev, name: e.target.value }))}
                        className={`${formInputClass} py-1 text-sm`}
                        placeholder="Recommender Name"
                    />
                    <input
                        type="text"
                        aria-label="Relationship"
                        value={draft.relationship}
                        onChange={(e) => setDraft(prev => ({ ...prev, relationship: e.target.value }))}
                        className={`${formInputClass} py-1 text-xs`}
                        placeholder="Relationship"
                    />
                </div>
            ),
        },
        {
            id: 'contact',
            label: 'Email / Title',
            renderCell: (rec) => (
                <>
                    {rec.email && (
                        <a href={`mailto:${rec.email}`} className="text-xs text-blue-400 hover:underline block">
                            {rec.email}
                        </a>
                    )}
                    <div className="text-xs text-[#a1a1aa] mt-0.5">{rec.title}</div>
                </>
            ),
            renderEditCell: (draft, setDraft) => (
                <div className="space-y-1.5 min-w-[160px]">
                    <input
                        type="email"
                        aria-label="Recommender email"
                        value={draft.email}
                        onChange={(e) => setDraft(prev => ({ ...prev, email: e.target.value }))}
                        className={`${formInputClass} py-1 text-xs`}
                        placeholder="Email"
                    />
                    <input
                        type="text"
                        aria-label="Recommender title"
                        value={draft.title}
                        onChange={(e) => setDraft(prev => ({ ...prev, title: e.target.value }))}
                        className={`${formInputClass} py-1 text-xs`}
                        placeholder="Title"
                    />
                </div>
            ),
        },
        {
            id: 'status',
            label: 'Status',
            sortable: true,
            renderCell: (rec) => (
                <>
                    <label htmlFor={`status-${rec.applicationId}-${rec.id}`} className="sr-only">
                        Recommender status for {rec.name}
                    </label>
                    <select
                        id={`status-${rec.applicationId}-${rec.id}`}
                        value={rec.status}
                        onChange={(e) => handleStatusChange(rec, e.target.value as RecommenderStatus)}
                        className={`text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer ${RECOMMENDER_STATUS_COLORS[rec.status]}`}
                        aria-label={`Status for ${rec.name}`}
                    >
                        {RECOMMENDER_STATUS_OPTIONS.map(status => (
                            <option key={status} value={status}>{status}</option>
                        ))}
                    </select>
                </>
            ),
        },
        {
            id: 'deadline',
            label: 'Deadline',
            sortable: true,
            renderCell: (rec) => (
                <span className="text-sm text-[#a1a1aa]">{formatLocalDate(rec.deadline)}</span>
            ),
        },
    ];

    const addRecommenderForm = isAddOpen && (
        <form onSubmit={handleAddSubmit} className="liquid-glass-card p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Application</span>
                <select
                    aria-label="Target application"
                    value={targetAppId}
                    onChange={(e) => setTargetAppId(e.target.value)}
                    className={`${formInputClass} py-2 text-sm`}
                    required
                >
                    {applications.map(app => (
                        <option key={app.id} value={app.id}>{app.universityName} — {app.programName}</option>
                    ))}
                </select>
            </label>
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Name</span>
                <input
                    type="text"
                    aria-label="New recommender name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Prof. Alan Turing"
                    className={`${formInputClass} py-2 text-sm`}
                    required
                />
            </label>
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Email</span>
                <input
                    type="email"
                    aria-label="New recommender email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="turing@uni.edu"
                    className={`${formInputClass} py-2 text-sm`}
                />
            </label>
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Title / Relationship</span>
                <div className="flex gap-2">
                    <input
                        type="text"
                        aria-label="New recommender title"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="Professor"
                        className={`${formInputClass} py-2 text-sm`}
                    />
                    <input
                        type="text"
                        aria-label="New recommender relationship"
                        value={newRelationship}
                        onChange={(e) => setNewRelationship(e.target.value)}
                        placeholder="Advisor"
                        className={`${formInputClass} py-2 text-sm`}
                    />
                </div>
            </label>
            <div className="flex gap-2">
                <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-xl bg-[#dc2626] text-white text-sm font-semibold hover:bg-[#b91c1c]"
                >
                    Save Recommender
                </button>
                <button
                    type="button"
                    onClick={() => setIsAddOpen(false)}
                    className="px-3 py-2 rounded-xl border border-[#27272a] text-sm text-[#a1a1aa] hover:text-[#f4f4f5]"
                >
                    Cancel
                </button>
            </div>
        </form>
    );

    return (
        <div className="space-y-6">
            {/* Status Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {RECOMMENDER_STATUS_OPTIONS.map(status => (
                    <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(statusFilter === status ? 'all' : status)}
                        className={`p-3 rounded-xl border transition-all ${statusFilter === status
                            ? 'ring-2 ring-blue-500 ring-offset-2 ring-offset-[#09090b]'
                            : 'hover:shadow-md'
                            } ${RECOMMENDER_STATUS_COLORS[status]} border-current`}
                    >
                        <div className="text-2xl font-bold">{statusCounts[status]}</div>
                        <div className="text-xs truncate">{status}</div>
                    </button>
                ))}
            </div>

            <EditableResourceTable<RecommenderWithContext, RecommenderEditDraft>
                items={filteredRecommenders}
                totalCount={allRecommenders.length}
                resourceLabel="recommenders"
                getRowKey={(rec) => `${rec.applicationId}-${rec.id}`}
                getItemName={(rec) => rec.name}
                columns={columns}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onToggleSort={toggleSort}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Search recommenders by name, university, email..."
                hasActiveFilter={statusFilter !== 'all' || searchQuery.length > 0}
                onClearFilter={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                }}
                addButtonLabel="Add Recommender"
                onAdd={handleOpenAdd}
                addDisabled={applications.length === 0}
                headerExtra={addRecommenderForm}
                emptyIcon="group"
                emptyMessage="No recommenders added yet. Add a recommender to start tracking letters of recommendation."
                filteredEmptyMessage="No recommenders match your search criteria."
                createDraft={(rec) => ({
                    name: rec.name,
                    relationship: rec.relationship || '',
                    email: rec.email || '',
                    title: rec.title || '',
                })}
                onSaveEdit={handleSaveEdit}
                onViewApplication={handleViewApplication}
                onDelete={handleDelete}
            />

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
};

export default RecommendersView;
