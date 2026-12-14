import React from 'react';
import { Draggable, DraggableProvided, DraggableStateSnapshot } from '@hello-pangea/dnd';
import { Application } from '../types';
import { getDeadlineInfo } from '../constants';
import { useUniversityLogo } from '../hooks/useUniversityLogo';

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
    <div
      ref={provided.innerRef}
      {...provided.draggableProps}
      {...provided.dragHandleProps}
      className={`group liquid-glass-card p-3 rounded-xl ${style ? '' : 'mb-3'} transition-all ${snapshot.isDragging ? 'shadow-lg ring-2 ring-[#dc2626] rotate-2' : ''
        } ${application.isPinned ? 'border-[#27272a]' : ''}`}
      onClick={() => onEdit(application)}
      style={mergedStyle}
    >
      <div className="flex items-start justify-between">
        <h4 className="font-bold text-[#f4f4f5] text-sm truncate flex-1 flex items-center gap-2 min-w-0">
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
            <span className="text-[#a1a1aa] mr-1 inline-block align-text-bottom shrink-0">
              <span className="material-symbols-outlined text-sm">push_pin</span>
            </span>
          )}
          <span className="truncate">{application.universityName}</span>
        </h4>
        <div className="flex items-center gap-1">
          {onDelete && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onDelete(application.id); }}
              className="p-1 rounded-full text-[#a1a1aa] hover:text-red-400 hover:bg-red-500/10"
              title="Delete"
              aria-label={`Delete ${application.universityName}`}
            >
              <span className="material-symbols-outlined text-sm">delete</span>
            </button>
          )}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 transition-opacity">
          {onDuplicate && (
            <button
              onClick={(e) => { e.stopPropagation(); onDuplicate(application.id); }}
              className="p-1 rounded-full text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]"
              title="Duplicate"
              aria-label="Duplicate application"
            >
              <span className="material-symbols-outlined text-sm">content_copy</span>
            </button>
          )}
          {onUpdate && (
            <button
              onClick={handlePinClick}
              className={`p-1 rounded-full transition-colors ${application.isPinned
                ? 'text-[#a1a1aa] opacity-100'
                : 'text-[#a1a1aa]/60 hover:text-[#a1a1aa] hover:bg-[#27272a]'
                }`}
              title={application.isPinned ? 'Unpin' : 'Pin to top'}
              aria-label={application.isPinned ? 'Unpin' : 'Pin to top'}
            >
              <span className="material-symbols-outlined text-sm">push_pin</span>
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
            <span className="material-symbols-outlined text-xs">sell</span>
          </span>
        )}
        {deadlineDate ? (
          <DeadlineBadge deadline={application.deadline} />
        ) : (
          <span></span>
        )}
        <span className="material-symbols-outlined text-[#a1a1aa]/60 text-sm ml-auto">drag_indicator</span>
      </div>
    </div>
  );
};

const KanbanCard: React.FC<KanbanCardProps> = React.memo(({ application, index, onEdit, onUpdate, onDuplicate, onDelete, style }) => {
  return (
    <Draggable draggableId={application.id} index={index}>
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
}, (prevProps, nextProps) => {
    // Custom comparison for better memoization
    return (
        prevProps.application.id === nextProps.application.id &&
        prevProps.application.status === nextProps.application.status &&
        prevProps.application.deadline === nextProps.application.deadline &&
        prevProps.application.isPinned === nextProps.application.isPinned &&
        prevProps.application.universityName === nextProps.application.universityName &&
        prevProps.application.programName === nextProps.application.programName &&
        prevProps.index === nextProps.index &&
        prevProps.style?.top === nextProps.style?.top &&
        prevProps.style?.left === nextProps.style?.left &&
        prevProps.style?.height === nextProps.style?.height &&
        prevProps.style?.width === nextProps.style?.width &&
        prevProps.style?.position === nextProps.style?.position
    );
});

KanbanCard.displayName = 'KanbanCard';

export default KanbanCard;
