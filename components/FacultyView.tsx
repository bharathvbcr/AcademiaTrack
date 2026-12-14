import React from 'react';
import { Application, FacultyContact, FacultyContactStatus } from '../types';
import { FACULTY_CONTACT_STATUS_OPTIONS, FACULTY_CONTACT_STATUS_COLORS } from '../constants';
import { sanitizeURL } from '../utils';
import { MaterialIcon } from './ApplicationFormUI';
import ContactDirectoryView, { ContactDirectoryItem } from './ContactDirectoryView';

interface FacultyViewProps {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
}

interface FacultyWithContext extends FacultyContact, ContactDirectoryItem {}

const getFacultyRecords = (app: Application) => app.facultyContacts;
const withUpdatedFacultyRecords = (app: Application, facultyContacts: FacultyContact[]): Application => ({
    ...app,
    facultyContacts,
});
const mapFacultyRecord = (contact: FacultyContact, app: Application): FacultyWithContext => ({
    ...contact,
    applicationId: app.id,
    universityName: app.universityName,
    programName: app.programName,
});
const getFacultyStatus = (faculty: FacultyWithContext): FacultyContactStatus => faculty.contactStatus;
const setFacultyStatus = (contact: FacultyContact, contactStatus: FacultyContactStatus): FacultyContact => ({
    ...contact,
    contactStatus,
});
const matchesFacultySearch = (faculty: FacultyWithContext, query: string): boolean =>
    faculty.name.toLowerCase().includes(query) ||
    faculty.universityName.toLowerCase().includes(query) ||
    faculty.researchArea.toLowerCase().includes(query) ||
    faculty.email.toLowerCase().includes(query);

const compareFacultyContactDate = (a: FacultyWithContext, b: FacultyWithContext): number => {
    const dateA = a.contactDate ? new Date(a.contactDate).getTime() : 0;
    const dateB = b.contactDate ? new Date(b.contactDate).getTime() : 0;
    return dateA - dateB;
};

const FACULTY_COLUMN_HEADERS = {
    university: 'University',
    name: 'Faculty Name',
    detail: 'Research Area',
    status: 'Status',
    fourth: 'Contact Date',
};

const renderFacultyNameCell = (faculty: FacultyWithContext) => (
    <>
        <div className="font-medium text-[#f4f4f5]">{faculty.name}</div>
        {faculty.email && (
            <a
                href={`mailto:${faculty.email}`}
                className="text-xs text-blue-400 hover:underline"
            >
                {faculty.email}
            </a>
        )}
    </>
);

const renderFacultyDetailCell = (faculty: FacultyWithContext) => (
    <div className="text-sm text-[#a1a1aa] truncate max-w-[200px]">
        {faculty.researchArea || '-'}
    </div>
);

const renderFacultyDateCell = (faculty: FacultyWithContext) =>
    faculty.contactDate ? new Date(faculty.contactDate).toLocaleDateString() : '-';

const renderFacultyExtraActions = (faculty: FacultyWithContext) =>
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
    ) : null;

const getFacultyStatusLabel = (faculty: FacultyWithContext) =>
    `Change contact status for ${faculty.name}`;

const renderFacultyFooterText = (filteredCount: number, totalCount: number) =>
    `Showing ${filteredCount} of ${totalCount} faculty contacts`;

const FacultyView: React.FC<FacultyViewProps> = ({ applications, updateApplication, openModal }) => (
    <ContactDirectoryView<FacultyContact, FacultyWithContext, FacultyContactStatus, 'contactDate'>
        applications={applications}
        updateApplication={updateApplication}
        openModal={openModal}
        getRecords={getFacultyRecords}
        withUpdatedRecords={withUpdatedFacultyRecords}
        mapRecordToItem={mapFacultyRecord}
        getStatus={getFacultyStatus}
        setRecordStatus={setFacultyStatus}
        statusOptions={FACULTY_CONTACT_STATUS_OPTIONS}
        statusColors={FACULTY_CONTACT_STATUS_COLORS}
        summaryGridClass="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3"
        activeRingClass="ring-red-500"
        searchPlaceholder="Search faculty by name, university, research area, or email..."
        matchesSearch={matchesFacultySearch}
        clearSearchTitle="Clear search"
        emptyStateIcon="person_search"
        emptyStateNoItemsMessage="No faculty contacts yet. Add faculty contacts to your applications to see them here."
        emptyStateNoMatchesMessage="No faculty contacts match your search criteria."
        tableContainerClass="liquid-glass-card rounded-2xl overflow-hidden"
        renderFooterText={renderFacultyFooterText}
        defaultSortBy="university"
        fourthSortKey="contactDate"
        compareFourthSort={compareFacultyContactDate}
        columnHeaders={FACULTY_COLUMN_HEADERS}
        renderNameCell={renderFacultyNameCell}
        renderDetailCell={renderFacultyDetailCell}
        renderFourthCell={renderFacultyDateCell}
        renderExtraActions={renderFacultyExtraActions}
        statusSelectAriaLabel={getFacultyStatusLabel}
        statusSelectTitle={getFacultyStatusLabel}
        deleteConfirmTitle="Delete faculty contact"
        deleteButtonTitle="Delete contact"
    />
);

export default FacultyView;
