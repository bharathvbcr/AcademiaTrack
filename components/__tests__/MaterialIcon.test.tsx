import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MaterialIcon } from '../ApplicationFormUI';
import { ICON_PATHS, isIconName, type IconName } from '../icons';

describe('MaterialIcon', () => {
  it('renders an inline 24x24 SVG with currentColor fill and bottom alignment', () => {
    const { container } = render(<MaterialIcon name="school" className="text-xl text-red-400" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.getAttribute('width')).toBe('1em');
    expect(svg?.getAttribute('height')).toBe('1em');
    expect(svg?.getAttribute('fill')).toBe('currentColor');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.style.verticalAlign).toBe('bottom');
    expect(svg?.className.baseVal).toContain('inline-block');
    expect(svg?.className.baseVal).toContain('text-xl');
    expect(svg?.className.baseVal).toContain('text-red-400');

    const path = svg?.querySelector('path');
    expect(path?.getAttribute('d')).toBe(ICON_PATHS.school);
  });

  it('forwards explicit aria-hidden values and respects block display class', () => {
    const { container } = render(
      <MaterialIcon name="compare" className="text-4xl mx-auto block" aria-hidden="false" />
    );
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('false');
    expect(svg?.className.baseVal).toContain('block');
    expect(svg?.className.baseVal).not.toContain('inline-block');
  });

  it('contains non-empty SVG paths for every registered icon', () => {
    const names = Object.keys(ICON_PATHS) as IconName[];
    expect(names.length).toBeGreaterThan(100);
    for (const name of names) {
      expect(isIconName(name)).toBe(true);
      expect(typeof ICON_PATHS[name]).toBe('string');
      expect(ICON_PATHS[name].length).toBeGreaterThan(10);
    }
    expect(isIconName('nonexistent_icon_xyz')).toBe(false);
  });
});
