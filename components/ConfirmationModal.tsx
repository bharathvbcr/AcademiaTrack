import React from 'react';
import ModalShell from './ModalShell';
import { MaterialIcon, formPrimaryBtnClass, formSecondaryBtnClass } from './ApplicationFormUI';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isDanger?: boolean;
}

const backdropMotionProps = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
};

const panelMotionProps = {
  initial: { opacity: 0, scale: 0.95, y: 20 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.95, y: 20 },
};

const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  isDanger = false,
}) => {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      zIndex="z-[60]"
      role="dialog"
      ariaModal="true"
      panelClassName="rounded-2xl w-full max-w-md overflow-hidden"
      backdropMotionProps={backdropMotionProps}
      panelMotionProps={panelMotionProps}
    >
      <div className="p-6">
        <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full mb-4 ${isDanger ? 'bg-red-500/20' : 'bg-[#dc2626]/15'}`}>
          <MaterialIcon name={isDanger ? 'warning' : 'info'} className={`text-2xl ${isDanger ? 'text-red-400' : 'text-[#dc2626]'}`} aria-hidden />
        </div>

        <h3 className="text-lg font-semibold text-center text-[#f4f4f5] mb-2">
          {title}
        </h3>
        <p className="text-sm text-center text-[#a1a1aa]">
          {message}
        </p>
      </div>

      <div className="flex items-center justify-end gap-3 p-4 border-t border-[#27272a]">
        <button
          type="button"
          onClick={onClose}
          className={formSecondaryBtnClass}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={() => { onConfirm(); onClose(); }}
          className={`${formPrimaryBtnClass} ${isDanger ? 'bg-red-600 hover:bg-red-700 focus:ring-red-600' : ''}`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
};

export default ConfirmationModal;
