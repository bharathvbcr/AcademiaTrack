import React, { Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Application, ApplicationStatus, GlobalRecommender } from '../types';
import { SortConfig, SortKey } from '../hooks/useSortAndFilter';
import { DropResult } from '@hello-pangea/dnd';
import { pageVariants } from '../hooks/useAnimations';
import ApplicationList from './ApplicationList';
import SortControls from './SortControls';
import BulkActionsBar from './BulkActionsBar';
import LoadingSpinner from './LoadingSpinner';
import { SkeletonCard } from './SkeletonLoader';
import DataValidationPanel from './DataValidationPanel';
import AdvancedAnalyticsPanel from './AdvancedAnalyticsPanel';
import { getStorageItem } from '../utils/browserStorage';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { ViewMode } from '../hooks/useViewState';
import { UseAIReturn } from '../hooks/useAI';
import { useBulkSelectionContext } from '../contexts/BulkSelectionContext';
import { useApplicationActionsContext } from '../contexts/ApplicationActionsContext';

const DashboardSummary = lazy(() => import('./DashboardSummary'));
const DashboardAIBriefing = lazy(() => import('./DashboardAIBriefing'));
const KanbanBoard = lazy(() => import('./KanbanBoard'));
const CalendarView = lazy(() => import('./CalendarView'));
const BudgetView = lazy(() => import('./BudgetView'));
const FacultyView = lazy(() => import('./FacultyView'));
const RecommendersView = lazy(() => import('./RecommendersView'));
const TimelineView = lazy(() => import('./TimelineView'));

