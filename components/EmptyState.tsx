import React from 'react';
import { MaterialIcon, type IconName } from './ApplicationFormUI';
import { motion } from 'framer-motion';

interface EmptyStateProps {
  icon?: IconName;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  tertiaryActionLabel?: string;
  onTertiaryAction?: () => void;
  tips?: string[];
  compact?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon = 'inbox',
  title,
  message,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  tertiaryActionLabel,
  onTertiaryAction,
  tips,
  compact = false,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      className={`text-center ${compact ? 'py-12 px-6 max-w-2xl mx-auto' : 'py-16 px-6'} liquid-glass-card rounded-3xl`}
    >
      <div className={`liquid-glass ${compact ? 'h-16 w-16 mb-5' : 'h-20 w-20 mb-6'} rounded-full flex items-center justify-center mx-auto`}>
        <span className={`material-symbols-outlined ${compact ? 'text-3xl' : 'text-4xl'} text-[#a1a1aa]`}>
          {icon}
        </span>
      </div>
      <h3 className="text-xl font-semibold text-[#f4f4f5] mb-2">
        {title}
      </h3>
      <p className="text-[#a1a1aa] max-w-md mx-auto mb-6">
        {message}
      </p>
      
      {(actionLabel || secondaryActionLabel || tertiaryActionLabel) && (
        <div className="flex flex-wrap gap-3 justify-center items-center">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="px-5 py-2 bg-[#dc2626] text-white rounded-lg hover:bg-[#b91c1c] focus:outline-none focus:ring-2 focus:ring-[#dc2626] focus:ring-offset-2 focus:ring-offset-[#09090b] transition-colors font-medium"
            >
              {actionLabel}
            </button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="px-5 py-2 border border-[#27272a] bg-[#18181b] text-[#f4f4f5] rounded-lg hover:bg-[#27272a] focus:outline-none focus:ring-2 focus:ring-[#f4f4f5] focus:ring-offset-2 focus:ring-offset-[#09090b] transition-colors font-medium"
            >
              {secondaryActionLabel}
            </button>
          )}
          {tertiaryActionLabel && onTertiaryAction && (
            <button
              type="button"
              onClick={onTertiaryAction}
              className="px-5 py-2 border border-[#27272a] bg-[#18181b] text-[#f4f4f5] rounded-lg hover:bg-[#27272a] focus:outline-none focus:ring-2 focus:ring-[#f4f4f5] focus:ring-offset-2 focus:ring-offset-[#09090b] transition-colors font-medium"
            >
              {tertiaryActionLabel}
            </button>
          )}
        </div>
      )}

      {tips && tips.length > 0 && (
        <div className="mt-8 pt-8 border-t border-[#27272a]">
          <p className="text-sm font-medium text-[#f4f4f5] mb-3">Quick Tips:</p>
          <ul className="text-sm text-[#a1a1aa] space-y-2 max-w-md mx-auto text-left">
            {tips.map((tip, index) => (
              <li key={index} className="flex items-start gap-2">
                <MaterialIcon name="lightbulb" className="text-accent-text text-sm mt-0.5" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </motion.div>
  );
};

export default EmptyState;
