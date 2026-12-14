import React, { useMemo, useCallback } from 'react';
import { Droppable, DraggableChildrenFn } from '@hello-pangea/dnd';
import { Application, ApplicationStatus } from '../types';
import KanbanCard, { KanbanCardItem } from './KanbanCard';
import { STATUS_COLORS, STATUS_LABELS } from '../constants';
import { KanbanStatusConfig } from '../hooks/useKanbanConfig';
import VirtualizedList from './VirtualizedList';

interface KanbanColumnProps {
    status: ApplicationStatus;
    applications: Application[];
    onEdit: (app: Application) => void;
    onUpdate?: (app: Application) => void;
    onDuplicate: (id: string) => void;
    onDelete?: (id: string) => void;
    statusConfig?: KanbanStatusConfig;
}

const KanbanColumn: React.FC<KanbanColumnProps> = React.memo(({ status, applications, onEdit, onUpdate, onDuplicate, onDelete, statusConfig }) => {
    // Use statusConfig if provided, otherwise fallback to defaults
    const statusName = statusConfig?.name || STATUS_LABELS[status] || status;
    const statusColor = statusConfig?.color || STATUS_COLORS[status] || 'bg-[#27272a] text-[#a1a1aa] border-[#3f3f46]';

    // Enable virtual scrolling for columns with many cards (100+)
    const useVirtualScrolling = useMemo(() => applications.length > 100, [applications.length]);

    const renderClone: DraggableChildrenFn = useCallback((provided, snapshot, rubric) => {
        const app = applications[rubric.source.index];
        if (!app) return null;
        return (
            <KanbanCardItem
                application={app}
                provided={provided}
                snapshot={snapshot}
                onEdit={onEdit}
                onUpdate={onUpdate}
                onDuplicate={onDuplicate}
                onDelete={onDelete}
            />
        );
    }, [applications, onEdit, onUpdate, onDuplicate, onDelete]);

    return (
        <div className="flex flex-col w-72 shrink-0 max-h-full">
            <div className={`flex items-center justify-between mb-3 px-2 py-1 rounded-lg liquid-glass ${statusColor} bg-opacity-20`}>
                <h3 className="font-bold text-[#f4f4f5] text-sm">{statusName}</h3>
                <span className="text-xs font-semibold bg-[#dc2626]/10 backdrop-blur-sm px-2 py-0.5 rounded-full text-[#a1a1aa]">
                    {applications.length}
                </span>
            </div>

            <Droppable
                droppableId={status}
                mode={useVirtualScrolling ? 'virtual' : 'standard'}
                renderClone={useVirtualScrolling ? renderClone : undefined}
            >
                {(provided, snapshot) => {
                    const columnClassName = `flex-1 overflow-y-auto custom-scrollbar rounded-xl p-2 transition-colors min-h-[150px] max-h-[calc(100vh-280px)] liquid-glass ${snapshot.isDraggingOver ? 'bg-[#dc2626]/10' : ''}`;

                    if (useVirtualScrolling) {
                        return (
                            <VirtualizedList
                                items={applications}
                                itemHeight={120} // Approximate height of a Kanban card
                                gridGap={12}
                                layout="list"
                                overscan={3}
                                scrollContainerRef={provided.innerRef}
                                containerProps={provided.droppableProps}
                                className={`relative w-full ${columnClassName}`}
                                renderItem={(app, index, style) => (
                                    <KanbanCard
                                        key={app.id}
                                        application={app}
                                        index={index}
                                        style={style}
                                        onEdit={onEdit}
                                        onUpdate={onUpdate}
                                        onDuplicate={onDuplicate}
                                        onDelete={onDelete}
                                    />
                                )}
                            />
                        );
                    }

                    return (
                        <div
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className={columnClassName}
                        >
                            {applications.map((app, index) => (
                                <KanbanCard
                                    key={app.id}
                                    application={app}
                                    index={index}
                                    onEdit={onEdit}
                                    onUpdate={onUpdate}
                                    onDuplicate={onDuplicate}
                                    onDelete={onDelete}
                                />
                            ))}
                            {provided.placeholder}
                        </div>
                    );
                }}
            </Droppable>
        </div>
    );
}, (prevProps, nextProps) => {
    return (
        prevProps.status === nextProps.status &&
        prevProps.applications.length === nextProps.applications.length &&
        prevProps.applications.every((app, idx) => {
            const next = nextProps.applications[idx];
            return (
                next?.id === app.id &&
                next?.status === app.status &&
                next?.deadline === app.deadline &&
                next?.isPinned === app.isPinned
            );
        }) &&
        prevProps.statusConfig?.id === nextProps.statusConfig?.id
    );
});

KanbanColumn.displayName = 'KanbanColumn';

export default KanbanColumn;
