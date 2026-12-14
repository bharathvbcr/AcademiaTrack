import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ApplicationList from '../ApplicationList';
import SortControls from '../SortControls';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';
import { Application } from '../../types';

const makeApp = (id: string, universityName: string): Application =>
  ensureApplicationDefaults({
    id,
    universityName,
    programName: 'PhD CS',
    applicationFee: 85,
    currency: 'EUR',
  } as Application);

describe('ApplicationList long-press and SortControls Select toggle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('enters selection mode on 500ms long-press and cancels when pointer moves >10px', () => {
    vi.useFakeTimers();
    const onEnterSelectionMode = vi.fn();
    const onToggleSelection = vi.fn();
    const onEdit = vi.fn();
    const apps = [makeApp('a1', 'ETH Zurich'), makeApp('a2', 'EPFL')];

    render(
      <ApplicationList
        applications={apps}
        onEdit={onEdit}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onDuplicate={vi.fn()}
        hasActiveFilter={false}
        isSelectionMode={false}
        selectedIds={new Set()}
        onEnterSelectionMode={onEnterSelectionMode}
        onToggleSelection={onToggleSelection}
      />
    );

    const card = screen.getByRole('button', { name: 'Application for ETH Zurich, PhD CS' });

    // Movement >10px cancels long-press
    fireEvent.pointerDown(card, { pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.pointerMove(card, { pointerType: 'touch', clientX: 30, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onEnterSelectionMode).not.toHaveBeenCalled();

    // Holding stationary for 500ms enters selection mode and selects the card
    fireEvent.pointerDown(card, { pointerType: 'touch', clientX: 50, clientY: 50 });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onEnterSelectionMode).toHaveBeenCalledTimes(1);
    expect(onToggleSelection).toHaveBeenCalledWith('a1');

    // Subsequent synthetic click is suppressed so it does not open the edit modal
    fireEvent.pointerUp(card);
    fireEvent.click(card);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('removes duplicate search input from SortControls and exposes Select mode button', () => {
    const onToggleSelectionMode = vi.fn();

    render(
      <SortControls
        sortConfig={{ key: 'deadline', direction: 'ascending' }}
        requestSort={vi.fn()}
        isSelectionMode={false}
        onToggleSelectionMode={onToggleSelectionMode}
      />
    );

    expect(screen.queryByPlaceholderText(/Filter list/i)).not.toBeInTheDocument();

    const selectBtn = screen.getByRole('button', { name: 'Select' });
    expect(selectBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(selectBtn);
    expect(onToggleSelectionMode).toHaveBeenCalledTimes(1);
  });
});
