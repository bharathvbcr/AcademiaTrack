import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Header from '../Header';
import { ProgramType } from '../../types';
import { ViewMode } from '../../hooks/useViewState';

vi.mock('../AdvancedSearchBar', () => ({
  default: () => <div data-testid="advanced-search-bar" />,
}));

vi.mock('../Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const renderHeader = (viewMode: ViewMode, onQuickCapture = vi.fn()) => {
  const onViewChange = vi.fn();

  render(
    <Header
      onAddNew={vi.fn()}
      onAddFaculty={vi.fn()}
      defaultProgramType={ProgramType.PhD}
      onSetDefaultProgramType={vi.fn()}
      onExport={vi.fn()}
      onImport={vi.fn()}
      viewMode={viewMode}
      onViewChange={onViewChange}
      onQuickCapture={onQuickCapture}
      applications={[]}
      onSearch={vi.fn()}
    />
  );

  return { onViewChange, onQuickCapture };
};

const renderStatefulHeader = (initialViewMode: ViewMode) => {
  const HeaderHarness = () => {
    const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);

    return (
      <>
        <Header
          onAddNew={vi.fn()}
          onAddFaculty={vi.fn()}
          defaultProgramType={ProgramType.PhD}
          onSetDefaultProgramType={vi.fn()}
          onExport={vi.fn()}
          onImport={vi.fn()}
          viewMode={viewMode}
          onViewChange={setViewMode}
          applications={[]}
          onSearch={vi.fn()}
        />
        <div data-testid="active-view">{viewMode}</div>
      </>
    );
  };

  render(<HeaderHarness />);
};

describe('Header view switching', () => {
  it('renders all view tabs always visible without requiring hover', () => {
    const { onViewChange } = renderHeader('faculty');

    expect(screen.getByRole('button', { name: 'List View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kanban Board' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Budget' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Faculty' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recommenders' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Kanban Board' }));
    fireEvent.click(screen.getByRole('button', { name: 'Budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Faculty' }));

    expect(onViewChange).toHaveBeenNthCalledWith(1, 'kanban');
    expect(onViewChange).toHaveBeenNthCalledWith(2, 'budget');
    expect(onViewChange).toHaveBeenNthCalledWith(3, 'faculty');
  });

  it('commits pointer tab presses cleanly without duplicate firing', () => {
    const { onViewChange } = renderHeader('list');

    const kanbanButton = screen.getByRole('button', { name: 'Kanban Board' });

    fireEvent.pointerDown(kanbanButton, { button: 0 });
    fireEvent.click(kanbanButton);

    expect(onViewChange).toHaveBeenCalledTimes(1);
    expect(onViewChange).toHaveBeenCalledWith('kanban');
  });

  it('updates aria-pressed across always-visible tabs when switching views', () => {
    renderStatefulHeader('faculty');

    expect(screen.getByRole('button', { name: 'Faculty' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Kanban Board' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Kanban Board' }));
    expect(screen.getByTestId('active-view')).toHaveTextContent('kanban');
    expect(screen.getByRole('button', { name: 'Kanban Board' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(screen.getByTestId('active-view')).toHaveTextContent('calendar');
    expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Recommenders' }));
    expect(screen.getByTestId('active-view')).toHaveTextContent('recommenders');
    expect(screen.getByRole('button', { name: 'Recommenders' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens Quick Capture in a non-overlapping click popover and submits text', () => {
    const onQuickCapture = vi.fn();
    renderHeader('list', onQuickCapture);

    const trigger = screen.getByRole('button', { name: 'Quick capture application' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const input = screen.getByLabelText('Quick capture input');
    fireEvent.change(input, { target: { value: 'ETH Zurich PhD CS' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onQuickCapture).toHaveBeenCalledWith('ETH Zurich PhD CS');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});
