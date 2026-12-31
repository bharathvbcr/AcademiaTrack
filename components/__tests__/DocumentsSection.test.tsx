import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import DocumentsSection from '../DocumentsSection';
import { Input, Select, TextArea } from '../ApplicationFormUI';
import { DOCUMENT_LABELS } from '../../constants';
import { emptyApplication } from '../../hooks/useApplicationForm';
import { Application } from '../../types';

describe('DocumentsSection', () => {
    const handleDocumentChange = vi.fn();
    const handleOpenFile = vi.fn();
    const handleRemoveFile = vi.fn();
    const handleAttachFile = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('associates every document label with its checkbox and keeps status select accessible names', () => {
        render(
            <DocumentsSection
                appData={emptyApplication}
                handleDocumentChange={handleDocumentChange}
                handleOpenFile={handleOpenFile}
                handleRemoveFile={handleRemoveFile}
                handleAttachFile={handleAttachFile}
            />
        );

        const entries = Object.entries(DOCUMENT_LABELS) as Array<[keyof Application['documents'], string]>;
        expect(entries).toHaveLength(7);

        for (const [docKey, labelText] of entries) {
            const checkbox = screen.getByRole('checkbox', { name: labelText });
            expect(checkbox).toHaveAttribute('id', `${docKey}-required`);

            const statusSelect = screen.getByRole('combobox', { name: `${labelText} status` });
            expect(statusSelect).toHaveAttribute('id', `${docKey}-status`);
        }
    });

    it('toggles handleDocumentChange when clicking a document label', () => {
        render(
            <DocumentsSection
                appData={emptyApplication}
                handleDocumentChange={handleDocumentChange}
                handleOpenFile={handleOpenFile}
                handleRemoveFile={handleRemoveFile}
                handleAttachFile={handleAttachFile}
            />
        );

        // Checked by default (cv.required === true)
        fireEvent.click(screen.getByText(DOCUMENT_LABELS.cv));
        expect(handleDocumentChange).toHaveBeenCalledWith('cv', 'required', false);

        // Unchecked by default (writingSample.required === false, status select disabled)
        fireEvent.click(screen.getByText(DOCUMENT_LABELS.writingSample));
        expect(handleDocumentChange).toHaveBeenCalledWith('writingSample', 'required', true);
    });
});

describe('ApplicationFormUI stable unique IDs', () => {
    it('generates unique IDs matching label htmlFor when multiple Input, Select, and TextArea share identical name props', () => {
        const { container } = render(
            <div>
                <Input label="First Name" name="status" error="First error" />
                <Input label="Second Name" name="status" error="Second error" />

                <Select label="Submission Status" name="status" error="Submission error">
                    <option value="draft">Draft</option>
                </Select>
                <Select label="Recommender Status" name="status" error="Recommender error">
                    <option value="pending">Pending</option>
                </Select>

                <TextArea label="Primary Notes" name="notes" error="Primary notes error" />
                <TextArea label="Secondary Notes" name="notes" error="Secondary notes error" />
            </div>
        );

        const controls = [
            screen.getByLabelText('First Name'),
            screen.getByLabelText('Second Name'),
            screen.getByLabelText('Submission Status'),
            screen.getByLabelText('Recommender Status'),
            screen.getByLabelText('Primary Notes'),
            screen.getByLabelText('Secondary Notes'),
        ];

        const ids = controls.map(el => el.getAttribute('id'));
        expect(ids.every(id => typeof id === 'string' && id.length > 0)).toBe(true);
        expect(new Set(ids).size).toBe(controls.length);

        const labels = Array.from(container.querySelectorAll('label'));
        expect(labels).toHaveLength(controls.length);
        labels.forEach((label, idx) => {
            expect(label.getAttribute('for')).toBe(ids[idx]);
        });

        // Verify error descriptions are uniquely wired
        const errorIds = controls.map(el => el.getAttribute('aria-describedby'));
        expect(new Set(errorIds).size).toBe(controls.length);
        controls.forEach((control, idx) => {
            expect(errorIds[idx]).toBe(`${ids[idx]}-error`);
            expect(document.getElementById(errorIds[idx]!)).toBeInTheDocument();
        });
    });

    it('preserves explicit caller id props on Input, Select, and TextArea', () => {
        render(
            <div>
                <Input id="custom-input-id" label="Custom Input" name="shared" error="Input err" />
                <Select id="custom-select-id" label="Custom Select" name="shared" error="Select err">
                    <option value="a">A</option>
                </Select>
                <TextArea id="custom-textarea-id" label="Custom TextArea" name="shared" error="Area err" />
            </div>
        );

        const input = screen.getByLabelText('Custom Input');
        expect(input).toHaveAttribute('id', 'custom-input-id');
        expect(input).toHaveAttribute('aria-describedby', 'custom-input-id-error');

        const select = screen.getByLabelText('Custom Select');
        expect(select).toHaveAttribute('id', 'custom-select-id');
        expect(select).toHaveAttribute('aria-labelledby', 'label-custom-select-id');
        expect(select).toHaveAttribute('aria-describedby', 'custom-select-id-error');

        const textarea = screen.getByLabelText('Custom TextArea');
        expect(textarea).toHaveAttribute('id', 'custom-textarea-id');
        expect(textarea).toHaveAttribute('aria-describedby', 'custom-textarea-id-error');
    });
});
