import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, Variants } from 'framer-motion';
import { modalVariants } from '../hooks/useAnimations';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';

type AccessibleNameProps =
  | { 'aria-labelledby': string; 'aria-label'?: string }
  | { 'aria-label': string; 'aria-labelledby'?: string };

export type NativeDialogProps = AccessibleNameProps & {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  role?: 'dialog' | 'alertdialog';
  'aria-describedby'?: string;
  /** Additional classes for the <dialog> flex viewport container (e.g. alignment/padding). */
  containerClassName?: string;
  /** Classes applied to the inner animated panel wrapper. */
  panelClassName?: string;
  /** Custom framer-motion variants for the inner panel. Defaults to modalVariants. */
  panelVariants?: Variants;
  /** Whether to animate entry/exit with framer-motion. Defaults to true. */
  animate?: boolean;
  /** Whether clicking the backdrop outside the inner panel closes the dialog. Defaults to true. */
  closeOnBackdropClick?: boolean;
  /** Optional ref to forward to the underlying <dialog> element. */
  dialogRef?: React.RefObject<HTMLDialogElement | null>;
};

/**
 * Shared accessible modal wrapper built on the native HTML <dialog> element
 * and showModal(). Delegates top-layer stacking, background inertness, and
 * keyboard focus containment to the browser while coordinating React state,
 * Escape (cancel event) handling, backdrop clicks, focus restoration, and
 * framer-motion exit animations.
 */
const NativeDialog: React.FC<NativeDialogProps> = ({
  isOpen,
  onClose,
  children,
  role = 'dialog',
  'aria-labelledby': ariaLabelledBy,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  containerClassName = 'items-center justify-center p-4',
  panelClassName = '',
  panelVariants = modalVariants,
  animate = true,
  closeOnBackdropClick = true,
  dialogRef: externalDialogRef,
}) => {
  const internalDialogRef = useRef<HTMLDialogElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const pointerDownTargetRef = useRef<EventTarget | null>(null);
  const onCloseRef = useRef(onClose);
  const isOpenRef = useRef(isOpen);

  onCloseRef.current = onClose;
  isOpenRef.current = isOpen;

  // Keep <dialog> mounted during framer-motion exit transitions so dialog.close()
  // is deferred until the exit animation completes.
  const [shouldRender, setShouldRender] = useState(isOpen);

  useLockBodyScroll(isOpen);

  const setRefs = useCallback(
    (node: HTMLDialogElement | null) => {
      internalDialogRef.current = node;
      if (externalDialogRef) {
        externalDialogRef.current = node;
      }
    },
    [externalDialogRef]
  );

  const restoreFocus = useCallback(() => {
    const previous = previousActiveElementRef.current;
    previousActiveElementRef.current = null;
    if (previous && previous.isConnected && document.activeElement !== previous) {
      try {
        previous.focus();
      } catch {
        // Ignore if previously focused element is no longer focusable.
      }
    }
  }, []);

  const closeDialogElement = useCallback(() => {
    const dialog = internalDialogRef.current;
    if (dialog && dialog.open) {
      dialog.close();
    }
    restoreFocus();
  }, [restoreFocus]);

  // Ensure <dialog> mounts immediately when isOpen flips to true.
  if (isOpen && !shouldRender) {
    setShouldRender(true);
  }

  // Sync native showModal() / close() with React isOpen state.
  useLayoutEffect(() => {
    const dialog = internalDialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        previousActiveElementRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      }
    } else if (!animate) {
      closeDialogElement();
      setShouldRender(false);
    }
  }, [isOpen, animate, shouldRender, closeDialogElement]);

  // Intercept native Escape `cancel` event so React state remains the single source of truth.
  useEffect(() => {
    const dialog = internalDialogRef.current;
    if (!dialog || !shouldRender) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };

    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [shouldRender]);

  // Ensure dialog is closed and focus is restored if the component unmounts while open.
  useEffect(() => {
    return () => {
      const dialog = internalDialogRef.current;
      if (dialog && dialog.open) {
        dialog.close();
      }
      restoreFocus();
    };
  }, [restoreFocus]);

  const handleExitComplete = useCallback(() => {
    if (!isOpenRef.current) {
      closeDialogElement();
      setShouldRender(false);
    }
  }, [closeDialogElement]);

  const handleMouseDown = (event: React.MouseEvent<HTMLDialogElement>) => {
    pointerDownTargetRef.current = event.target;
  };

  const handleClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    const pointerDownTarget = pointerDownTargetRef.current;
    pointerDownTargetRef.current = null;

    if (!closeOnBackdropClick) return;
    if (event.target !== internalDialogRef.current) return;
    // If a mousedown occurred, require it to also have started on the backdrop
    // (prevents closing when dragging text selection from inside the modal out to the backdrop).
    if (pointerDownTarget !== null && pointerDownTarget !== internalDialogRef.current) return;

    onCloseRef.current();
  };

  if (!shouldRender) return null;

  return (
    <dialog
      ref={setRefs}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      className={`native-dialog fixed inset-0 open:flex ${containerClassName}`}
    >
      {animate ? (
        <AnimatePresence onExitComplete={handleExitComplete}>
          {isOpen && (
            <motion.div
              key="native-dialog-panel"
              variants={panelVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className={`relative ${panelClassName}`}
            >
              {children}
            </motion.div>
          )}
        </AnimatePresence>
      ) : (
        isOpen && <div className={`relative ${panelClassName}`}>{children}</div>
      )}
    </dialog>
  );
};

export default NativeDialog;
