import React, { useState, useMemo } from 'react';
import { Application, GlobalRecommender, Recommender, RecommenderStatus } from '../types';
import { RECOMMENDER_STATUS_OPTIONS, RECOMMENDER_STATUS_COLORS } from '../constants';
import { formatLocalDate } from '../utils/dateUtils';
import {
    applyRecommenderStatusChange,
    buildRecommenderReminderMailto,
    getRecommenderDedupKey,
    getTodayIsoDate,
} from '../utils/recommenderUtils';
import { MaterialIcon, formInputClass, formActionBtnClass } from './ApplicationFormUI';
import { useConfirmation } from '../hooks/useConfirmation';
import ConfirmationModal from './ConfirmationModal';

interface RecommendersViewProps {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
    globalRecommenders?: GlobalRecommender[];
    addGlobalRecommender?: (
        recommender: Omit<GlobalRecommender, 'id' | 'applicationIds'>
    ) => GlobalRecommender;
    updateGlobalRecommender?: (recommender: GlobalRecommender) => void;
    deleteGlobalRecommender?: (id: string, mode?: 'unlink' | 'remove') => void;
    assignGlobalRecommenderToApplications?: (
        globalRecommenderId: string,
        applicationIds: string[]
    ) => number;
}

interface RecommenderWithContext extends Recommender {
    applicationId: string;
    universityName: string;
    programName: string;
    deadline: string | null;
}

interface AdvisorGroup {
    key: string;
    globalRecommender?: GlobalRecommender;
    name: string;
    title: string;
    institution: string;
    email: string;
    phone?: string;
    relationship: string;
    notes: string;
    requests: RecommenderWithContext[];
}

interface ProfileFormState {
    name: string;
    title: string;
    institution: string;
    email: string;
    phone: string;
    relationship: string;
    notes: string;
}

const EMPTY_PROFILE_FORM: ProfileFormState = {
    name: '',
    title: '',
    institution: '',
    email: '',
    phone: '',
    relationship: '',
    notes: '',
};

