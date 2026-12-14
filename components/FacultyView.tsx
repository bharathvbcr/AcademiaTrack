import React, { useState, useMemo } from 'react';
import { Application, FacultyContact, FacultyContactStatus } from '../types';
import { FACULTY_CONTACT_STATUS_OPTIONS, FACULTY_CONTACT_STATUS_COLORS } from '../constants';
import { sanitizeURL } from '../utils';
import { MaterialIcon, formInputClass } from './ApplicationFormUI';
import { useConfirmation } from '../hooks/useConfirmation';
import ConfirmationModal from './ConfirmationModal';
import EditableResourceTable, { ResourceColumn } from './EditableResourceTable';

interface FacultyViewProps {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
    onAddFaculty?: () => void;
}

interface FacultyWithContext extends FacultyContact {
    applicationId: string;
    universityName: string;
    programName: string;
}

interface FacultyEditDraft {
    name: string;
    email: string;
    researchArea: string;
    contactDate: string;
}

const FacultyView: React.FC<FacultyViewProps> = ({ applications, updateApplication, openModal, onAddFaculty }) => {
    const { confirmation, showConfirmation, closeConfirmation } = useConfirmation();
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<FacultyContactStatus | 'all'>('all');
    const [sortBy, setSortBy] = useState<'name' | 'university' | 'status' | 'contactDate'>('university');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    // Inline quick-add fallback when onAddFaculty is not passed (e.g. standalone rendering)
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
    const [newFacultyAppId, setNewFacultyAppId] = useState('');
    const [newFacultyName, setNewFacultyName] = useState('');
    const [newFacultyEmail, setNewFacultyEmail] = useState('');
    const [newFacultyArea, setNewFacultyArea] = useState('');

    // Extract all faculty contacts with their parent application context
    const allFaculty = useMemo((): FacultyWithContext[] => {
        const faculty: FacultyWithContext[] = [];
        applications.forEach(app => {
            (app.facultyContacts || []).forEach(contact => {
                faculty.push({
                    ...contact,
                    applicationId: app.id,
                    universityName: app.universityName,
                    programName: app.programName,
                });
            });
        });
        return faculty;
    }, [applications]);

    // Filter and sort faculty
    const filteredFaculty = useMemo(() => {
        let result = [...allFaculty];

        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            result = result.filter(f =>
                f.name.toLowerCase().includes(query) ||
                f.universityName.toLowerCase().includes(query) ||
                f.researchArea.toLowerCase().includes(query) ||
                f.email.toLowerCase().includes(query)
            );
        }

        if (statusFilter !== 'all') {
            result = result.filter(f => f.contactStatus === statusFilter);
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
                    comparison = a.contactStatus.localeCompare(b.contactStatus);
                    break;
                case 'contactDate': {
                    const dateA = a.contactDate ? new Date(a.contactDate).getTime() : 0;
                    const dateB = b.contactDate ? new Date(b.contactDate).getTime() : 0;
                    comparison = dateA - dateB;
                    break;
                }
            }
            return sortOrder === 'asc' ? comparison : -comparison;
        });

        return result;
    }, [allFaculty, searchQuery, statusFilter, sortBy, sortOrder]);

    // Status counts for summary cards
    const statusCounts = useMemo(() => {
        const counts: Record<FacultyContactStatus, number> = {} as Record<FacultyContactStatus, number>;
        FACULTY_CONTACT_STATUS_OPTIONS.forEach(status => {
            counts[status] = 0;
        });
        allFaculty.forEach(f => {
            counts[f.contactStatus]++;
        });
        return counts;
    }, [allFaculty]);

    const handleStatusChange = (faculty: FacultyWithContext, newStatus: FacultyContactStatus) => {
        const app = applications.find(a => a.id === faculty.applicationId);
        if (!app) return;

        const updatedContacts = app.facultyContacts.map(c =>
            c.id === faculty.id ? { ...c, contactStatus: newStatus } : c
        );

        updateApplication({
            ...app,
            facultyContacts: updatedContacts,
        });
    };

    const handleSaveEdit = (faculty: FacultyWithContext, draft: FacultyEditDraft) => {
        const app = applications.find(a => a.id === faculty.applicationId);
        if (!app) return;

        const updatedContacts = app.facultyContacts.map(c =>
            c.id === faculty.id
                ? {
                    ...c,
                    name: draft.name.trim() || c.name,
                    email: draft.email.trim(),
                    researchArea: draft.researchArea.trim(),
                    contactDate: draft.contactDate || null,
                }
                : c
        );

        updateApplication({
            ...app,
            facultyContacts: updatedContacts,
        });
    };

    const handleDelete = (faculty: FacultyWithContext) => {
        const app = applications.find(a => a.id === faculty.applicationId);
        if (!app) return;
        showConfirmation(
            'Delete faculty contact',
            `Remove ${faculty.name} from ${faculty.universityName}?`,
            () => {
                updateApplication({
                    ...app,
                    facultyContacts: app.facultyContacts.filter(contact => contact.id !== faculty.id),
                });
            },
            true,
        );
    };

    const handleViewApplication = (faculty: FacultyWithContext) => {
        const app = applications.find(a => a.id === faculty.applicationId);
        if (app) {
            openModal(app);
        }
    };

    const handleAddTrigger = () => {
        if (onAddFaculty) {
            onAddFaculty();
            return;
        }
        setNewFacultyAppId(applications[0]?.id || '');
        setIsQuickAddOpen(prev => !prev);
    };

    const handleQuickAddSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const targetId = newFacultyAppId || applications[0]?.id;
        const app = applications.find(a => a.id === targetId);
        if (!app || !newFacultyName.trim()) return;

        const newContact: FacultyContact = {
            id: crypto.randomUUID(),
            name: newFacultyName.trim(),
            email: newFacultyEmail.trim(),
            website: '',
            researchArea: newFacultyArea.trim(),
            contactStatus: FacultyContactStatus.NotContacted,
            contactDate: null,
            interviewDate: null,
            interviewNotes: '',
            questions: '',
            answers: '',
        };

        updateApplication({
            ...app,
            facultyContacts: [...(app.facultyContacts || []), newContact],
        });

        setNewFacultyName('');
        setNewFacultyEmail('');
        setNewFacultyArea('');
        setIsQuickAddOpen(false);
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

    const columns: ResourceColumn<FacultyWithContext, FacultyEditDraft>[] = [
        {
            id: 'university',
            label: 'University',
            sortable: true,
            renderCell: (faculty) => (
                <>
                    <div className="font-medium text-[#f4f4f5] truncate max-w-[200px]">
                        {faculty.universityName}
                    </div>
                    <div className="text-xs text-[#a1a1aa] truncate max-w-[200px]">
                        {faculty.programName}
                    </div>
                </>
            ),
        },
        {
            id: 'name',
            label: 'Faculty Name',
            sortable: true,
            renderCell: (faculty) => (
                <>
                    <div className="font-medium text-[#f4f4f5]">{faculty.name}</div>
                    {faculty.email && (
                        <a href={`mailto:${faculty.email}`} className="text-xs text-blue-400 hover:underline">
                            {faculty.email}
                        </a>
                    )}
                </>
            ),
            renderEditCell: (draft, setDraft) => (
                <div className="space-y-1.5 min-w-[160px]">
                    <input
                        type="text"
                        aria-label="Faculty name"
                        value={draft.name}
                        onChange={(e) => setDraft(prev => ({ ...prev, name: e.target.value }))}
                        className={`${formInputClass} py-1 text-sm`}
                        placeholder="Faculty Name"
                    />
                    <input
                        type="email"
                        aria-label="Faculty email"
                        value={draft.email}
                        onChange={(e) => setDraft(prev => ({ ...prev, email: e.target.value }))}
                        className={`${formInputClass} py-1 text-xs`}
                        placeholder="Email"
                    />
                </div>
            ),
        },
        {
            id: 'researchArea',
            label: 'Research Area',
            renderCell: (faculty) => (
                <div className="text-sm text-[#a1a1aa] truncate max-w-[200px]">
                    {faculty.researchArea || '-'}
                </div>
            ),
            renderEditCell: (draft, setDraft) => (
                <input
                    type="text"
                    aria-label="Research area"
                    value={draft.researchArea}
                    onChange={(e) => setDraft(prev => ({ ...prev, researchArea: e.target.value }))}
                    className={`${formInputClass} py-1 text-sm min-w-[140px]`}
                    placeholder="Research Area"
                />
            ),
        },
        {
            id: 'status',
            label: 'Status',
            sortable: true,
            renderCell: (faculty) => (
                <select
                    value={faculty.contactStatus}
                    onChange={(e) => handleStatusChange(faculty, e.target.value as FacultyContactStatus)}
                    className={`text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer ${FACULTY_CONTACT_STATUS_COLORS[faculty.contactStatus]}`}
                    aria-label={`Change contact status for ${faculty.name}`}
                    title={`Change contact status for ${faculty.name}`}
                >
                    {FACULTY_CONTACT_STATUS_OPTIONS.map(status => (
                        <option key={status} value={status}>{status}</option>
                    ))}
                </select>
            ),
        },
        {
            id: 'contactDate',
            label: 'Contact Date',
            sortable: true,
            renderCell: (faculty) => (
                <span className="text-sm text-[#a1a1aa]">
                    {faculty.contactDate
                        ? new Date(faculty.contactDate).toLocaleDateString()
                        : '-'}
                </span>
            ),
            renderEditCell: (draft, setDraft) => (
                <input
                    type="date"
                    aria-label="Contact date"
                    value={draft.contactDate}
                    onChange={(e) => setDraft(prev => ({ ...prev, contactDate: e.target.value }))}
                    className={`${formInputClass} py-1 text-xs [color-scheme:dark]`}
                />
            ),
        },
    ];

    const quickAddForm = isQuickAddOpen && !onAddFaculty && (
        <form onSubmit={handleQuickAddSubmit} className="liquid-glass-card p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Application</span>
                <select
                    value={newFacultyAppId}
                    onChange={(e) => setNewFacultyAppId(e.target.value)}
                    className={`${formInputClass} py-2 text-sm`}
                    required
                >
                    {applications.map(app => (
                        <option key={app.id} value={app.id}>{app.universityName} — {app.programName}</option>
                    ))}
                </select>
            </label>
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Faculty Name</span>
                <input
                    type="text"
                    value={newFacultyName}
                    onChange={(e) => setNewFacultyName(e.target.value)}
                    placeholder="Dr. Jane Doe"
                    className={`${formInputClass} py-2 text-sm`}
                    required
                />
            </label>
            <label className="block space-y-1">
                <span className="text-xs text-[#a1a1aa]">Email / Research Area</span>
                <div className="flex gap-2">
                    <input
                        type="email"
                        value={newFacultyEmail}
                        onChange={(e) => setNewFacultyEmail(e.target.value)}
                        placeholder="Email"
                        className={`${formInputClass} py-2 text-sm`}
                    />
                    <input
                        type="text"
                        value={newFacultyArea}
                        onChange={(e) => setNewFacultyArea(e.target.value)}
                        placeholder="Area"
                        className={`${formInputClass} py-2 text-sm`}
                    />
                </div>
            </label>
            <div className="flex gap-2">
                <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-xl bg-[#dc2626] text-white text-sm font-semibold hover:bg-[#b91c1c]"
                >
                    Save
                </button>
                <button
                    type="button"
                    onClick={() => setIsQuickAddOpen(false)}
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
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                {FACULTY_CONTACT_STATUS_OPTIONS.map(status => (
                    <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(statusFilter === status ? 'all' : status)}
                        className={`p-3 rounded-xl border transition-all ${statusFilter === status
                            ? 'ring-2 ring-red-500 ring-offset-2 ring-offset-[#09090b]'
                            : 'hover:shadow-md'
                            } ${FACULTY_CONTACT_STATUS_COLORS[status]} border-current`}
                    >
                        <div className="text-2xl font-bold">{statusCounts[status]}</div>
                        <div className="text-xs truncate">{status}</div>
                    </button>
                ))}
            </div>

            <EditableResourceTable<FacultyWithContext, FacultyEditDraft>
                items={filteredFaculty}
                totalCount={allFaculty.length}
                resourceLabel="faculty contacts"
                getRowKey={(faculty) => `${faculty.applicationId}-${faculty.id}`}
                getItemName={(faculty) => faculty.name}
                columns={columns}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onToggleSort={toggleSort}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Search faculty by name, university, research area, or email..."
                hasActiveFilter={statusFilter !== 'all' || searchQuery.length > 0}
                onClearFilter={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                }}
                addButtonLabel="Add Faculty"
                onAdd={handleAddTrigger}
                addDisabled={!onAddFaculty && applications.length === 0}
                headerExtra={quickAddForm}
                emptyIcon="person_search"
                emptyMessage="No faculty contacts yet. Add a faculty contact to start tracking outreach."
                filteredEmptyMessage="No faculty contacts match your search criteria."
                createDraft={(faculty) => ({
                    name: faculty.name,
                    email: faculty.email || '',
                    researchArea: faculty.researchArea || '',
                    contactDate: faculty.contactDate ? faculty.contactDate.slice(0, 10) : '',
                })}
                onSaveEdit={handleSaveEdit}
                onViewApplication={handleViewApplication}
                onDelete={handleDelete}
                renderExtraActions={(faculty) =>
                    faculty.website ? (
                        <a
                            href={sanitizeURL(faculty.website)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-[#a1a1aa] hover:text-blue-400 rounded-lg hover:bg-[#27272a] transition-colors"
                            title="Visit Website"
                        >
                            <MaterialIcon name="open_in_new" className="text-lg" />
                        </a>
                    ) : null
                }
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

export default FacultyView;
