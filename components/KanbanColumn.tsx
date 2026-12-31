import React, { useMemo, useCallback } from 'react';
import { Droppable, DraggableProvided, DraggableStateSnapshot, DraggableRubric } from '@hello-pangea/dnd';
import { Application, ApplicationStatus } from '../types';
import KanbanCard, { KanbanCardView } from './KanbanCard';
import { KanbanStatusConfig } from '../hooks/useKanbanConfig';
import { useStatusRegistryContext } from '../contexts/StatusRegistryContext';
import VirtualizedList from './VirtualizedList';
import { MaterialIcon } from './ApplicationFormUI';

interface KanbanColumnProps {
    status: ApplicationStatus | string;
    applications: Application[];
    onEdit: (app: Application) => void;
    onUpdate?: (app: Application) => void;
    onDuplicate: (id: string) => void;
    onDelete?: (id: string) => void;
    onAddApplication?: (status: ApplicationStatus | string) => void;
    statusConfig?: KanbanStatusConfig;
}

const KanbanColumn: React.FC<KanbanColumnProps> = React.memo(({ status, applications, onEdit, onUpdate, onDuplicate, onDelete, onAddApplication, statusConfig }) => {
    const { getStatusLabel, getStatusColor } = useStatusRegistryContext();
    // Use statusConfig if provided, otherwise fallback to status registry
    const statusName = statusConfig?.name || getStatusLabel(status);
    const statusColor = statusConfig?.color || getStatusColor(status);

    // Enable virtual scrolling for columns with many cards (100+)
    const useVirtualScrolling = useMemo(() => applications.length > 100, [applications.length]);

    const renderClone = useCallback(
        (provided: DraggableProvided, snapshot: DraggableStateSnapshot, rubric: DraggableRubric) => {
            const app = applications[rubric.source.index];
            if (!app) return null;
            return (
                <KanbanCardView
                    application={app}
                    provided={provided}
                    snapshot={snapshot}
                    onEdit={onEdit}
                    onUpdate={onUpdate}
                    onDuplicate={onDuplicate}
                    onDelete={onDelete}
                />
            );
        },
        [applications, onEdit, onUpdate, onDuplicate, onDelete]
    );

    return (
        <div className="flex flex-col w-72 shrink-0 max-h-full">
            <div className={`flex items-center justify-between mb-3 px-2 py-1 rounded-lg liquid-glass ${statusColor} bg-opacity-20`}>
                <h3 className="font-bold text-[#f4f4f5] text-sm truncate">{statusName}</h3>
                <span className="text-xs font-semibold bg-[#dc2626]/10 backdrop-blur-sm px-2 py-0.5 rounded-full text-[#a1a1aa] shrink-0">
                    {applications.length}
                </span>
            </div>

            {useVirtualScrolling ? (
                <Droppable droppableId={status} mode="virtual" renderClone={renderClone}>
                    {(provided, snapshot) => (
                        <VirtualizedList
                            items={applications}
                            itemHeight={108}
                            gridGap={12}
                            layout="list"
                            overscan={3}
                            outerRef={provided.innerRef}
                            containerProps={provided.droppableProps}
                            extraItemCount={snapshot.isUsingPlaceholder ? 1 : 0}
                            className={`flex-1 overflow-y-auto custom-scrollbar rounded-xl p-2 transition-colors min-h-[150px] max-h-[calc(100vh-280px)] liquid-glass ${snapshot.isDraggingOver ? 'bg-[#dc2626]/10' : ''
                                }`}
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
                    )}
                </Droppable>
            ) : (
                <Droppable droppableId={status}>
                    {(provided, snapshot) => (
                        <div
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className={`flex-1 overflow-y-auto custom-scrollbar rounded-xl p-2 transition-colors min-h-[150px] max-h-[calc(100vh-280px)] liquid-glass ${snapshot.isDraggingOver ? 'bg-[#dc2626]/10' : ''
                                }`}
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
                    )}
                </Droppable>
            )}

            {onAddApplication && (
                <button
                    type="button"
                    onClick={() => onAddApplication(status)}
                    aria-label={`Add application to ${statusName}`}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]/70 border border-dashed border-[#3f3f46] hover:border-[#52525b] transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
                >
                    <MaterialIcon name="add" className="text-sm" aria-hidden="true" />
                    <span>Add application</span>
                </button>
            )}
        </div>
    );
});

KanbanColumn.displayName = 'KanbanColumn';

export default KanbanColumn;
