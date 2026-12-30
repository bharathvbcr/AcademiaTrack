import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Tooltip from '../Tooltip';

afterEach(() => {
  vi.useRealTimers();
});

describe('Tooltip accessibility and hover behavior', () => {
  it('renders role="tooltip" and merges aria-describedby on the trigger element', () => {
    render(
      <Tooltip content="Helpful tooltip">
        <button type="button" aria-describedby="existing-helper">
          Action
        </button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Action' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-describedby', 'existing-helper');

    fireEvent.focus(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Helpful tooltip');
    expect(tooltip).toHaveAttribute('id');

    const tooltipId = tooltip.getAttribute('id')!;
    expect(trigger.getAttribute('aria-describedby')).toBe(`existing-helper ${tooltipId}`);

    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-describedby', 'existing-helper');
  });

  it('falls back safely when children is not a single cloneable element', () => {
    render(
      <>
        <Tooltip content="Plain text tip">Plain trigger</Tooltip>
        <Tooltip content="Fragment tip">
          <>
            <span>Part A</span>
            <span>Part B</span>
          </>
        </Tooltip>
      </>
    );

    const plainTrigger = screen.getByText('Plain trigger');
    fireEvent.mouseEnter(plainTrigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Plain text tip');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    const fragmentTrigger = screen.getByText('Part A');
    fireEvent.mouseEnter(fragmentTrigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Fragment tip');
  });

  it('stays open while hovering across the gap onto the tooltip and omits pointer-events-none', () => {
    vi.useFakeTimers();

    render(
      <Tooltip content="Hoverable tooltip">
        <button type="button">Hover target</button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Hover target' });
    fireEvent.mouseEnter(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.className).not.toContain('pointer-events-none');

    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.mouseEnter(tooltip);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.mouseLeave(tooltip);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('dismisses on Escape without moving keyboard focus off the trigger', () => {
    render(
      <Tooltip content="Dismissible tooltip">
        <button type="button">Focus target</button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Focus target' });
    act(() => {
      trigger.focus();
    });

    expect(trigger).toHaveFocus();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
