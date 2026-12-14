import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ImportWizardModal from '../ImportWizardModal';
import { ensureApplicationDefaults } from '../../utils/applicationDefaults';
import { Application, ApplicationStatus, ProgramType } from '../../types';

const existingMit = ensureApplicationDefaults({
  id: 'mit-1',
  universityName: 'MIT',
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  status: ApplicationStatus.InProgress,
} as Application);

describe('ImportWizardModal', () => {
  it('rejects macro-enabled .xlsm files with a clear security alert', async () => {
    render(
      <ImportWizardModal
        isOpen={true}
        onClose={vi.fn()}
        existingApplications={[]}
        onCommitImport={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('Select import file');
    const xlsmFile = new File(['fake'], 'macros.xlsm', {
      type: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    });

    fireEvent.change(fileInput, { target: { files: [xlsmFile] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(/macro-enabled/i);
  });

  it('imports CSV through column mapping and per-row duplicate resolution', async () => {
    const onCommitImport = vi.fn();
    const onClose = vi.fn();

    render(
      <ImportWizardModal
        isOpen={true}
        onClose={onClose}
        existingApplications={[existingMit]}
        onCommitImport={onCommitImport}
      />
    );

    const csvText = [
      'University Name,Program Name,Status',
      'MIT,Computer Science,Accepted',
      'Stanford University,Physics,Interview',
    ].join('\n');

    const csvFile = new File([csvText], 'tracker.csv', { type: 'text/csv' });
    Object.defineProperty(csvFile, 'text', { value: async () => csvText });

    fireEvent.change(screen.getByLabelText('Select import file'), {
      target: { files: [csvFile] },
    });

    // Step: Column Mapping
    await screen.findByText('Source Column');
    fireEvent.click(screen.getByRole('button', { name: /Preview Rows/i }));

    // Step: Review & Resolve — MIT should be flagged as duplicate
    const dupSelect = await screen.findByLabelText('Duplicate resolution for row 2');
    expect(dupSelect).toHaveValue('skip');

    // Change MIT duplicate resolution to Overwrite Existing
    fireEvent.change(dupSelect, { target: { value: 'overwrite' } });

    fireEvent.click(screen.getByRole('button', { name: /Import 1 New & Update 1/i }));

    expect(onCommitImport).toHaveBeenCalledTimes(1);
    const plan = onCommitImport.mock.calls[0][0];
    expect(plan.mode).toBe('merge');
    expect(plan.toInsert).toHaveLength(1);
    expect(plan.toInsert[0].universityName).toBe('Stanford University');
    expect(plan.toInsert[0].status).toBe(ApplicationStatus.Interview);
    expect(plan.toUpdate).toHaveLength(1);
    expect(plan.toUpdate[0].id).toBe('mit-1');
    expect(plan.toUpdate[0].status).toBe(ApplicationStatus.Accepted);
  });

  it('parses Portal URLs offline into editable drafts and shows skipped warnings', async () => {
    const onCommitImport = vi.fn();

    render(
      <ImportWizardModal
        isOpen={true}
        onClose={vi.fn()}
        existingApplications={[]}
        onCommitImport={onCommitImport}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Portal URLs/i }));

    const textarea = screen.getByLabelText(/Paste admissions portal URLs/i);
    fireEvent.change(textarea, {
      target: {
        value: 'https://apply.grad.stanford.edu/phd/computer-science\njavascript:alert(1)',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Parse URLs/i }));

    const uniInput = await screen.findByLabelText('Row 1 university name');
    expect(uniInput).toHaveValue('Stanford University');

    // Skipped row warning & Export Error Report button should be visible
    expect(screen.getByRole('button', { name: /Export Error Report/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Import 1 Application/i }));

    await waitFor(() => expect(onCommitImport).toHaveBeenCalledTimes(1));
    const plan = onCommitImport.mock.calls[0][0];
    expect(plan.toInsert[0].portalLink).toBe('https://apply.grad.stanford.edu/phd/computer-science');
    expect(plan.skippedCount).toBe(1);
  });
});
