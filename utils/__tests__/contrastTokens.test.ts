import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WCAG_AA_NORMAL_TEXT = 4.5;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): Rgb {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

function parseRgbaOver(rgba: string, backdropHex: string): Rgb {
  const match = rgba.match(
    /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i
  );
  if (!match) {
    throw new Error(`Expected rgba() color, got "${rgba}"`);
  }
  const fg: Rgb = {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
  };
  const alpha = Number(match[4]);
  return compositeOver(fg, alpha, parseHex(backdropHex));
}

function linearizeChannel(channel8Bit: number): number {
  const sRGB = channel8Bit / 255;
  return sRGB <= 0.04045 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: Rgb): number {
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseCssCustomProperties(source: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const regex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

describe('WCAG 2.2 semantic contrast tokens', () => {
  const indexCss = fs.readFileSync(path.join(REPO_ROOT, 'index.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

  const themeMatch = indexCss.match(/@theme\s*\{([\s\S]*?)\}/);
  const rootMatch = indexHtml.match(/:root\s*\{([\s\S]*?)\}/);

  const themeTokens = parseCssCustomProperties(themeMatch?.[1] ?? '');
  const rootTokens = parseCssCustomProperties(rootMatch?.[1] ?? '');

  it('defines Tailwind v4 @theme tokens in index.css synchronized with :root in index.html', () => {
    expect(themeMatch).not.toBeNull();
    expect(rootMatch).not.toBeNull();

    expect(themeTokens['--color-accent-fill']).toBe('#dc2626');
    expect(themeTokens['--color-accent-fill-hover']).toBe('#b91c1c');
    expect(themeTokens['--color-accent-text']).toBe('#f87171');
    expect(themeTokens['--color-text-secondary']).toBe('#a1a1aa');
    expect(themeTokens['--color-text-muted']).toBe('#94949e');

    expect(rootTokens['--accent-primary']).toBe(themeTokens['--color-accent-fill']);
    expect(rootTokens['--accent-hover']).toBe(themeTokens['--color-accent-fill-hover']);
    expect(rootTokens['--accent-text']).toBe(themeTokens['--color-accent-text']);
    expect(rootTokens['--text-secondary']).toBe(themeTokens['--color-text-secondary']);
    expect(rootTokens['--text-muted']).toBe(themeTokens['--color-text-muted']);
  });

  it('ensures every semantic foreground and background pair meets WCAG 2.2 AA (4.5:1)', () => {
    const surfaces: Array<{ name: string; rgb: Rgb }> = [
      { name: '--bg-base (#09090b)', rgb: parseHex(rootTokens['--bg-base']) },
      { name: '--bg-card (#18181b)', rgb: parseHex(rootTokens['--bg-card']) },
      { name: '--bg-card-hover (#27272a)', rgb: parseHex(rootTokens['--bg-card-hover']) },
    ];

    const darkSurfaceTextTokens: Array<{ name: string; rgb: Rgb }> = [
      { name: '--text-primary', rgb: parseHex(rootTokens['--text-primary']) },
      { name: '--color-text-secondary', rgb: parseHex(themeTokens['--color-text-secondary']) },
      { name: '--color-text-muted', rgb: parseHex(themeTokens['--color-text-muted']) },
      { name: '--color-accent-text', rgb: parseHex(themeTokens['--color-accent-text']) },
    ];

    for (const fg of darkSurfaceTextTokens) {
      for (const bg of surfaces) {
        const ratio = contrastRatio(fg.rgb, bg.rgb);
        expect(
          ratio,
          `${fg.name} on ${bg.name} has contrast ${ratio.toFixed(2)}:1 (< ${WCAG_AA_NORMAL_TEXT}:1)`
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT);
      }
    }

    // Accent text on subtle accent surface over card background
    const subtleOnCard = parseRgbaOver(rootTokens['--accent-subtle'], rootTokens['--bg-card']);
    const accentOnSubtleRatio = contrastRatio(
      parseHex(themeTokens['--color-accent-text']),
      subtleOnCard
    );
    expect(
      accentOnSubtleRatio,
      `--color-accent-text on --accent-subtle over --bg-card has contrast ${accentOnSubtleRatio.toFixed(2)}:1`
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT);

    // White text on solid accent fills (buttons, badges)
    const white = parseHex('#ffffff');
    const whiteOnFill = contrastRatio(white, parseHex(themeTokens['--color-accent-fill']));
    const whiteOnFillHover = contrastRatio(white, parseHex(themeTokens['--color-accent-fill-hover']));
    expect(
      whiteOnFill,
      `#ffffff on --color-accent-fill has contrast ${whiteOnFill.toFixed(2)}:1`
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT);
    expect(
      whiteOnFillHover,
      `#ffffff on --color-accent-fill-hover has contrast ${whiteOnFillHover.toFixed(2)}:1`
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT);
  });

  it('prevents regressions to banned low-contrast utility classes in components/', () => {
    const componentsDir = path.join(REPO_ROOT, 'components');
    const bannedPatterns = [
      /text-\[#dc2626\]/,
      /text-\[#71717a\]/,
      /text-\[#a1a1aa\]\/(?:50|60|70)\b/,
      /bg-red-500\s+text-white/,
    ];

    const violations: string[] = [];
    const entries = fs.readdirSync(componentsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || (!entry.name.endsWith('.tsx') && !entry.name.endsWith('.ts'))) {
        continue;
      }
      const content = fs.readFileSync(path.join(componentsDir, entry.name), 'utf8');
      for (const pattern of bannedPatterns) {
        if (pattern.test(content)) {
          violations.push(`${entry.name} matched ${pattern}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
