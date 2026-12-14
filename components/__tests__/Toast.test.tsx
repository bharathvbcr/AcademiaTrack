import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Toast from '../Toast';
import { Toast as ToastData } from '../../hooks/useToast';

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders an action button, invokes onClick once, and immediately dismisses', () => {
    const onRemove = vi.fn();
    const onUndo = vi.fn();
    const toast: ToastData = {
      id: 'toast-1',
      type: 'success',
      message: 'Deleted 2 applications.',
      duration: 5000,
      action: { label: 'Undo', onClick: onUndo },
    };

    render(<Toast toast={toast} onRemove={onRemove} />);

    const undoButton = screen.getByRole('button', { name: 'Undo' });
    fireEvent.click(undoButton);
    fireEvent.click(undoButton);

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('toast-1');
  });

  it('does not render an action button when toast.action is omitted', () => {
    const onRemove = vi.fn();
    const toast: ToastData = {
      id: 'toast-2',
      type: 'info',
      message: 'Saved changes.',
      duration: 5000,
    };

    render(<Toast toast={toast} onRemove={onRemove} />);

    expect(screen.getByText('Saved changes.')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('pauses the auto-dismiss timer on hover and resumes with remaining time', () => {
    const onRemove = vi.fn();
    const toast: ToastData = {
      id: 'toast-3',
      type: 'success',
      message: 'Updated 3 applications.',
      duration: 5000,
      action: { label: 'Undo', onClick: vi.fn() },
    };

    render(<Toast toast={toast} onRemove={onRemove} />);
    const alert = screen.getByRole('alert');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.mouseEnter(alert);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.mouseLeave(alert);
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(onRemove).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRemove).toHaveBeenCalledWith('toast-3');
  });

  it('pauses the auto-dismiss timer on focus and keeps it paused when moving focus inside the toast', () => {
    const onRemove = vi.fn();
    const toast: ToastData = {
      id: 'toast-4',
      type: 'success',
      message: 'Deleted 1 application.',
      duration: 4000,
      action: { label: 'Undo', onClick: vi.fn() },
    };

    render(<Toast toast={toast} onRemove={onRemove} />);
    const undoButton = screen.getByRole('button', { name: 'Undo' });
    const closeButton = screen.getByRole('button', { name: /Dismiss success notification/i });

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    fireEvent.focus(undoButton);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onRemove).not.toHaveBeenCalled();

    // Moving focus from Undo button to Close button inside the same toast keeps it paused
    fireEvent.blur(undoButton, { relatedTarget: closeButton });
    fireEvent.focus(closeButton);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onRemove).not.toHaveBeenCalled();

    // Blurring outside the toast resumes with the remaining 2500ms
    fireEvent.blur(closeButton, { relatedTarget: document.body });
    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(onRemove).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRemove).toHaveBeenCalledWith('toast-4');
  });

  it('does not auto-dismiss when duration is 0', () => {
    const onRemove = vi.fn();
    const toast: ToastData = {
      id: 'toast-5',
      type: 'warning',
      message: 'Persistent warning.',
      duration: 0,
    };

    render(<Toast toast={toast} onRemove={onRemove} />);
    const alert = screen.getByRole('alert');

    act(() => {
      vi.advanceTimersByTime(60000);
    });
    fireEvent.mouseEnter(alert);
    fireEvent.mouseLeave(alert);
    act(() => {
      vi.advanceTimersByTime(60000);
    });

    expect(onRemove).not.toHaveBeenCalled();
  });
});
