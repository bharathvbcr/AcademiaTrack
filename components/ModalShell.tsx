import React from 'react';
import { AnimatePresence, HTMLMotionProps, motion } from 'framer-motion';
import { backdropVariants, modalVariants } from '../hooks/useAnimations';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import { MaterialIcon, formIconBtnClass, formMutedTextClass } from './ApplicationFormUI';

export type ModalZIndex = 'z-50' | 'z-[60]';

export interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Stacking layer for the fixed overlay container. Defaults to 'z-50'. */
  zIndex?: ModalZIndex;
  /** Whether to animate entry/exit with Framer Motion. Defaults to true. */
  animated?: boolean;
  /** Whether clicking the backdrop triggers onClose. Defaults to true. */
  closeOnBackdropClick?: boolean;
  /** Extra classes applied to the modal panel (combined with `relative liquid-glass-modal-content`). */
  panelClassName?: string;
  /** Layout classes applied to the fixed overlay container. Defaults to `flex items-center justify-center p-4`. */
  overlayClassName?: string;
  /** Custom Framer Motion props for the backdrop (overrides default `backdropVariants` when animated). */
  backdropMotionProps?: Omit<HTMLMotionProps<'div'>, 'className' | 'onClick' | 'aria-hidden'>;
  /** Custom Framer Motion props for the panel (overrides default `modalVariants` when animated). */
  panelMotionProps?: Omit<HTMLMotionProps<'div'>, 'className' | 'onClick'>;
  /** Optional ref forwarded to the fixed dialog container. */
  containerRef?: React.Ref<HTMLDivElement>;
  /** Optional ARIA role (e.g. 'dialog'). */
  role?: React.AriaRole;
  /** Optional aria-modal attribute. */
  ariaModal?: boolean | 'true' | 'false';
  /** Optional aria-labelledby attribute. */
  ariaLabelledBy?: string;
  /** Optional aria-describedby attribute. */
  ariaDescribedBy?: string;
}

const defaultBackdropMotionProps: Omit<HTMLMotionProps<'div'>, 'className' | 'onClick' | 'aria-hidden'> = {
  variants: backdropVariants,
  initial: 'hidden',
  animate: 'visible',
  exit: 'exit',
};

const defaultPanelMotionProps: Omit<HTMLMotionProps<'div'>, 'className' | 'onClick'> = {
  variants: modalVariants,
  initial: 'hidden',
  animate: 'visible',
  exit: 'exit',
};

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  children,
  zIndex = 'z-50',
  animated = true,
  closeOnBackdropClick = true,
  panelClassName = '',
  overlayClassName = 'flex items-center justify-center p-4',
  backdropMotionProps,
  panelMotionProps,
  containerRef,
  role,
  ariaModal,
  ariaLabelledBy,
  ariaDescribedBy,
}) => {
  useLockBodyScroll(isOpen);
  useEscapeKey(isOpen, onClose);

  const containerClass = `fixed inset-0 ${zIndex} ${overlayClassName}`.trim();
  const panelClass = `relative liquid-glass-modal-content ${panelClassName}`.trim();
  const handleBackdropClick = closeOnBackdropClick ? onClose : undefined;
  const handlePanelClick = closeOnBackdropClick
    ? (e: React.MouseEvent<HTMLDivElement>) => e.stopPropagation()
    : undefined;

  if (!animated) {
    if (!isOpen) return null;
    return (
      <div
        ref={containerRef}
        className={containerClass}
        role={role}
        aria-modal={ariaModal}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
      >
        <div
          onClick={handleBackdropClick}
          className="fixed inset-0 liquid-glass-modal"
          aria-hidden="true"
        />
        <div className={panelClass} onClick={handlePanelClick}>
          {children}
        </div>
      </div>
    );
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          ref={containerRef}
          className={containerClass}
          role={role}
          aria-modal={ariaModal}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
        >
          <motion.div
            onClick={handleBackdropClick}
            className="fixed inset-0 liquid-glass-modal"
            aria-hidden="true"
            {...(backdropMotionProps ?? defaultBackdropMotionProps)}
          />
          <motion.div
            className={panelClass}
            onClick={handlePanelClick}
            {...(panelMotionProps ?? defaultPanelMotionProps)}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export interface ModalHeaderProps {
  title: React.ReactNode;
  titleId?: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  onClose: () => void;
  closeLabel?: string;
  closeTitle?: string;
  closeButtonClassName?: string;
}

export const ModalHeader: React.FC<ModalHeaderProps> = ({
  title,
  titleId,
  subtitle,
  actions,
  onClose,
  closeLabel = 'Close modal',
  closeTitle,
  closeButtonClassName = formIconBtnClass,
}) => (
  <div className="p-6 border-b border-[#27272a]">
    <div className="flex items-center justify-between">
      <h2 id={titleId} className="text-2xl font-bold text-[#f4f4f5]">
        {title}
      </h2>
      <div className="flex items-center gap-2">
        {actions}
        <button
          type="button"
          onClick={onClose}
          className={closeButtonClassName}
          aria-label={closeLabel}
          title={closeTitle}
        >
          <MaterialIcon name="close" className="text-xl" />
        </button>
      </div>
    </div>
    {subtitle && (
      <p className={`text-sm ${formMutedTextClass} mt-2`}>
        {subtitle}
      </p>
    )}
  </div>
);

export default ModalShell;
