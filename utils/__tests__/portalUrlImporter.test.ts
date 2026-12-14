import { describe, expect, it, vi } from 'vitest';
import { parsePortalUrls } from '../portalUrlImporter';
import { ProgramType } from '../../types';

describe('parsePortalUrls', () => {
  it('parses valid admissions portal URLs offline, matches university directory, and extracts program hints', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const result = await parsePortalUrls(`
      # My shortlist
      https://apply.grad.stanford.edu/phd/computer-science
      gradadmissions.mit.edu/programs/ms-data-science
      https://apply.grad.cornell.edu/eecs/
    `);

    // Must never make background network requests
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(result.skipped).toHaveLength(0);
    expect(result.drafts).toHaveLength(3);

    expect(result.drafts[0].application.universityName).toMatch(/Stanford/i);
    expect(result.drafts[0].application.programName).toBe('Computer Science');
    expect(result.drafts[0].application.programType).toBe(ProgramType.PhD);
    expect(result.drafts[0].application.portalLink).toBe('https://apply.grad.stanford.edu/phd/computer-science');

    expect(result.drafts[1].application.universityName).toMatch(/Massachusetts Institute of Technology/i);
    expect(result.drafts[1].application.programName).toBe('Data Science');
    expect(result.drafts[1].application.programType).toBe(ProgramType.Masters);
    expect(result.drafts[1].application.portalLink).toBe('https://gradadmissions.mit.edu/programs/ms-data-science');

    expect(result.drafts[2].application.universityName).toMatch(/Cornell/i);
    expect(result.drafts[2].application.programName).toBe('Electrical Engineering & Computer Science');

    fetchSpy.mockRestore();
  });

  it('rejects javascript:, data:, and malformed URLs with clear row warnings', async () => {
    const result = await parsePortalUrls([
      'javascript:alert(1)',
      'data:text/html,<h1>x</h1>',
      'not a valid url with spaces',
      'localhost',
      'https://apply.cmu.edu/robotics',
    ].join('\n'));

    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0].application.portalLink).toBe('https://apply.cmu.edu/robotics');

    expect(result.skipped).toHaveLength(4);
    expect(result.skipped[0].lineNumber).toBe(1);
    expect(result.skipped[0].reason).toMatch(/unsafe/i);
    expect(result.skipped[1].lineNumber).toBe(2);
    expect(result.skipped[1].reason).toMatch(/unsafe/i);
    expect(result.skipped[2].lineNumber).toBe(3);
    expect(result.skipped[2].reason).toMatch(/whitespace/i);
    expect(result.skipped[3].lineNumber).toBe(4);
    expect(result.skipped[3].reason).toMatch(/domain/i);
  });
});
