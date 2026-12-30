import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ApplicationModal from '../ApplicationModal';
import { emptyApplication, getApplicationDraftKey } from '../../hooks/useApplicationForm';
import { Application, ProgramType } from '../../types';

vi.mock('../../hooks/useLockBodyScroll', () => ({
  useLockBodyScroll: vi.fn(),
}));

vi.mock('../../hooks/useFocusManagement', () => ({
  useFocusManagement: vi.fn(),
}));

vi.mock('../../hooks/useUniversityData', () => ({
  useUniversityData: () => ({
    universitySuggestions: [],
    setUniversitySuggestions: vi.fn(),
    showSuggestions: false,
    setShowSuggestions: vi.fn(),
    isSearching: false,
    searchUniversities: vi.fn(),
  }),
}));

vi.mock('../../utils/locationService', () => ({
  searchLocation: vi.fn().mockResolvedValue([]),
  getLocationTimezone: vi.fn().mockResolvedValue({}),
}));

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  ...emptyApplication,
  id: 'app-1',
  universityName: 'MIT',
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  ...overrides,
});

describe('ApplicationModal', () => {
  const mockOnClose = vi.fn();
  const mockOnSave = vi.fn();
  const mockOnDelete = vi.fn();
  const mockOnDuplicate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('closes immediately on Escape, backdrop click, close button, and Cancel when clean', () => {
    const { container } = render(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        applications={[]}
      />
    );

    const dialog = container.querySelector('dialog')!;
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel and close modal' }));

    expect(mockOnClose).toHaveBeenCalledTimes(4);
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument();
  });

  it('guards all dismiss paths when dirty and stacks Escape on ConfirmationModal', async () => {
    const { container } = render(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        applications={[]}
      />
    );

    const dialog = container.querySelector('dialog')!;
    const uniInput = screen.getByLabelText(/University Name/i);
    fireEvent.change(uniInput, { target: { value: 'Stanford University' } });

    // 1. Escape opens confirmation
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).not.toHaveBeenCalled();
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();

    // Pressing Escape again closes only ConfirmationModal
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument();
    });
    expect(mockOnClose).not.toHaveBeenCalled();

    // 2. Backdrop click opens confirmation
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument();
    });

    // 3. Header close button opens confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument();
    });

    // 4. Cancel button opens confirmation, and confirming discard clears draft & closes
    fireEvent.click(screen.getByRole('button', { name: 'Cancel and close modal' }));
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();
  });

  it('restores saved draft on reopen and lets user discard it in place', () => {
    const app = makeApp();
    window.sessionStorage.setItem(
      getApplicationDraftKey(app.id),
      JSON.stringify({ ...app, universityName: 'MIT (Edited Draft)' })
    );

    render(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        applicationToEdit={app}
        applications={[app]}
      />
    );

    expect(screen.getByText(/Restored unsaved draft/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/University Name/i)).toHaveValue('MIT (Edited Draft)');

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));

    expect(screen.queryByText(/Restored unsaved draft/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/University Name/i)).toHaveValue('MIT');
    expect(window.sessionStorage.getItem(getApplicationDraftKey(app.id))).toBeNull();
  });

  it('validates HTML5 required fields on Cmd/Ctrl+Enter before saving and clears draft on valid submit', () => {
    render(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        applications={[]}
      />
    );

    // universityName is required and currently empty -> Cmd+Enter must NOT save
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(mockOnSave).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();

    // Fill universityName and select ProgramType.Other without customProgramType -> still invalid
    fireEvent.change(screen.getByLabelText(/University Name/i), {
      target: { value: 'Carnegie Mellon University' },
    });
    fireEvent.change(screen.getByLabelText(/Program Type/i), {
      target: { value: ProgramType.Other },
    });

    fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
    expect(mockOnSave).not.toHaveBeenCalled();

    // Fill required customProgramType -> now valid, Cmd+Enter submits and clears draft
    fireEvent.change(screen.getByLabelText(/Custom Program Type/i), {
      target: { value: 'MD/PhD' },
    });
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Enter', metaKey: true });

    expect(mockOnSave).toHaveBeenCalledTimes(1);
    expect(mockOnSave).toHaveBeenCalledWith(
      expect.objectContaining({
        universityName: 'Carnegie Mellon University',
        programType: ProgramType.Other,
        customProgramType: 'MD/PhD',
      })
    );
    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(getApplicationDraftKey())).toBeNull();
  });

  it('invokes onDuplicate on Cmd/Ctrl+Shift+D only when editing an existing application', () => {
    const app = makeApp();
    const { rerender } = render(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        onDelete={mockOnDelete}
        onDuplicate={mockOnDuplicate}
        applications={[app]}
      />
    );

    // New application mode: shortcut should not invoke onDuplicate
    fireEvent.keyDown(window, { key: 'D', ctrlKey: true, shiftKey: true });
    expect(mockOnDuplicate).not.toHaveBeenCalled();

    // Edit application mode: shortcut invokes onDuplicate with application id
    rerender(
      <ApplicationModal
        isOpen={true}
        onClose={mockOnClose}
        onSave={mockOnSave}
        onDelete={mockOnDelete}
        onDuplicate={mockOnDuplicate}
        applicationToEdit={app}
        applications={[app]}
      />
    );

    fireEvent.keyDown(window, { key: 'D', metaKey: true, shiftKey: true });
    expect(mockOnDuplicate).toHaveBeenCalledTimes(1);
    expect(mockOnDuplicate).toHaveBeenCalledWith('app-1');
  });
});