interface MainContentProps {
    viewMode: ViewMode;
    applications: Application[];
    filteredAndSortedApplications: Application[];
    sortConfig: SortConfig;
    requestSort: (key: SortKey) => void;
    searchQuery: string;
    hasActiveAdvancedSearch: boolean;
    setSearchQuery: (query: string) => void;
    handleDragEnd: (result: DropResult) => void;
    // Bulk action bar props (consumed at this level by BulkActionsBar)
    selectedCount: number;
    toggleSelectionMode: () => void;
    selectAll: () => void;
    clearSelection: () => void;
    onBulkStatusChange: (status: ApplicationStatus | string) => void;
    onBulkDelete: () => void;
    onBulkCompare: () => void;
    /** Local-first AI subsystem, used by the dashboard briefing card. */
    ai: UseAIReturn;
    /** Opens Settings on the AI tab so the user can configure a local model. */
    onConfigureAI: () => void;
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

const LoadingFallback: React.FC<{ text?: string }> = ({ text }) => (
    <div className="space-y-4">
        {text && (
            <div className="flex items-center justify-center py-4">
                <LoadingSpinner size="md" text={text} />
            </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <SkeletonCard count={6} />
        </div>
    </div>
);

const MainContent: React.FC<MainContentProps> = ({
    viewMode,
    applications,
    filteredAndSortedApplications,
    sortConfig,
    requestSort,
    searchQuery,
    hasActiveAdvancedSearch,
    setSearchQuery,
    handleDragEnd,
    selectedCount,
    toggleSelectionMode,
    selectAll,
    clearSelection,
    onBulkStatusChange,
    onBulkDelete,
    onBulkCompare,
    ai,
    onConfigureAI,
    globalRecommenders,
    addGlobalRecommender,
    updateGlobalRecommender,
    deleteGlobalRecommender,
    assignGlobalRecommenderToApplications,
}) => {
    const { isSelectionMode, selectedIds, onToggleSelection, onEnterSelectionMode } = useBulkSelectionContext();
    const { openModal, requestDelete, requestDeleteUniversity, requestRenameUniversity, requestSetUniversityStatus, updateApplication, duplicateApplication, openImportModal } = useApplicationActionsContext();
    const handleAddApplicationWithStatus = React.useCallback(
        (status: ApplicationStatus | string) => openModal(null, { initialStatus: status }),
        [openModal]
    );
    const [groupByUniversity, setGroupByUniversity] = useLocalStorage('list-group-by-university', false);
    // Read + parse the persisted view-state once and keep a stable reference so
    // memoized children (ApplicationList) aren't re-rendered by a new array on
    // every parent render.
    const visibleColumns = React.useMemo<string[] | undefined>(() => {
        const configured = getStorageItem('view-states');
        if (!configured) return undefined;

        try {
            const parsed = JSON.parse(configured);
            return parsed?.list?.visibleColumns as string[] | undefined;
        } catch {
            return undefined;
        }
    }, []);

    const renderViewContent = () => {
        switch (viewMode) {
            case 'list':
                return (
                    <>
                        {applications.length > 0 && (
                            <SortControls
                                sortConfig={sortConfig}
                                requestSort={requestSort}
                                searchQuery={searchQuery}
                                onSearchChange={setSearchQuery}
                                groupByUniversity={groupByUniversity}
                                onToggleGroupByUniversity={() => setGroupByUniversity(value => !value)}
                            />
                        )}
                        <ApplicationList
                            applications={filteredAndSortedApplications}
                            onEdit={openModal}
                            onDelete={requestDelete}
                            onDeleteUniversity={requestDeleteUniversity}
                            onRenameUniversity={requestRenameUniversity}
                            onSetUniversityStatus={requestSetUniversityStatus}
                            groupByUniversity={groupByUniversity}
                            onUpdate={updateApplication}
                            onDuplicate={duplicateApplication}
                            onOpenImport={openImportModal}
                            hasActiveFilter={searchQuery.length > 0 || hasActiveAdvancedSearch}
                            isSelectionMode={isSelectionMode}
                            selectedIds={selectedIds}
                            onToggleSelection={onToggleSelection}
                            onEnterSelectionMode={onEnterSelectionMode}
                            visibleColumns={visibleColumns}
                        />
                    </>
                );
            case 'kanban':
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Kanban Board..." />}>
                        <KanbanBoard
                            applications={filteredAndSortedApplications}
                            onDragEnd={handleDragEnd}
                            onEdit={openModal}
                            onUpdate={updateApplication}
                            onDuplicate={duplicateApplication}
                            onDelete={requestDelete}
                            onAddApplication={handleAddApplicationWithStatus}
                        />
                    </Suspense>
                );
            case 'budget':
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Budget..." />}>
                        <BudgetView applications={filteredAndSortedApplications} />
                    </Suspense>
                );
            case 'faculty':
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Faculty..." />}>
                        <FacultyView
                            applications={applications}
                            updateApplication={updateApplication}
                            openModal={openModal}
                        />
                    </Suspense>
                );
            case 'recommenders':
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Recommenders..." />}>
                        <RecommendersView
                            applications={applications}
                            updateApplication={updateApplication}
                            openModal={openModal}
                            globalRecommenders={globalRecommenders}
                            addGlobalRecommender={addGlobalRecommender}
                            updateGlobalRecommender={updateGlobalRecommender}
                            deleteGlobalRecommender={deleteGlobalRecommender}
                            assignGlobalRecommenderToApplications={assignGlobalRecommenderToApplications}
                        />
                    </Suspense>
                );
            case 'timeline':
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Timeline..." />}>
                        <div className="h-full overflow-hidden">
                            <TimelineView
                                applications={filteredAndSortedApplications}
                                onEdit={openModal}
                            />
                        </div>
                    </Suspense>
                );
            case 'calendar':
            default:
                return (
                    <Suspense fallback={<LoadingFallback text="Loading Calendar..." />}>
                        <CalendarView
                            applications={filteredAndSortedApplications}
                            onEdit={openModal}
                            onCreateApplication={(deadline) => openModal(null, { initialDeadline: deadline })}
                            onAddReminder={(applicationId, reminder) => {
                                const target = applications.find(app => app.id === applicationId);
                                if (!target) return;
                                updateApplication({
                                    ...target,
                                    reminders: [...(target.reminders ?? []), reminder],
                                });
                            }}
                        />
                    </Suspense>
                );
        }
    };

    const viewLabels: Record<ViewMode, string> = {
        list: 'List',
        kanban: 'Kanban',
        budget: 'Budget',
        timeline: 'Timeline',
        calendar: 'Calendar',
        faculty: 'Faculty',
        recommenders: 'Recommenders',
    };

    return (
        <main className="mt-8">
            {/* Bulk Actions Bar */}
            <AnimatePresence>
                {isSelectionMode && (
                    <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.2 }}
                    >
                        <BulkActionsBar
                            selectedCount={selectedCount}
                            totalCount={filteredAndSortedApplications.length}
                            onSelectAll={selectAll}
                            onClearSelection={clearSelection}
                            onBulkStatusChange={onBulkStatusChange}
                            onBulkDelete={onBulkDelete}
                            onBulkCompare={onBulkCompare}
                            onExitSelectionMode={toggleSelectionMode}
                        />
                    </motion.div>
                )}
            </AnimatePresence>

            {viewMode !== 'list' && applications.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 liquid-glass-card rounded-xl text-sm">
                    <span className="font-medium text-[#f4f4f5] flex items-center gap-2">
                        <span className="material-symbols-outlined text-base text-[#dc2626]">view_module</span>
                        {viewLabels[viewMode]} view
                    </span>
                    <span className="text-[#a1a1aa]">
                        {filteredAndSortedApplications.length === applications.length
                            ? `${applications.length} application${applications.length === 1 ? '' : 's'}`
                            : `${filteredAndSortedApplications.length} of ${applications.length} shown`}
                    </span>
                </div>
            )}

            <Suspense fallback={<LoadingFallback />}>
                {viewMode === 'list' && (
                    <DashboardSummary applications={applications} viewMode={viewMode} />
                )}
            </Suspense>

            {applications.length > 0 && viewMode === 'list' && (
                <Suspense fallback={null}>
                    <DashboardAIBriefing
                        applications={applications}
                        ai={ai}
                        onConfigureAI={onConfigureAI}
                    />
                </Suspense>
            )}

            {viewMode === 'list' && <DataValidationPanel applications={applications} />}
            {viewMode === 'list' && <AdvancedAnalyticsPanel applications={applications} />}

            {/* Animated View Container */}
            <AnimatePresence mode="wait">
                <motion.div
                    key={viewMode}
                    variants={pageVariants}
                    initial="initial"
                    animate="enter"
                    exit="exit"
                >
                    {renderViewContent()}
                </motion.div>
            </AnimatePresence>
        </main>
    );
};

export default MainContent;
