import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SortControls from '../SortControls';

describe('SortControls debounced search', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates input value immediately while debouncing onSearchChange dispatches', () => {
    vi.useFakeTimers();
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

    fireEvent.change(input, { target: { value: 's' } });
    expect(input.value).toBe('s');
    fireEvent.change(input, { target: { value: 'st' } });
    expect(input.value).toBe('st');
    fireEvent.change(input, { target: { value: 'stanford' } });
    expect(input.value).toBe('stanford');

    // Should not have dispatched yet before debounce window elapses
    expect(onSearchChange).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith('stanford');
  });

  it('syncs external searchQuery updates into the input', () => {
    vi.useFakeTimers();
    const onSearchChange = vi.fn();

    const { rerender } = render(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        searchQuery=""
        onSearchChange={onSearchChange}
      />
    );

    rerender(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        searchQuery="MIT"
        onSearchChange={onSearchChange}
      />
    );

    const input = screen.getByLabelText('Filter applications in list') as HTMLInputElement;
    expect(input.value).toBe('MIT');

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onSearchChange).not.toHaveBeenCalled();
  });
});