const RecommendersView: React.FC<RecommendersViewProps> = ({
    applications,
    updateApplication,
    openModal,
    globalRecommenders = [],
    addGlobalRecommender,
    updateGlobalRecommender,
    deleteGlobalRecommender,
    assignGlobalRecommenderToApplications,
}) => {
    const { confirmation, showConfirmation, closeConfirmation } = useConfirmation();
    const [viewMode, setViewMode] = useState<'flat' | 'grouped'>('flat');
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<RecommenderStatus | 'all'>('all');
    const [sortBy, setSortBy] = useState<'name' | 'university' | 'status' | 'deadline'>('deadline');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

    // Add / Edit Global Recommender modal state
    const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
    const [editingGlobal, setEditingGlobal] = useState<GlobalRecommender | null>(null);
    const [profileForm, setProfileForm] = useState<ProfileFormState>(EMPTY_PROFILE_FORM);

    // Bulk assign modal state
    const [assigningGlobal, setAssigningGlobal] = useState<GlobalRecommender | null>(null);
    const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);

    // Delete global recommender confirmation modal state
    const [deletingGlobal, setDeletingGlobal] = useState<GlobalRecommender | null>(null);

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

    // Filter and sort recommenders (flat view)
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

    // Build advisor groups for grouped view
    const advisorGroups = useMemo((): AdvisorGroup[] => {
        const groupMap = new Map<string, AdvisorGroup>();
        const globalById = new Map(globalRecommenders.map(g => [g.id, g]));

        // Seed with all global directory recommenders (including standalone profiles with 0 schools)
        for (const g of globalRecommenders) {
            groupMap.set(`global:${g.id}`, {
                key: `global:${g.id}`,
                globalRecommender: g,
                name: g.name,
                title: g.title,
                institution: g.institution,
                email: g.email,
                phone: g.phone,
                relationship: g.relationship,
                notes: g.notes,
                requests: [],
            });
        }

        // Attach requests to their advisor group
        for (const req of allRecommenders) {
            let groupKey: string | null = null;
            if (req.globalRecommenderId && globalById.has(req.globalRecommenderId)) {
                groupKey = `global:${req.globalRecommenderId}`;
            } else {
                const dedupKey = getRecommenderDedupKey(req);
                groupKey = dedupKey ? `inline:${dedupKey}` : `inline-id:${req.applicationId}-${req.id}`;
            }

            let group = groupMap.get(groupKey);
            if (!group) {
                group = {
                    key: groupKey,
                    name: req.name || 'Unnamed Recommender',
                    title: req.title,
                    institution: '',
                    email: req.email,
                    relationship: req.relationship,
                    notes: req.notes,
                    requests: [],
                };
                groupMap.set(groupKey, group);
            }
            group.requests.push(req);
        }

        const query = searchQuery.trim().toLowerCase();
        const groups: AdvisorGroup[] = [];

        for (const group of groupMap.values()) {
            let requests = [...group.requests];
            if (statusFilter !== 'all') {
                requests = requests.filter(r => r.status === statusFilter);
                if (requests.length === 0) continue;
            }

            if (query) {
                const groupMatches =
                    group.name.toLowerCase().includes(query) ||
                    group.email.toLowerCase().includes(query) ||
                    group.title.toLowerCase().includes(query) ||
                    group.institution.toLowerCase().includes(query);
                const matchingRequests = requests.filter(
                    r =>
                        r.universityName.toLowerCase().includes(query) ||
                        r.programName.toLowerCase().includes(query)
                );
                if (!groupMatches && matchingRequests.length === 0) {
                    continue;
                }
                if (!groupMatches) {
                    requests = matchingRequests;
                }
            }

            // Sort each advisor's linked schools by deadline ascending
            requests.sort((a, b) => {
                const dateA = a.deadline ? new Date(a.deadline).getTime() : Number.MAX_VALUE;
                const dateB = b.deadline ? new Date(b.deadline).getTime() : Number.MAX_VALUE;
                return dateA - dateB;
            });

            groups.push({
                ...group,
                requests,
            });
        }

        groups.sort((a, b) => a.name.localeCompare(b.name));
        return groups;
    }, [allRecommenders, globalRecommenders, searchQuery, statusFilter]);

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

    // Handle status change with automatic date population
    const handleStatusChange = (recommender: RecommenderWithContext, newStatus: RecommenderStatus) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (!app) return;

        const updatedRecommenders = (app.recommenders || []).map(r =>
            r.id === recommender.id ? applyRecommenderStatusChange(r, newStatus) : r
        );

        updateApplication({
            ...app,
            recommenders: updatedRecommenders,
        });
    };

    // Record lastRemindedDate when user triggers a reminder email
    const handleRecordReminder = (recommender: RecommenderWithContext) => {
        const app = applications.find(a => a.id === recommender.applicationId);
        if (!app) return;

        const today = getTodayIsoDate();
        const updatedRecommenders = (app.recommenders || []).map(r =>
            r.id === recommender.id ? { ...r, lastRemindedDate: today } : r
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

    const toggleSort = (field: typeof sortBy) => {
        if (sortBy === field) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortBy(field);
            setSortOrder('asc');
        }
    };

    const getSortIcon = (field: typeof sortBy) => {
        if (sortBy !== field) return 'unfold_more';
        return sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward';
    };

    const toggleGroupExpanded = (groupKey: string) => {
        setCollapsedGroups(prev => ({
            ...prev,
            [groupKey]: !prev[groupKey],
        }));
    };

    const openAddProfileModal = () => {
        setEditingGlobal(null);
        setProfileForm(EMPTY_PROFILE_FORM);
        setIsProfileModalOpen(true);
    };

    const openEditProfileModal = (globalRec: GlobalRecommender) => {
        setEditingGlobal(globalRec);
        setProfileForm({
            name: globalRec.name,
            title: globalRec.title,
            institution: globalRec.institution,
            email: globalRec.email,
            phone: globalRec.phone || '',
            relationship: globalRec.relationship,
            notes: globalRec.notes,
        });
        setIsProfileModalOpen(true);
    };

    const handleProfileSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!profileForm.name.trim()) return;

        if (editingGlobal && updateGlobalRecommender) {
            updateGlobalRecommender({
                ...editingGlobal,
                name: profileForm.name.trim(),
                title: profileForm.title.trim(),
                institution: profileForm.institution.trim(),
                email: profileForm.email.trim(),
                phone: profileForm.phone.trim() || undefined,
                relationship: profileForm.relationship.trim(),
                notes: profileForm.notes.trim(),
            });
        } else if (addGlobalRecommender) {
            addGlobalRecommender({
                name: profileForm.name.trim(),
                title: profileForm.title.trim(),
                institution: profileForm.institution.trim(),
                email: profileForm.email.trim(),
                phone: profileForm.phone.trim() || undefined,
                relationship: profileForm.relationship.trim(),
                notes: profileForm.notes.trim(),
            });
        }

        setIsProfileModalOpen(false);
        setEditingGlobal(null);
        setProfileForm(EMPTY_PROFILE_FORM);
    };

    const openBulkAssignModal = (globalRec: GlobalRecommender) => {
        setAssigningGlobal(globalRec);
        setSelectedAppIds([]);
    };

    const isAlreadyAssignedToApp = (globalRec: GlobalRecommender, app: Application): boolean => {
        const normalizedEmail = globalRec.email.trim().toLowerCase();
        return (app.recommenders || []).some(
            r =>
                r.globalRecommenderId === globalRec.id ||
                (normalizedEmail && r.email.trim().toLowerCase() === normalizedEmail)
        );
    };

    const toggleAssignAppId = (appId: string) => {
        setSelectedAppIds(prev =>
            prev.includes(appId) ? prev.filter(id => id !== appId) : [...prev, appId]
        );
    };

    const handleConfirmBulkAssign = () => {
        if (!assigningGlobal || !assignGlobalRecommenderToApplications || selectedAppIds.length === 0) {
            return;
        }
        assignGlobalRecommenderToApplications(assigningGlobal.id, selectedAppIds);
        setAssigningGlobal(null);
        setSelectedAppIds([]);
    };

    const deletingGlobalLinkedCount = useMemo(() => {
        if (!deletingGlobal) return 0;
        return applications.filter(app =>
            (app.recommenders || []).some(r => r.globalRecommenderId === deletingGlobal.id)
        ).length;
    }, [deletingGlobal, applications]);

    const hasAnyContent = allRecommenders.length > 0 || globalRecommenders.length > 0;

    return (
        <div className="space-y-6">
            {/* Status Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {RECOMMENDER_STATUS_OPTIONS.map(status => (
                    <button
                        key={status}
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

            {/* Search, View Toggle, and Add Recommender Bar */}
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
                <div className="relative flex-1">
                    <MaterialIcon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a1aa]" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search recommenders by name, university, email..."
                        className={`${formInputClass} pl-10 pr-10 py-2.5 rounded-xl focus:ring-offset-2 focus:ring-offset-[#09090b]`}
                    />
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a1a1aa] hover:text-[#f4f4f5]"
                            aria-label="Clear search"
                        >
                            <MaterialIcon name="close" className="text-lg" />
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {statusFilter !== 'all' && (
                        <button
                            onClick={() => setStatusFilter('all')}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${formActionBtnClass}`}
                        >
                            <MaterialIcon name="filter_alt_off" className="text-lg" />
                            Clear Filter
                        </button>
                    )}

                    {/* Flat vs Grouped Toggle */}
                    <div
                        className="inline-flex rounded-xl bg-[#18181b] border border-[#27272a] p-1"
                        role="group"
                        aria-label="Recommenders view mode"
                    >
                        <button
                            type="button"
                            onClick={() => setViewMode('flat')}
                            aria-pressed={viewMode === 'flat'}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                                viewMode === 'flat'
                                    ? 'bg-[#27272a] text-[#f4f4f5]'
                                    : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                            }`}
                        >
                            <MaterialIcon name="table_rows" className="text-base" />
                            Flat
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('grouped')}
                            aria-pressed={viewMode === 'grouped'}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                                viewMode === 'grouped'
                                    ? 'bg-[#27272a] text-[#f4f4f5]'
                                    : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                            }`}
                        >
                            <MaterialIcon name="groups" className="text-base" />
                            Grouped
                        </button>
                    </div>

                    {addGlobalRecommender && (
                        <button
                            type="button"
                            onClick={openAddProfileModal}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b]"
                        >
                            <MaterialIcon name="person_add" className="text-lg" />
                            Add Recommender
                        </button>
                    )}
                </div>
            </div>

            {/* Main Content: Flat Table vs Grouped Advisor Cards */}
            {viewMode === 'grouped' ? (
                advisorGroups.length === 0 ? (
                    <div className="text-center py-12 liquid-glass-card rounded-2xl">
                        <MaterialIcon name="group" className="text-6xl text-[#a1a1aa]/50" />
                        <p className="mt-4 text-[#a1a1aa]">
                            {!hasAnyContent
                                ? 'No recommenders in your directory yet. Add a recommender to get started.'
                                : 'No recommenders match your search criteria.'}
                        </p>
                        {!hasAnyContent && addGlobalRecommender && (
                            <button
                                type="button"
                                onClick={openAddProfileModal}
                                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors"
                            >
                                <MaterialIcon name="person_add" className="text-lg" />
                                Add Recommender
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="space-y-4">
                        {advisorGroups.map(group => {
                            const isExpanded = !collapsedGroups[group.key];
                            const submittedCount = group.requests.filter(
                                r => r.status === RecommenderStatus.Submitted
                            ).length;

                            return (
                                <div
                                    key={group.key}
                                    className="bg-[#18181b] rounded-2xl border border-[#27272a] overflow-hidden"
                                >
                                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#27272a]/30">
                                        <button
                                            type="button"
                                            onClick={() => toggleGroupExpanded(group.key)}
                                            aria-expanded={isExpanded}
                                            className="flex items-start gap-3 text-left flex-1 min-w-0"
                                        >
                                            <MaterialIcon
                                                name={isExpanded ? 'expand_less' : 'expand_more'}
                                                className="text-xl text-[#a1a1aa] mt-0.5 shrink-0"
                                            />
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h3 className="font-semibold text-[#f4f4f5] truncate">
                                                        {group.name}
                                                    </h3>
                                                    {group.globalRecommender && (
                                                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                                                            Directory
                                                        </span>
                                                    )}
                                                    <span className="text-xs px-2 py-0.5 rounded-full bg-[#27272a] text-[#a1a1aa]">
                                                        {submittedCount}/{group.requests.length} submitted
                                                    </span>
                                                </div>
                                                <div className="text-xs text-[#a1a1aa] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                    {group.title && <span>{group.title}</span>}
                                                    {group.institution && <span>• {group.institution}</span>}
                                                    {group.relationship && <span>• {group.relationship}</span>}
                                                    {group.email && <span className="text-blue-400">• {group.email}</span>}
                                                </div>
                                            </div>
                                        </button>

                                        {group.globalRecommender && (
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {assignGlobalRecommenderToApplications && applications.length > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openBulkAssignModal(group.globalRecommender!)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#27272a] bg-[#09090b] text-[#f4f4f5] hover:bg-[#27272a] transition-colors"
                                                        aria-label={`Assign ${group.name} to schools`}
                                                    >
                                                        <MaterialIcon name="playlist_add" className="text-base" />
                                                        Assign to Schools
                                                    </button>
                                                )}
                                                {updateGlobalRecommender && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditProfileModal(group.globalRecommender!)}
                                                        className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                        title="Edit recommender profile"
                                                        aria-label={`Edit ${group.name}`}
                                                    >
                                                        <MaterialIcon name="edit" className="text-lg" />
                                                    </button>
                                                )}
                                                {deleteGlobalRecommender && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeletingGlobal(group.globalRecommender!)}
                                                        className="p-1.5 text-[#a1a1aa] hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors"
                                                        title="Delete recommender from directory"
                                                        aria-label={`Delete directory recommender ${group.name}`}
                                                    >
                                                        <MaterialIcon name="delete" className="text-lg" />
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {isExpanded && (
                                        <div className="divide-y divide-[#27272a]">
                                            {group.requests.length === 0 ? (
                                                <div className="px-4 py-5 text-sm text-[#a1a1aa] flex items-center justify-between gap-3">
                                                    <span>Not assigned to any applications yet.</span>
                                                    {group.globalRecommender && assignGlobalRecommenderToApplications && applications.length > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openBulkAssignModal(group.globalRecommender!)}
                                                            className="text-xs font-medium text-blue-400 hover:underline"
                                                        >
                                                            Assign to applications
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (
                                                group.requests.map(req => {
                                                    const mailtoHref = req.email
                                                        ? buildRecommenderReminderMailto({
                                                            email: req.email,
                                                            recommenderName: req.name,
                                                            universityName: req.universityName,
                                                            programName: req.programName,
                                                            deadline: req.deadline,
                                                            portalLink: req.portalLink,
                                                        })
                                                        : null;

                                                    return (
                                                        <div
                                                            key={`${req.applicationId}-${req.id}`}
                                                            className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#27272a]/20 transition-colors"
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex items-center gap-2 flex-wrap">
                                                                    <span className="font-medium text-[#f4f4f5]">
                                                                        {req.universityName}
                                                                    </span>
                                                                    <span className="text-xs text-[#a1a1aa]">
                                                                        {req.programName}
                                                                    </span>
                                                                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                                                        req.ferpaWaiver === 'Waived'
                                                                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                                            : req.ferpaWaiver === 'Not Waived'
                                                                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                                                                : 'bg-[#27272a] text-[#a1a1aa] border-[#3f3f46]'
                                                                    }`}>
                                                                        FERPA: {req.ferpaWaiver || 'Unknown'}
                                                                    </span>
                                                                    {req.portalLink && (
                                                                        <a
                                                                            href={req.portalLink}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline"
                                                                        >
                                                                            <MaterialIcon name="open_in_new" className="text-xs" />
                                                                            Portal
                                                                        </a>
                                                                    )}
                                                                </div>
                                                                <div className="text-xs text-[#a1a1aa] mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                                                    <span>Deadline: {formatLocalDate(req.deadline)}</span>
                                                                    {req.dateRequested && <span>Requested: {formatLocalDate(req.dateRequested)}</span>}
                                                                    {req.lastRemindedDate && <span>Reminded: {formatLocalDate(req.lastRemindedDate)}</span>}
                                                                    {req.dateSubmitted && <span>Submitted: {formatLocalDate(req.dateSubmitted)}</span>}
                                                                </div>
                                                            </div>

                                                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                                                <select
                                                                    value={req.status}
                                                                    onChange={(e) => handleStatusChange(req, e.target.value as RecommenderStatus)}
                                                                    className={`text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer ${RECOMMENDER_STATUS_COLORS[req.status]}`}
                                                                    aria-label={`Status for ${req.name} at ${req.universityName}`}
                                                                >
                                                                    {RECOMMENDER_STATUS_OPTIONS.map(status => (
                                                                        <option key={status} value={status}>{status}</option>
                                                                    ))}
                                                                </select>

                                                                {mailtoHref && (
                                                                    <a
                                                                        href={mailtoHref}
                                                                        onClick={() => handleRecordReminder(req)}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 transition-colors"
                                                                        aria-label={`Remind ${req.name} about ${req.universityName}`}
                                                                    >
                                                                        <MaterialIcon name="mail" className="text-sm" />
                                                                        Remind
                                                                    </a>
                                                                )}

                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleViewApplication(req)}
                                                                    className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                                    title="View Application"
                                                                    aria-label={`View application for ${req.universityName}`}
                                                                >
                                                                    <MaterialIcon name="visibility" className="text-lg" />
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDelete(req)}
                                                                    className="p-1.5 text-[#a1a1aa] hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors"
                                                                    title="Remove from application"
                                                                    aria-label={`Remove ${req.name} from ${req.universityName}`}
                                                                >
                                                                    <MaterialIcon name="delete" className="text-lg" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )
            ) : filteredRecommenders.length === 0 ? (
                <div className="text-center py-12 liquid-glass-card rounded-2xl">
                    <MaterialIcon name="group" className="text-6xl text-[#a1a1aa]/50" />
                    <p className="mt-4 text-[#a1a1aa]">
                        {allRecommenders.length === 0
                            ? globalRecommenders.length > 0
                                ? `You have ${globalRecommenders.length} recommender${globalRecommenders.length === 1 ? '' : 's'} in your directory. Switch to Grouped view to assign them to applications.`
                                : 'No recommenders added yet. Add a recommender to your directory or to your applications to see them here.'
                            : 'No recommenders match your search criteria.'}
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                        {globalRecommenders.length > 0 && allRecommenders.length === 0 && (
                            <button
                                type="button"
                                onClick={() => setViewMode('grouped')}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#27272a] text-[#f4f4f5] hover:bg-[#3f3f46] transition-colors"
                            >
                                <MaterialIcon name="groups" className="text-lg" />
                                View Directory ({globalRecommenders.length})
                            </button>
                        )}
                        {addGlobalRecommender && allRecommenders.length === 0 && (
                            <button
                                type="button"
                                onClick={openAddProfileModal}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors"
                            >
                                <MaterialIcon name="person_add" className="text-lg" />
                                Add Recommender
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <div className="bg-[#18181b] rounded-2xl border border-[#27272a] overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-[#27272a]/50">
                                <tr>
                                    <th className="px-4 py-3 text-left">
                                        <button
                                            onClick={() => toggleSort('university')}
                                            className="flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]"
                                        >
                                            University / Program
                                            <MaterialIcon name={getSortIcon('university')} className="text-sm" />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left">
                                        <button
                                            onClick={() => toggleSort('name')}
                                            className="flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]"
                                        >
                                            Recommender
                                            <MaterialIcon name={getSortIcon('name')} className="text-sm" />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                        Email / Title
                                    </th>
                                    <th className="px-4 py-3 text-left">
                                        <button
                                            onClick={() => toggleSort('status')}
                                            className="flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]"
                                        >
                                            Status
                                            <MaterialIcon name={getSortIcon('status')} className="text-sm" />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left">
                                        <button
                                            onClick={() => toggleSort('deadline')}
                                            className="flex items-center gap-1 text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider hover:text-[#f4f4f5]"
                                        >
                                            Deadline
                                            <MaterialIcon name={getSortIcon('deadline')} className="text-sm" />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-right text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider">
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#27272a]">
                                {filteredRecommenders.map((recommender) => {
                                    const mailtoHref = recommender.email
                                        ? buildRecommenderReminderMailto({
                                            email: recommender.email,
                                            recommenderName: recommender.name,
                                            universityName: recommender.universityName,
                                            programName: recommender.programName,
                                            deadline: recommender.deadline,
                                            portalLink: recommender.portalLink,
                                        })
                                        : null;

                                    return (
                                        <tr key={`${recommender.applicationId}-${recommender.id}`} className="hover:bg-[#27272a]/30 transition-colors">
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-[#f4f4f5] truncate max-w-[200px]">
                                                    {recommender.universityName}
                                                </div>
                                                <div className="text-xs text-[#a1a1aa] truncate max-w-[200px]">
                                                    {recommender.programName}
                                                </div>
                                                <div className="flex items-center gap-2 mt-1">
                                                    {recommender.ferpaWaiver && recommender.ferpaWaiver !== 'Unknown' && (
                                                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                                                            recommender.ferpaWaiver === 'Waived'
                                                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                                        }`}>
                                                            FERPA: {recommender.ferpaWaiver}
                                                        </span>
                                                    )}
                                                    {recommender.portalLink && (
                                                        <a
                                                            href={recommender.portalLink}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-0.5 text-[11px] text-blue-400 hover:underline"
                                                        >
                                                            <MaterialIcon name="open_in_new" className="text-xs" />
                                                            Portal
                                                        </a>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-[#f4f4f5]">
                                                    {recommender.name}
                                                </div>
                                                <div className="text-xs text-[#a1a1aa]">
                                                    {recommender.relationship}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                {mailtoHref && (
                                                    <a
                                                        href={mailtoHref}
                                                        onClick={() => handleRecordReminder(recommender)}
                                                        className="text-xs text-blue-400 hover:underline block"
                                                    >
                                                        {recommender.email}
                                                    </a>
                                                )}
                                                <div className="text-xs text-[#a1a1aa] mt-0.5">
                                                    {recommender.title}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <label htmlFor={`status-${recommender.applicationId}-${recommender.id}`} className="sr-only">Recommender status for {recommender.name}</label>
                                                <select
                                                    id={`status-${recommender.applicationId}-${recommender.id}`}
                                                    value={recommender.status}
                                                    onChange={(e) => handleStatusChange(recommender, e.target.value as RecommenderStatus)}
                                                    className={`text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer ${RECOMMENDER_STATUS_COLORS[recommender.status]}`}
                                                    aria-label={`Status for ${recommender.name}`}
                                                >
                                                    {RECOMMENDER_STATUS_OPTIONS.map(status => (
                                                        <option key={status} value={status}>{status}</option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="px-4 py-3 text-sm text-[#a1a1aa]">
                                                <div>{formatLocalDate(recommender.deadline)}</div>
                                                {recommender.lastRemindedDate && (
                                                    <div className="text-[11px] text-[#71717a]">
                                                        Reminded {formatLocalDate(recommender.lastRemindedDate)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                {mailtoHref && (
                                                    <a
                                                        href={mailtoHref}
                                                        onClick={() => handleRecordReminder(recommender)}
                                                        className="inline-flex items-center p-1.5 text-[#a1a1aa] hover:text-blue-400 rounded-lg hover:bg-blue-500/10 transition-colors"
                                                        title="Send Reminder Email"
                                                        aria-label={`Remind ${recommender.name}`}
                                                    >
                                                        <MaterialIcon name="mail" className="text-lg" />
                                                    </a>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => handleViewApplication(recommender)}
                                                    className="p-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] rounded-lg hover:bg-[#27272a] transition-colors"
                                                    title="View Application"
                                                    aria-label={`View application for ${recommender.name}`}
                                                >
                                                    <MaterialIcon name="visibility" className="text-lg" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(recommender)}
                                                    className="p-1.5 text-[#a1a1aa] hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors"
                                                    title="Delete recommender"
                                                    aria-label={`Delete ${recommender.name}`}
                                                >
                                                    <MaterialIcon name="delete" className="text-lg" />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Add / Edit Global Recommender Modal */}
            {isProfileModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 liquid-glass-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="global-recommender-modal-title"
                >
                    <div className="liquid-glass-modal-content rounded-2xl w-full max-w-lg p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
                            <h3 id="global-recommender-modal-title" className="text-lg font-semibold text-[#f4f4f5]">
                                {editingGlobal ? 'Edit Recommender' : 'Add Recommender to Directory'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(false)}
                                className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                                aria-label="Close recommender dialog"
                            >
                                <MaterialIcon name="close" className="text-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleProfileSubmit} className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label htmlFor="global-rec-name" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Name *
                                    </label>
                                    <input
                                        id="global-rec-name"
                                        type="text"
                                        required
                                        value={profileForm.name}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, name: e.target.value }))}
                                        placeholder="e.g. Prof. Ada Lovelace"
                                        className={formInputClass}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="global-rec-title" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Title / Position
                                    </label>
                                    <input
                                        id="global-rec-title"
                                        type="text"
                                        value={profileForm.title}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, title: e.target.value }))}
                                        placeholder="e.g. Associate Professor"
                                        className={formInputClass}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="global-rec-institution" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Institution
                                    </label>
                                    <input
                                        id="global-rec-institution"
                                        type="text"
                                        value={profileForm.institution}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, institution: e.target.value }))}
                                        placeholder="e.g. MIT"
                                        className={formInputClass}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="global-rec-email" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Email
                                    </label>
                                    <input
                                        id="global-rec-email"
                                        type="email"
                                        value={profileForm.email}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, email: e.target.value }))}
                                        placeholder="ada@university.edu"
                                        className={formInputClass}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="global-rec-phone" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Phone
                                    </label>
                                    <input
                                        id="global-rec-phone"
                                        type="tel"
                                        value={profileForm.phone}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, phone: e.target.value }))}
                                        placeholder="Optional"
                                        className={formInputClass}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="global-rec-relationship" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                        Relationship
                                    </label>
                                    <input
                                        id="global-rec-relationship"
                                        type="text"
                                        value={profileForm.relationship}
                                        onChange={(e) => setProfileForm(prev => ({ ...prev, relationship: e.target.value }))}
                                        placeholder="e.g. Research Advisor"
                                        className={formInputClass}
                                    />
                                </div>
                            </div>
                            <div>
                                <label htmlFor="global-rec-notes" className="block text-xs font-medium text-[#a1a1aa] mb-1">
                                    Notes
                                </label>
                                <textarea
                                    id="global-rec-notes"
                                    rows={2}
                                    value={profileForm.notes}
                                    onChange={(e) => setProfileForm(prev => ({ ...prev, notes: e.target.value }))}
                                    placeholder="General notes, preferred lead time, packet materials..."
                                    className={formInputClass}
                                />
                            </div>
                            <div className="flex justify-end gap-2 pt-2 border-t border-[#27272a]">
                                <button
                                    type="button"
                                    onClick={() => setIsProfileModalOpen(false)}
                                    className="px-4 py-2 text-sm font-medium rounded-xl border border-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c]"
                                >
                                    {editingGlobal ? 'Save Changes' : 'Save Recommender'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Bulk Assign Global Recommender Modal */}
            {assigningGlobal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 liquid-glass-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="bulk-assign-modal-title"
                >
                    <div className="liquid-glass-modal-content rounded-2xl w-full max-w-lg p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
                            <div>
                                <h3 id="bulk-assign-modal-title" className="text-lg font-semibold text-[#f4f4f5]">
                                    Assign {assigningGlobal.name}
                                </h3>
                                <p className="text-xs text-[#a1a1aa]">
                                    Select the applications where this recommender should be added.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAssigningGlobal(null)}
                                className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                                aria-label="Close assign dialog"
                            >
                                <MaterialIcon name="close" className="text-lg" />
                            </button>
                        </div>

                        <div className="max-h-64 overflow-y-auto divide-y divide-[#27272a] border border-[#27272a] rounded-xl">
                            {applications.map(app => {
                                const alreadyAssigned = isAlreadyAssignedToApp(assigningGlobal, app);
                                const checked = selectedAppIds.includes(app.id);
                                return (
                                    <label
                                        key={app.id}
                                        className={`flex items-center justify-between gap-3 px-3 py-2.5 text-sm ${
                                            alreadyAssigned ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-[#27272a]/30'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <input
                                                type="checkbox"
                                                disabled={alreadyAssigned}
                                                checked={alreadyAssigned || checked}
                                                onChange={() => toggleAssignAppId(app.id)}
                                                className="rounded border-[#3f3f46]"
                                            />
                                            <div className="min-w-0">
                                                <div className="font-medium text-[#f4f4f5] truncate">
                                                    {app.universityName}
                                                </div>
                                                <div className="text-xs text-[#a1a1aa] truncate">
                                                    {app.programName}
                                                </div>
                                            </div>
                                        </div>
                                        {alreadyAssigned && (
                                            <span className="text-[11px] text-[#a1a1aa] shrink-0">Already assigned</span>
                                        )}
                                    </label>
                                );
                            })}
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[#27272a]">
                            <button
                                type="button"
                                onClick={() => {
                                    const available = applications
                                        .filter(app => !isAlreadyAssignedToApp(assigningGlobal, app))
                                        .map(app => app.id);
                                    setSelectedAppIds(available);
                                }}
                                className="text-xs text-blue-400 hover:underline"
                            >
                                Select all available
                            </button>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => setAssigningGlobal(null)}
                                    className="px-4 py-2 text-sm font-medium rounded-xl border border-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={selectedAppIds.length === 0}
                                    onClick={handleConfirmBulkAssign}
                                    className="px-4 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c] disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    Assign ({selectedAppIds.length})
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Global Recommender Confirmation Modal */}
            {deletingGlobal && deleteGlobalRecommender && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 liquid-glass-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-global-rec-title"
                >
                    <div className="liquid-glass-modal-content rounded-2xl w-full max-w-md p-6 space-y-4">
                        <h3 id="delete-global-rec-title" className="text-lg font-semibold text-[#f4f4f5]">
                            Delete {deletingGlobal.name}
                        </h3>
                        <p className="text-sm text-[#a1a1aa]">
                            {deletingGlobalLinkedCount > 0
                                ? `${deletingGlobal.name} is linked to ${deletingGlobalLinkedCount} application${deletingGlobalLinkedCount === 1 ? '' : 's'}. Would you like to unlink them (keeping per-school letter records) or remove them from all applications?`
                                : `Remove ${deletingGlobal.name} from your recommender directory? You can undo with Ctrl+Z.`}
                        </p>
                        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#27272a]">
                            <button
                                type="button"
                                onClick={() => setDeletingGlobal(null)}
                                className="px-4 py-2 text-sm font-medium rounded-xl border border-[#27272a] text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
                            >
                                Cancel
                            </button>
                            {deletingGlobalLinkedCount > 0 ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            deleteGlobalRecommender(deletingGlobal.id, 'unlink');
                                            setDeletingGlobal(null);
                                        }}
                                        className="px-4 py-2 text-sm font-medium rounded-xl bg-[#27272a] text-[#f4f4f5] hover:bg-[#3f3f46]"
                                    >
                                        Unlink Only
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            deleteGlobalRecommender(deletingGlobal.id, 'remove');
                                            setDeletingGlobal(null);
                                        }}
                                        className="px-4 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c]"
                                    >
                                        Remove from All
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        deleteGlobalRecommender(deletingGlobal.id, 'unlink');
                                        setDeletingGlobal(null);
                                    }}
                                    className="px-4 py-2 text-sm font-medium rounded-xl bg-[#dc2626] text-white hover:bg-[#b91c1c]"
                                >
                                    Delete
                                </button>
                            )}
                        </div>
                    </div>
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
};

export default RecommendersView;
