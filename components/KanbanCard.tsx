import React from 'react';
import { Draggable, DraggableProvided, DraggableStateSnapshot } from '@hello-pangea/dnd';
import { Application } from '../types';
import { getDeadlineInfo } from '../constants';
import { useUniversityLogo } from '../hooks/useUniversityLogo';
import InteractiveCard, { InteractiveCardPrimaryButton } from './InteractiveCard';

const DeadlineBadge: React.FC<{ deadline: string | null }> = ({ deadline }) => {
  const info = getDeadlineInfo(deadline);
  if (info.urgency === 'none') return null;
  return (
    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${info.colorClass}`}>
      {info.label}
    </span>
  );
};

interface KanbanCardProps {
  application: Application;
  index: number;
  onEdit: (app: Application) => void;
  onUpdate?: (app: Application) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
  style?: React.CSSProperties;
}

interface KanbanCardViewProps {
  application: Application;
  provided: DraggableProvided;
  snapshot: DraggableStateSnapshot;
  onEdit: (app: Application) => void;
  onUpdate?: (app: Application) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
  style?: React.CSSProperties;
}

export const KanbanCardView: React.FC<KanbanCardViewProps> = ({
  application,
  provided,
  snapshot,
  onEdit,
  onUpdate,
  onDuplicate,
  onDelete,
  style,
}) => {
  const logoUrl = useUniversityLogo(application.universityName);
  const deadlineDate = React.useMemo(() =>
    application.deadline ? new Date(application.deadline) : null,
    [application.deadline]
  );

  const handlePinClick = React.useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (onUpdate) {
      onUpdate({ ...application, isPinned: !application.isPinned });
    }
  }, [application, onUpdate]);

  const mergedStyle: React.CSSProperties | undefined = style
    ? { ...style, ...provided.draggableProps.style }
    : provided.draggableProps.style;

  return (
    <InteractiveCard
      ref={provided.innerRef}
      {...provided.draggableProps}
      className={`liquid-glass-card p-3 rounded-xl ${style ? '' : 'mb-3'} transition-all ${snapshot.isDragging ? 'shadow-lg ring-2 ring-[#dc2626] rotate-2' : ''
        } ${application.isPinned ? 'border-[#27272a]' : ''}`}
      style={mergedStyle}
    >
      <div className="flex items-start justify-between gap-1">
        <h4 className="font-bold text-[#f4f4f5] text-sm flex-1 flex items-center gap-2 min-w-0">
          {logoUrl && (
            <img
              src={logoUrl}
              alt=""
              className="w-4 h-4 rounded-sm shrink-0 object-contain bg-white/10"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          )}
          {application.isPinned && (
            <span className="text-[#a1a1aa] mr-1 inline-block align-text-bottom shrink-0" aria-hidden="true">
              <span className="material-symbols-outlined text-sm">push_pin</span>
            </span>
          )}
          <InteractiveCardPrimaryButton
            onClick={() => onEdit(application)}
            className="min-w-0 flex-1 rounded-sm"
          >
            <span className="block truncate">{application.universityName}</span>
            {application.programName && (
              <span className="sr-only">, {application.programName}</span>
            )}
          </InteractiveCardPrimaryButton>
        </h4>
        <div className="relative z-10 flex items-center gap-1 shrink-0">
          {onDelete && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onDelete(application.id); }}
              className="p-1 rounded-full text-[#a1a1aa] hover:text-red-400 hover:bg-red-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]"
              title="Delete"
              aria-label={`Delete ${application.universityName}`}
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">delete</span>
            </button>
          )}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 transition-opacity">
            {onDuplicate && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onDuplicate(application.id); }}
                className="p-1 rounded-full text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]"
                title="Duplicate"
                aria-label="Duplicate application"
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">content_copy</span>
              </button>
            )}
            {onUpdate && (
              <button
                type="button"
                onClick={handlePinClick}
                className={`p-1 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626] ${application.isPinned
                  ? 'text-[#a1a1aa] opacity-100'
                  : 'text-[#a1a1aa]/60 hover:text-[#a1a1aa] hover:bg-[#27272a]'
                  }`}
                title={application.isPinned ? 'Unpin' : 'Pin to top'}
                aria-label={application.isPinned ? 'Unpin' : 'Pin to top'}
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">push_pin</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs text-[#a1a1aa] truncate mb-2">
        {application.programName}
      </p>

      <div className="flex justify-between items-center text-xs gap-1">
        {application.tags && application.tags.length > 0 && (
          <span className="text-xs text-[#f4f4f5]" title={application.tags.join(', ')}>
            <span className="material-symbols-outlined text-xs" aria-hidden="true">sell</span>
          </span>
        )}
        {deadlineDate ? (
          <DeadlineBadge deadline={application.deadline} />
        ) : (
          <span></span>
        )}
        <button
          type="button"
          {...provided.dragHandleProps}
          className="relative z-10 ml-auto p-1 rounded-md text-[#a1a1aa]/60 hover:text-[#f4f4f5] hover:bg-[#27272a] cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]"
          title={`Drag ${application.universityName}`}
          aria-label={`Drag ${application.universityName}`}
        >
          <span className="material-symbols-outlined text-sm block" aria-hidden="true">drag_indicator</span>
        </button>
      </div>
    </InteractiveCard>
  );
};

const KanbanCard: React.FC<KanbanCardProps> = React.memo(({ application, index, onEdit, onUpdate, onDuplicate, onDelete, style }) => {
  return (
    <Draggable draggableId={application.id} index={index} disableInteractiveElementBlocking>
      {(provided, snapshot) => (
        <KanbanCardView
          application={application}
          provided={provided}
          snapshot={snapshot}
          onEdit={onEdit}
          onUpdate={onUpdate}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          style={style}
        />
      )}
    </Draggable>
  );
});

KanbanCard.displayName = 'KanbanCard';

export default KanbanCard;
