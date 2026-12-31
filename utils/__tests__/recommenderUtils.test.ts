import { describe, expect, it } from 'vitest';
import {
  applyRecommenderStatusChange,
  buildRecommenderReminderMailto,
  syncGlobalRecommenderLinks,
} from '../recommenderUtils';
import { Recommender, RecommenderStatus } from '../../types';

const baseRecommender = (overrides: Partial<Recommender> = {}): Recommender => ({
  id: 'rec-1',
  name: 'Prof. Ada Lovelace',
  title: 'Professor',
  email: 'ada@mit.edu',
  relationship: 'Advisor',
  status: RecommenderStatus.NotStarted,
  dateRequested: null,
  dateSubmitted: null,
  lastRemindedDate: null,
  portalLink: 'https://apply.mit.edu/lor',
  ferpaWaiver: 'Waived',
  notes: '',
  ...overrides,
});

describe('applyRecommenderStatusChange', () => {
  it('sets dateRequested when transitioning to Requested if blank, without overwriting existing date', () => {
    const first = applyRecommenderStatusChange(baseRecommender(), RecommenderStatus.Requested, '2026-11-01');
    expect(first.status).toBe(RecommenderStatus.Requested);
    expect(first.dateRequested).toBe('2026-11-01');

    const second = applyRecommenderStatusChange(
      baseRecommender({ dateRequested: '2026-10-15' }),
      RecommenderStatus.Requested,
      '2026-11-01'
    );
    expect(second.dateRequested).toBe('2026-10-15');
  });

  it('updates lastRemindedDate when transitioning to Reminded', () => {
    const updated = applyRecommenderStatusChange(
      baseRecommender({ lastRemindedDate: '2026-10-20' }),
      RecommenderStatus.Reminded,
      '2026-11-05'
    );
    expect(updated.status).toBe(RecommenderStatus.Reminded);
    expect(updated.lastRemindedDate).toBe('2026-11-05');
  });

  it('sets dateSubmitted when transitioning to Submitted if blank, without overwriting existing date', () => {
    const first = applyRecommenderStatusChange(baseRecommender(), RecommenderStatus.Submitted, '2026-11-10');
    expect(first.status).toBe(RecommenderStatus.Submitted);
    expect(first.dateSubmitted).toBe('2026-11-10');

    const second = applyRecommenderStatusChange(
      baseRecommender({ dateSubmitted: '2026-11-02' }),
      RecommenderStatus.Submitted,
      '2026-11-10'
    );
    expect(second.dateSubmitted).toBe('2026-11-02');
  });
});

describe('buildRecommenderReminderMailto', () => {
  it('produces a URL-encoded mailto URI with university, program, deadline, and portal link', () => {
    const uri = buildRecommenderReminderMailto({
      email: 'ada@mit.edu',
      recommenderName: 'Prof. Ada Lovelace',
      universityName: 'MIT',
      programName: 'CS PhD',
      deadline: '2026-12-15',
      portalLink: 'https://apply.mit.edu/lor',
    });

    expect(uri.startsWith('mailto:ada%40mit.edu?subject=')).toBe(true);
    const [, query] = uri.split('?');
    const params = new URLSearchParams(query);
    expect(params.get('subject')).toContain('MIT');
    expect(params.get('subject')).toContain('CS PhD');
    const body = params.get('body') || '';
    expect(body).toContain('Prof. Ada Lovelace');
    expect(body).toContain('MIT');
    expect(body).toContain('CS PhD');
    expect(body).toContain('https://apply.mit.edu/lor');
    expect(body).toContain('2026');
  });
});

describe('syncGlobalRecommenderLinks', () => {
  it('recomputes applicationIds from linked inline recommenders', () => {
    const synced = syncGlobalRecommenderLinks(
      [
        {
          id: 'app-1',
          recommenders: [baseRecommender({ globalRecommenderId: 'g-1' })],
        } as any,
        {
          id: 'app-2',
          recommenders: [baseRecommender({ globalRecommenderId: 'g-1' })],
        } as any,
      ],
      [
        {
          id: 'g-1',
          name: 'Prof. Ada Lovelace',
          title: 'Professor',
          institution: 'MIT',
          email: 'ada@mit.edu',
          relationship: 'Advisor',
          notes: '',
          applicationIds: [],
        },
      ]
    );
    expect(synced[0].applicationIds).toEqual(['app-1', 'app-2']);
  });
});
