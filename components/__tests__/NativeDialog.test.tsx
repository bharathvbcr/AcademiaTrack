import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import NativeDialog from '../NativeDialog';
import Tooltip from '../Tooltip';
import ConfirmationModal from '../ConfirmationModal';
import SettingsModal from '../SettingsModal';
import AdvancedFilterBuilder from '../AdvancedFilterBuilder';
import ApplicationModal from '../ApplicationModal';
import HelpModal from '../HelpModal';
import ComparisonModal from '../ComparisonModal';
import UniversityNameDialog from '../UniversityNameDialog';
import BulkOperationsModal from '../BulkOperationsModal';
import ColumnConfigModal from '../ColumnConfigModal';
import ExportConfigModal from '../ExportConfigModal';
import KanbanConfigModal from '../KanbanConfigModal';
import ViewPresetModal from '../ViewPresetModal';
import AutomationRulesModal from '../AutomationRulesModal';
import { CommandProvider } from '../../contexts/CommandContext';

describe('NativeDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens a native <dialog> via showModal() with an accessible name and closes on close', async () => {
    const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, 'close');
    const onClose = vi.fn();

    const { rerender } = render(
      <NativeDialog isOpen={true} onClose={onClose} aria-labelledby="dlg-title" animate={false}>
        <h2 id="dlg-title">Sample Dialog</h2>
        <button type="button">Action</button>
      </NativeDialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Sample Dialog' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('open');
    expect(showModalSpy).toHaveBeenCalledTimes(1);

    rerender(
      <NativeDialog isOpen={false} onClose={onClose} aria-labelledby="dlg-title" animate={false}>
        <h2 id="dlg-title">Sample Dialog</h2>
        <button type="button">Action</button>
      </NativeDialog>
    );

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    showModalSpy.mockRestore();
    closeSpy.mockRestore();
  });

  it('intercepts native cancel event on Escape and closes only the topmost stacked dialog', () => {
    const onCloseBottom = vi.fn();
    const onCloseTop = vi.fn();

    render(
      <>
        <NativeDialog isOpen={true} onClose={onCloseBottom} aria-label="Bottom Modal" animate={false}>
          <button type="button">Bottom Button</button>
        </NativeDialog>
        <NativeDialog isOpen={true} onClose={onCloseTop} role="alertdialog" aria-label="Top Confirmation" animate={false}>
          <button type="button">Confirm</button>
        </NativeDialog>
      </>
    );

    const topDialog = screen.getByRole('alertdialog', { name: 'Top Confirmation' });
    expect(topDialog.tagName).toBe('DIALOG');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onCloseTop).toHaveBeenCalledTimes(1);
    expect(onCloseBottom).not.toHaveBeenCalled();
  });

  it('restores focus to the trigger element when closed', async () => {
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Modal
          </button>
          <NativeDialog isOpen={open} onClose={() => setOpen(false)} aria-label="Focus Test" animate={false}>
            <button type="button" onClick={() => setOpen(false)}>
              Inside Close
            </button>
          </NativeDialog>
        </div>
      );
    };

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Modal' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    const closeBtn = screen.getByRole('button', { name: 'Inside Close' });
    closeBtn.focus();
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(closeBtn, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('closes on backdrop click but ignores clicks inside the panel or drags out of the panel', () => {
    const onClose = vi.fn();

    render(
      <NativeDialog isOpen={true} onClose={onClose} aria-label="Backdrop Test" animate={false}>
        <button type="button">Inside Button</button>
      </NativeDialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Backdrop Test' });
    const insideButton = screen.getByRole('button', { name: 'Inside Button' });

    // Click inside panel should not close
    fireEvent.mouseDown(insideButton);
    fireEvent.click(insideButton);
    expect(onClose).not.toHaveBeenCalled();

    // Pointer down inside panel and click landing on backdrop should not close
    fireEvent.mouseDown(insideButton);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    // Direct click on backdrop closes
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('portals Tooltip inside an open <dialog> instead of document.body', () => {
    render(
      <NativeDialog isOpen={true} onClose={vi.fn()} aria-label="Tooltip Host" animate={false}>
        <Tooltip content="Close tooltip">
          <button type="button">Close</button>
        </Tooltip>
      </NativeDialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Tooltip Host' });
    const closeButton = screen.getByRole('button', { name: 'Close' });

    fireEvent.focus(closeButton);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Close tooltip');
    expect(dialog.contains(tooltip)).toBe(true);
  });
});

describe('Migrated modal dialogs accessibility', () => {
  it('ConfirmationModal renders native <dialog> with role="alertdialog" and accessible name', () => {
    render(
      <ConfirmationModal
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        title="Delete item?"
        message="This cannot be undone."
      />
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Delete item?' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');
  });

  it('AdvancedFilterBuilder Save Filter dialog has no aria-hidden ancestor and closes on Escape', async () => {
    render(
      <AdvancedFilterBuilder
        filter={{ id: 'root', operator: 'AND', conditions: [] }}
        onFilterChange={vi.fn()}
        onSave={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Save Filter/i }));

    const dialog = screen.getByRole('dialog', { name: 'Save Filter' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.closest('[aria-hidden="true"]')).toBeNull();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Save Filter' })).not.toBeInTheDocument();
    });
  });

  it('SettingsModal renders native <dialog> and portals Close button tooltip inside <dialog>', () => {
    render(
      <CommandProvider>
        <SettingsModal isOpen={true} onClose={vi.fn()} />
      </CommandProvider>
    );

    const settingsDialog = screen.getByRole('dialog', { name: 'Settings', hidden: true });
    expect(settingsDialog.tagName).toBe('DIALOG');
    const settingsCloseBtn = screen.getByLabelText('Close settings modal');
    fireEvent.focus(settingsCloseBtn);
    expect(settingsDialog.contains(screen.getByRole('tooltip', { hidden: true }))).toBe(true);
  });

  it('ApplicationModal renders native <dialog> and portals Close button tooltip inside <dialog>', () => {
    const { container } = render(
      <ApplicationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        applications={[]}
      />
    );

    const appDialog = container.querySelector('dialog');
    expect(appDialog).not.toBeNull();
    expect(appDialog).toHaveAttribute('open');
    expect(appDialog).toHaveAttribute('aria-labelledby', 'modal-title');
    expect(document.getElementById('modal-title')).toHaveTextContent('Add New Application');

    const appCloseBtn = screen.getByLabelText('Close modal');
    fireEvent.focus(appCloseBtn);
    expect(appDialog!.contains(screen.getByRole('tooltip', { hidden: true }))).toBe(true);
  });

  it('renders native named <dialog> across remaining migrated modals', () => {
    const cases: Array<{ name: string; element: React.ReactElement }> = [
      { name: 'Help & Documentation', element: <HelpModal isOpen={true} onClose={vi.fn()} /> },
      { name: 'Compare Applications', element: <ComparisonModal isOpen={true} onClose={vi.fn()} applications={[]} /> },
      {
        name: 'Rename university',
        element: (
          <UniversityNameDialog
            isOpen={true}
            currentName="MIT"
            programCount={2}
            onClose={vi.fn()}
            onSubmit={vi.fn()}
          />
        ),
      },
      {
        name: 'Bulk Operations',
        element: (
          <BulkOperationsModal
            isOpen={true}
            onClose={vi.fn()}
            selectedApplications={[]}
            onUpdate={vi.fn()}
          />
        ),
      },
      {
        name: 'Column Configuration',
        element: <ColumnConfigModal isOpen={true} onClose={vi.fn()} viewMode="list" />,
      },
      {
        name: 'Export Configuration',
        element: (
          <ExportConfigModal
            isOpen={true}
            onClose={vi.fn()}
            applications={[]}
            onExport={vi.fn()}
          />
        ),
      },
      {
        name: 'Kanban Status Configuration',
        element: <KanbanConfigModal isOpen={true} onClose={vi.fn()} />,
      },
      {
        name: 'View Presets',
        element: <ViewPresetModal isOpen={true} onClose={vi.fn()} viewMode="list" currentState={{}} />,
      },
      {
        name: 'Automation Rules',
        element: <AutomationRulesModal isOpen={true} onClose={vi.fn()} />,
      },
    ];

    for (const { name, element } of cases) {
      const { unmount } = render(element);
      const dialog = screen.getByRole('dialog', { name });
      expect(dialog.tagName).toBe('DIALOG');
      expect(dialog).toHaveAttribute('open');
      expect(dialog.closest('[aria-hidden="true"]')).toBeNull();
      unmount();
    }
  });
});
