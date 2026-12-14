import React from 'react';
import { MaterialIcon } from './ApplicationFormUI';

type SortKey = 'deadline' | 'universityName' | 'status';

interface SortConfig {
  key: SortKey;
  direction: 'ascending' | 'descending';
}

interface ListControlsProps {
  sortConfig: SortConfig;
  requestSort: (key: SortKey) => void;
  groupByUniversity?: boolean;
  onToggleGroupByUniversity?: () => void;
  isSelectionMode?: boolean;
  onToggleSelectionMode?: () => void;
}

const SortChip: React.FC<{
  label: string;
  sortKey: SortKey;
  sortConfig: SortConfig;
  requestSort: (key: SortKey) => void;
}> = ({ label, sortKey, sortConfig, requestSort }) => {
  const isActive = sortConfig.key === sortKey;
  const buttonClasses = `flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${
    isActive
      ? 'bg-[#dc2626]/20 text-[#fca5a5] border border-[#dc2626]/30'
      : 'bg-[#18181b] text-[#a1a1aa] border border-[#27272a] hover:bg-[#27272a] hover:text-[#f4f4f5]'
  }`;

  return (
    <button
      onClick={() => requestSort(sortKey)}
      aria-pressed={isActive}
      aria-label={isActive ? `Sort by ${label}, ${sortConfig.direction}` : `Sort by ${label}`}
      className={buttonClasses}
    >
      {isActive && <MaterialIcon name={sortConfig.direction === 'ascending' ? 'arrow_upward' : 'arrow_downward'} className="text-sm" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
};


const ListControls: React.FC<ListControlsProps> = ({
  sortConfig,
  requestSort,
  groupByUniversity = false,
  onToggleGroupByUniversity,
  isSelectionMode = false,
  onToggleSelectionMode,
}) => {
  return (
    <div className="mb-6 p-3.5 liquid-glass-card rounded-2xl flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center flex-wrap gap-3">
            <span className="text-sm font-medium text-[#a1a1aa]">Sort by</span>
            <div className="flex items-center gap-2">
                <SortChip label="Deadline" sortKey="deadline" sortConfig={sortConfig} requestSort={requestSort} />
                <SortChip label="University" sortKey="universityName" sortConfig={sortConfig} requestSort={requestSort} />
                <SortChip label="Status" sortKey="status" sortConfig={sortConfig} requestSort={requestSort} />
            </div>
            {onToggleGroupByUniversity && (
              <button
                type="button"
                onClick={onToggleGroupByUniversity}
                aria-pressed={groupByUniversity}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${
                  groupByUniversity
                    ? 'bg-[#dc2626]/20 text-[#fca5a5] border border-[#dc2626]/30'
                    : 'bg-[#18181b] text-[#a1a1aa] border border-[#27272a] hover:bg-[#27272a] hover:text-[#f4f4f5]'
                }`}
              >
                <MaterialIcon name="account_balance" className="text-sm" aria-hidden="true" />
                Group by university
              </button>
            )}
        </div>
        {onToggleSelectionMode && (
          <button
            type="button"
            onClick={onToggleSelectionMode}
            aria-pressed={isSelectionMode}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] ${
              isSelectionMode
                ? 'bg-[#dc2626]/20 text-[#fca5a5] border border-[#dc2626]/30'
                : 'bg-[#18181b] text-[#a1a1aa] border border-[#27272a] hover:bg-[#27272a] hover:text-[#f4f4f5]'
            }`}
          >
            <MaterialIcon name={isSelectionMode ? 'check_box' : 'select_check_box'} className="text-sm" aria-hidden="true" />
            {isSelectionMode ? 'Done selecting' : 'Select'}
          </button>
        )}
    </div>
  );
};

export default ListControls;
