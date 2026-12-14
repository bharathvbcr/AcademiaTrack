import { render, screen, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SortControls from '../SortControls';

describe('SortControls', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates the input immediately and debounces onSearchChange across rapid typing', () => {
    const onSearchChange = vi.fn();

    render(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        searchQuery=""
        onSearchChange={onSearchChange}
      />
    );

    const input = screen.getByLabelText('Filter applications in list') as HTMLInputElement;

    // Should not call onSearchChange on mount
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onSearchChange).not.toHaveBeenCalled();

    // Rapid typing updates input immediately without triggering parent filter yet
    fireEvent.change(input, { target: { value: 's' } });
    expect(input.value).toBe('s');
    act(() => {
      vi.advanceTimersByTime(50);
    });

    fireEvent.change(input, { target: { value: 'st' } });
    expect(input.value).toBe('st');
    act(() => {
      vi.advanceTimersByTime(50);
    });

    fireEvent.change(input, { target: { value: 'stanford' } });
    expect(input.value).toBe('stanford');
    expect(onSearchChange).not.toHaveBeenCalled();

    // After the 150ms debounce window, fires once with the latest value
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith('stanford');
  });

  it('syncs local input value when searchQuery prop changes externally', () => {
    const onSearchChange = vi.fn();

    const { rerender } = render(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        searchQuery="mit"
        onSearchChange={onSearchChange}
      />
    );

    const input = screen.getByLabelText('Filter applications in list') as HTMLInputElement;
    expect(input.value).toBe('mit');

    rerender(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        searchQuery=""
        onSearchChange={onSearchChange}
      />
    );

    expect(input.value).toBe('');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onSearchChange).not.toHaveBeenCalled();
  });
});
