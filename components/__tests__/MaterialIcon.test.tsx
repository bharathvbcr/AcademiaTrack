import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MaterialIcon } from '../ApplicationFormUI';

describe('MaterialIcon', () => {
    it('defaults aria-hidden to "true" when omitted', () => {
        const { container } = render(<MaterialIcon name="view_kanban" className="text-lg" />);
        const icon = container.querySelector('span');
        expect(icon).not.toBeNull();
        expect(icon).toHaveAttribute('aria-hidden', 'true');
        expect(icon).toHaveClass('material-symbols-outlined', 'text-lg');
        expect(icon).toHaveTextContent('view_kanban');
    });

    it('renders aria-hidden="false" when explicitly passed false', () => {
        const { container } = render(<MaterialIcon name="info" aria-hidden={false} />);
        const icon = container.querySelector('span');
        expect(icon).not.toBeNull();
        expect(icon).toHaveAttribute('aria-hidden', 'false');
    });

    it('preserves explicit string aria-hidden values', () => {
        const { container } = render(<MaterialIcon name="warning" aria-hidden="false" />);
        const icon = container.querySelector('span');
        expect(icon).not.toBeNull();
        expect(icon).toHaveAttribute('aria-hidden', 'false');
    });
});
