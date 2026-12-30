import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Header from '../Header';
import { ProgramType } from '../../types';
import { ViewMode } from '../../hooks/useViewState';
import { createSampleApplications } from '../../utils/sampleApplications';

const sampleApps = createSampleApplications(ProgramType.PhD).slice(0, 1);

vi.mock('../AdvancedSearchBar', () => ({
  default: () => <div data-testid="advanced-search-bar" />,
}));

vi.mock('../Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const renderHeader = (
  viewMode: ViewMode,
  overrides: Partial<React.ComponentProps<typeof Header>> = {}
) => {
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
      applications={sampleApps}
      onSearch={vi.fn()}
      {...overrides}
    />
  );

  return { onViewChange };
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
          applications={sampleApps}
          onSearch={vi.fn()}
        />
        <div data-testid="active-view">{viewMode}</div>
      </>
    );
  };

  render(<HeaderHarness />);
};

describe('Header view switching', () => {
  it('calls exact view modes from hover-expanded groups', () => {
    const { onViewChange } = renderHeader('faculty');

    fireEvent.mouseEnter(screen.getByLabelText('Applications view group'));
    fireEvent.click(screen.getByRole('button', { name: 'Kanban Board' }));
    fireEvent.click(screen.getByRole('button', { name: 'Budget' }));

    fireEvent.mouseEnter(screen.getByLabelText('Resources view group'));
    fireEvent.click(screen.getByRole('button', { name: 'Faculty' }));

    expect(onViewChange).toHaveBeenNthCalledWith(1, 'kanban');
    expect(onViewChange).toHaveBeenNthCalledWith(2, 'budget');
    expect(onViewChange).toHaveBeenNthCalledWith(3, 'faculty');
  });

  it('commits pointer tab presses before hover re-renders can detach the button', () => {
    const { onViewChange } = renderHeader('list');

    const kanbanButton = screen.getByRole('button', { name: 'Kanban Board' });

    fireEvent.pointerDown(kanbanButton, { button: 0 });
    fireEvent.click(kanbanButton);

    expect(onViewChange).toHaveBeenCalledTimes(1);
    expect(onViewChange).toHaveBeenCalledWith('kanban');
  });

  it('restores collapsed hover animation while switching rendered active tabs', () => {
    renderStatefulHeader('faculty');

    expect(screen.getByRole('button', { name: 'Faculty' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Kanban Board' })).not.toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByLabelText('Applications view group'));
    fireEvent.click(screen.getByRole('button', { name: 'Kanban Board' }));

    expect(screen.getByTestId('active-view')).toHaveTextContent('kanban');
    expect(screen.getByRole('button', { name: 'Kanban Board' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.mouseEnter(screen.getByLabelText('Schedule view group'));
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));

    expect(screen.getByTestId('active-view')).toHaveTextContent('calendar');
    expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.mouseEnter(screen.getByLabelText('Resources view group'));
    fireEvent.click(screen.getByRole('button', { name: 'Recommenders' }));

    expect(screen.getByTestId('active-view')).toHaveTextContent('recommenders');
    expect(screen.getByRole('button', { name: 'Recommenders' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Header keyboard navigation and ARIA states', () => {
  it('exposes role="group" on view groups, expands on focus, and collapses on Escape with focus restoration', () => {
    renderHeader('faculty');

    expect(screen.getByRole('group', { name: 'Applications view group' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Schedule view group' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Resources view group' })).toBeInTheDocument();

    const scheduleToggle = screen.getByRole('button', { name: 'Schedule' });
    fireEvent.focus(scheduleToggle);

    const timelineButton = screen.getByRole('button', { name: 'Timeline' });
    expect(timelineButton).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calendar' })).toBeInTheDocument();
    expect(timelineButton).toHaveFocus();

    fireEvent.keyDown(timelineButton, { key: 'Escape' });

    expect(screen.queryByRole('button', { name: 'Timeline' })).not.toBeInTheDocument();
    const restoredScheduleToggle = screen.getByRole('button', { name: 'Schedule' });
    expect(restoredScheduleToggle).toHaveFocus();
  });

  it('focuses the last view button on reverse focus entry and collapses when focus leaves the group', () => {
    renderHeader('faculty');

    const scheduleGroup = screen.getByRole('group', { name: 'Schedule view group' });
    const scheduleToggle = screen.getByRole('button', { name: 'Schedule' });
    const facultyButton = screen.getByRole('button', { name: 'Faculty' });

    fireEvent.focus(scheduleToggle, { relatedTarget: facultyButton });

    const calendarButton = screen.getByRole('button', { name: 'Calendar' });
    expect(calendarButton).toHaveFocus();

    fireEvent.blur(scheduleGroup, { relatedTarget: facultyButton });
    expect(screen.queryByRole('button', { name: 'Calendar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeInTheDocument();
  });

  it('exposes desktop Quick Capture toggle, input label, tabIndex, and Escape dismissal', () => {
    renderHeader('list', { onQuickCapture: vi.fn() });

    const toggleButton = screen.getByRole('button', { name: 'Quick capture application' });
    const input = screen.getByRole('textbox', { name: 'Quick capture application' });

    expect(toggleButton.className).not.toContain('sm:hidden');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(toggleButton).toHaveAttribute('aria-controls', 'quick-capture-panel');
    expect(input).toHaveAttribute('tabindex', '-1');

    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('tabindex', '0');

    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAttribute('tabindex', '-1');

    const addNewButton = screen.getByRole('button', { name: /add new/i });
    fireEvent.mouseEnter(addNewButton.parentElement!);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAttribute('tabindex', '-1');
  });

  it('exposes ARIA states on More options and Export menus and dismisses on Escape with focus restoration', () => {
    renderHeader('list');

    const moreButton = screen.getByRole('button', { name: 'More options' });
    expect(moreButton).toHaveAttribute('type', 'button');
    expect(moreButton).toHaveAttribute('aria-expanded', 'false');
    expect(moreButton).toHaveAttribute('aria-haspopup', 'true');
    expect(moreButton).toHaveAttribute('aria-controls', 'more-options-menu');

    fireEvent.click(moreButton);
    expect(moreButton).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('more-options-menu')).toBeInTheDocument();

    const exportButton = screen.getByRole('button', { name: /export/i });
    expect(exportButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(exportButton);
    expect(exportButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'CSV' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(moreButton).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById('more-options-menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument();
    expect(moreButton).toHaveFocus();
  });
});
