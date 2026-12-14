import React from 'react';
import { DragDropContext, DropResult } from '@hello-pangea/dnd';
import { Application, ApplicationStatus } from '../types';
import KanbanColumn from './KanbanColumn';
import { useStatusRegistryContext } from '../contexts/StatusRegistryContext';
import { STATUS_OPTIONS } from '../constants';

interface KanbanBoardProps {
    applications: Application[];
    onDragEnd: (result: DropResult) => void;
    onEdit: (app: Application) => void;
    onUpdate?: (app: Application) => void;
    onDuplicate: (id: string) => void;
    onDelete?: (id: string) => void;
    onAddApplication?: (status: ApplicationStatus | string) => void;
}

const KanbanBoard: React.FC<KanbanBoardProps> = React.memo(({ applications, onDragEnd, onEdit, onUpdate, onDuplicate, onDelete, onAddApplication }) => {
    const { statusConfig } = useStatusRegistryContext();

    // Use configured statuses, fallback to default if config is empty
    const activeStatuses = React.useMemo(() => {
        if (statusConfig.length > 0) {
            return [...statusConfig].sort((a, b) => a.order - b.order);
        }
        // Fallback to default statuses
        return STATUS_OPTIONS.map((status, index) => ({
            id: status,
            name: status,
            status: status,
            color: '',
            order: index,
            isCustom: false,
        }));
    }, [statusConfig]);

    // Group applications by status
    const applicationsByStatus = React.useMemo(() => {
        const grouped: Record<string, Application[]> = {};
        activeStatuses.forEach(config => {
            grouped[config.status] = [];
        });
        applications.forEach(app => {
            if (grouped[app.status]) {
                grouped[app.status].push(app);
            } else {
                // Fallback for unknown statuses - create "Other" column if needed
                if (!grouped['Other']) grouped['Other'] = [];
                grouped['Other'].push(app);
            }
        });
        return grouped;
    }, [applications, activeStatuses]);

    return (
        <div className="h-full min-h-[calc(100vh-200px)]">
            <DragDropContext onDragEnd={onDragEnd}>
                <div className="flex flex-nowrap overflow-x-auto gap-6 pb-8 custom-scrollbar">
                    {activeStatuses.map(config => (
                        <KanbanColumn
                            key={config.id}
                            status={config.status}
                            applications={applicationsByStatus[config.status] || []}
                            onEdit={onEdit}
                            onUpdate={onUpdate}
                            onDuplicate={onDuplicate}
                            onDelete={onDelete}
                            onAddApplication={onAddApplication}
                            statusConfig={config}
                        />
                    ))}
                    {/* Show "Other" column if there are applications with unknown statuses */}
                    {applicationsByStatus['Other'] && applicationsByStatus['Other'].length > 0 && (
                        <KanbanColumn
                            key="other"
                            status="Other"
                            applications={applicationsByStatus['Other']}
                            onEdit={onEdit}
                            onUpdate={onUpdate}
                            onDuplicate={onDuplicate}
                            onDelete={onDelete}
                        />
                    )}
                </div>
            </DragDropContext>
        </div>
    );
});

KanbanBoard.displayName = 'KanbanBoard';

export default KanbanBoard;
