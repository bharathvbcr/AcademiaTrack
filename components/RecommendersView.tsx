import React from 'react';
import { Application, Recommender, RecommenderStatus } from '../types';
import { RECOMMENDER_STATUS_OPTIONS, RECOMMENDER_STATUS_COLORS } from '../constants';
import { formatLocalDate } from '../utils/dateUtils';
import ContactDirectoryView, { ContactDirectoryItem } from './ContactDirectoryView';

interface RecommendersViewProps {
    applications: Application[];
    updateApplication: (app: Application) => void;
    openModal: (app: Application) => void;
}

interface RecommenderWithContext extends Recommender, ContactDirectoryItem {
    deadline: string | null;
}

const getRecommenderRecords = (app: Application) => app.recommenders;
const withUpdatedRecommenderRecords = (app: Application, recommenders: Recommender[]): Application => ({
    ...app,
    recommenders,
});
const mapRecommenderRecord = (rec: Recommender, app: Application): RecommenderWithContext => ({
    ...rec,
    applicationId: app.id,
    universityName: app.universityName,
    programName: app.programName,
    deadline: app.deadline,
});
const getRecommenderStatus = (recommender: RecommenderWithContext): RecommenderStatus => recommender.status;
const setRecommenderStatus = (rec: Recommender, status: RecommenderStatus): Recommender => ({
    ...rec,
    status,
});
const matchesRecommenderSearch = (recommender: RecommenderWithContext, query: string): boolean =>
    recommender.name.toLowerCase().includes(query) ||
    recommender.universityName.toLowerCase().includes(query) ||
    recommender.email.toLowerCase().includes(query) ||
    recommender.title.toLowerCase().includes(query);

const compareRecommenderDeadline = (a: RecommenderWithContext, b: RecommenderWithContext): number => {
    const dateA = a.deadline ? new Date(a.deadline).getTime() : Number.MAX_VALUE;
    const dateB = b.deadline ? new Date(b.deadline).getTime() : Number.MAX_VALUE;
    return dateA - dateB;
};

const RECOMMENDER_COLUMN_HEADERS = {
    university: 'University / Program',
    name: 'Recommender',
    detail: 'Email / Title',
    status: 'Status',
    fourth: 'Deadline',
};

const renderRecommenderNameCell = (recommender: RecommenderWithContext) => (
    <>
        <div className="font-medium text-[#f4f4f5]">{recommender.name}</div>
        <div className="text-xs text-[#a1a1aa]">{recommender.relationship}</div>
    </>
);

const renderRecommenderDetailCell = (recommender: RecommenderWithContext) => (
    <>
        {recommender.email && (
            <a
                href={`mailto:${recommender.email}`}
                className="text-xs text-blue-400 hover:underline block"
            >
                {recommender.email}
            </a>
        )}
        <div className="text-xs text-[#a1a1aa] mt-0.5">{recommender.title}</div>
    </>
);

const renderRecommenderDeadlineCell = (recommender: RecommenderWithContext) =>
    formatLocalDate(recommender.deadline);

const getRecommenderStatusAriaLabel = (recommender: RecommenderWithContext) =>
    `Status for ${recommender.name}`;

const getRecommenderStatusSrOnlyLabel = (recommender: RecommenderWithContext) =>
    `Recommender status for ${recommender.name}`;

const RecommendersView: React.FC<RecommendersViewProps> = ({ applications, updateApplication, openModal }) => (
    <ContactDirectoryView<Recommender, RecommenderWithContext, RecommenderStatus, 'deadline'>
        applications={applications}
        updateApplication={updateApplication}
        openModal={openModal}
        getRecords={getRecommenderRecords}
        withUpdatedRecords={withUpdatedRecommenderRecords}
        mapRecordToItem={mapRecommenderRecord}
        getStatus={getRecommenderStatus}
        setRecordStatus={setRecommenderStatus}
        statusOptions={RECOMMENDER_STATUS_OPTIONS}
        statusColors={RECOMMENDER_STATUS_COLORS}
        summaryGridClass="grid grid-cols-2 sm:grid-cols-4 gap-3"
        activeRingClass="ring-blue-500"
        searchPlaceholder="Search recommenders by name, university, email..."
        matchesSearch={matchesRecommenderSearch}
        emptyStateIcon="group"
        emptyStateNoItemsMessage="No recommenders added yet. Add recommenders to your applications to see them here."
        emptyStateNoMatchesMessage="No recommenders match your search criteria."
        tableContainerClass="bg-[#18181b] rounded-2xl border border-[#27272a] overflow-hidden"
        defaultSortBy="deadline"
        fourthSortKey="deadline"
        compareFourthSort={compareRecommenderDeadline}
        columnHeaders={RECOMMENDER_COLUMN_HEADERS}
        renderNameCell={renderRecommenderNameCell}
        renderDetailCell={renderRecommenderDetailCell}
        renderFourthCell={renderRecommenderDeadlineCell}
        statusSelectAriaLabel={getRecommenderStatusAriaLabel}
        statusSelectSrOnlyLabel={getRecommenderStatusSrOnlyLabel}
        deleteConfirmTitle="Delete recommender"
        deleteButtonTitle="Delete recommender"
    />
);

export default RecommendersView;
