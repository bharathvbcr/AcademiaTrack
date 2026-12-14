import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ModalShell, { ModalHeader } from '../ModalShell';

describe('ModalShell', () => {
  beforeEach(() => {
    document.body.style.overflow = '';
  });

  it('does not render children when closed', () => {
    render(
      <ModalShell isOpen={false} onClose={vi.fn()} animated={false}>
        <div>Hidden content</div>
      </ModalShell>
    );
    expect(screen.queryByText('Hidden content')).not.toBeInTheDocument();
  });

  it('locks body scroll while open and restores it on close', () => {
    const { rerender } = render(
      <ModalShell isOpen={true} onClose={vi.fn()} animated={false}>
        <div>Scroll locked</div>
      </ModalShell>
    );
    expect(document.body.style.overflow).toBe('hidden');

    rerender(
      <ModalShell isOpen={false} onClose={vi.fn()} animated={false}>
        <div>Scroll locked</div>
      </ModalShell>
    );
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('dismisses only the topmost modal on Escape when modals are nested', () => {
    const onCloseParent = vi.fn();
    const onCloseChild = vi.fn();

    render(
      <>
        <ModalShell isOpen={true} onClose={onCloseParent} animated={false}>
          <div>Parent modal</div>
        </ModalShell>
        <ModalShell isOpen={true} onClose={onCloseChild} zIndex="z-[60]" animated={false}>
          <div>Child confirmation</div>
        </ModalShell>
      </>
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onCloseChild).toHaveBeenCalledTimes(1);
    expect(onCloseParent).not.toHaveBeenCalled();
  });

  it('dismisses on backdrop click by default and does not dismiss on panel click', () => {
    const onClose = vi.fn();
    const { container } = render(
      <ModalShell isOpen={true} onClose={onClose} animated={false}>
        <button type="button">Inside panel</button>
      </ModalShell>
    );

    fireEvent.click(screen.getByText('Inside panel'));
    expect(onClose).not.toHaveBeenCalled();

    const backdrop = container.querySelector('.liquid-glass-modal');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not dismiss on backdrop click when closeOnBackdropClick is false', () => {
    const onClose = vi.fn();
    const { container } = render(
      <ModalShell isOpen={true} onClose={onClose} animated={false} closeOnBackdropClick={false}>
        <div>Static modal</div>
      </ModalShell>
    );

    const backdrop = container.querySelector('.liquid-glass-modal');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('forwards containerRef and passes ARIA attributes through to the dialog container', () => {
    const containerRef = React.createRef<HTMLDivElement>();

    render(
      <ModalShell
        isOpen={true}
        onClose={vi.fn()}
        animated={false}
        containerRef={containerRef}
        zIndex="z-[60]"
        role="dialog"
        ariaModal="true"
        ariaLabelledBy="dialog-title"
        ariaDescribedBy="dialog-desc"
      >
        <h2 id="dialog-title">Dialog Title</h2>
        <p id="dialog-desc">Dialog Description</p>
      </ModalShell>
    );

    const dialog = screen.getByRole('dialog');
    expect(containerRef.current).toBe(dialog);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'dialog-title');
    expect(dialog).toHaveAttribute('aria-describedby', 'dialog-desc');
    expect(dialog.className).toContain('z-[60]');
  });

  it('renders in animated mode and supports backdrop dismissal', () => {
    const onClose = vi.fn();
    const { container } = render(
      <ModalShell isOpen={true} onClose={onClose} role="dialog" ariaModal="true">
        <div>Animated content</div>
      </ModalShell>
    );

    expect(screen.getByText('Animated content')).toBeInTheDocument();
    const backdrop = container.querySelector('.liquid-glass-modal');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ModalHeader', () => {
  it('renders title, subtitle, actions, and wires the close button', () => {
    const onClose = vi.fn();
    const onAction = vi.fn();

    render(
      <ModalHeader
        title="Kanban Configuration"
        subtitle="Customize columns"
        onClose={onClose}
        closeLabel="Close Kanban modal"
        actions={
          <button type="button" onClick={onAction}>
            Logs
          </button>
        }
      />
    );

    expect(screen.getByText('Kanban Configuration')).toBeInTheDocument();
    expect(screen.getByText('Customize columns')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Logs'));
    expect(onAction).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close Kanban modal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
