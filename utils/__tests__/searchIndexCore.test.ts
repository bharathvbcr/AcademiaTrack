import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Application,
  FacultyContactStatus,
} from '../../types';
import { ensureApplicationDefaults } from '../applicationDefaults';
import {
  addToIndex,
  clearIndexState,
  createSearchIndexState,
  extractTerms,
  getIndexStats,
  hasApplicationChanged,
  indexApplicationInState,
  indexApplicationsBatchInState,
  rebuildIndexState,
  removeApplicationFromState,
  removeFromIndex,
  searchIndexState,
  tokenize,
  updateApplicationsInState,
  type SearchIndex,
} from '../searchIndexCore';
import { ApplicationSearchIndex } from '../searchIndex';
import type { WorkerMessage, WorkerResponse } from '../searchIndex.worker';

function makeApplication(
  overrides: Partial<Application> & Pick<Application, 'id' | 'universityName' | 'programName'>
): Application {
  return ensureApplicationDefaults({
    ...overrides,
  } as Application);
}

const sampleApps: Application[] = [
  makeApplication({
    id: 'app-1',
    universityName: 'Stanford University',
    programName: 'Computer Science PhD',
    department: 'Computer Science',
    location: 'Stanford, CA',
    notes: 'Strong machine learning and systems research',
    tags: ['Dream School', 'ML'],
    facultyContacts: [
      {
        id: 'fac-1',
        name: 'Dr. Fei-Fei Li',
        website: 'https://profiles.stanford.edu',
        email: 'feifei@stanford.edu',
        researchArea: 'Computer Vision',
        contactStatus: FacultyContactStatus.Emailed,
        contactDate: null,
        interviewDate: null,
      },
    ],
  }),
  makeApplication({
    id: 'app-2',
    universityName: 'MIT',
    programName: 'Electrical Engineering and Computer Science',
    department: 'EECS',
    location: 'Cambridge, MA',
    notes: 'Robotics and distributed systems lab',
    tags: ['Reach', 'Robotics'],
    facultyContacts: [
      {
        id: 'fac-2',
        name: 'Prof. Daniela Rus',
        website: 'https://csail.mit.edu',
        email: 'rus@mit.edu',
        researchArea: 'Autonomous Robotics',
        contactStatus: FacultyContactStatus.NotContacted,
        contactDate: null,
        interviewDate: null,
      },
    ],
  }),
  makeApplication({
    id: 'app-3',
    universityName: 'University of Washington',
    programName: 'Computer Science & Engineering',
    department: 'Paul G. Allen School',
    location: 'Seattle, WA',
    notes: 'NLP and machine learning focus',
    tags: ['Target', 'NLP'],
  }),
];

describe('searchIndexCore', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('tokenize', () => {
    it('lowercases text, emits words with prefixes, and includes full phrase when length >= 3', () => {
      const terms = tokenize('MIT Lab');
      expect(terms).toContain('mit');
      expect(terms).toContain('mi');
      expect(terms).toContain('lab');
      expect(terms).toContain('la');
      expect(terms).toContain('mit lab');
    });

    it('returns empty array for empty, short whitespace, or single-character strings', () => {
      expect(tokenize('')).toEqual([]);
      expect(tokenize('  ')).toEqual([]);
      expect(tokenize('a')).toEqual([]);
    });

    it('skips single-character words while still emitting full phrase when length >= 3', () => {
      const terms = tokenize('a b c');
      expect(terms).not.toContain('a');
      expect(terms).toEqual(['a b c']);
    });
  });

  describe('extractTerms', () => {
    it('extracts terms from all searchable application fields including faculty and tags', () => {
      const terms = extractTerms(sampleApps[0]);
      expect(terms).toContain('stanford');
      expect(terms).toContain('computer');
      expect(terms).toContain('california'.slice(0, 2)); // 'ca' from 'Stanford, CA'
      expect(terms).toContain('learning');
      expect(terms).toContain('fei-fei');
      expect(terms).toContain('vision');
      expect(terms).toContain('dream');
      expect(terms).toContain('ml');
    });

    it('handles applications with empty optional fields gracefully', () => {
      const minimal = makeApplication({
        id: 'min-1',
        universityName: 'Oxford',
        programName: 'DPhil',
        department: '',
        location: '',
        notes: '',
        tags: [],
        facultyContacts: [],
      });
      const terms = extractTerms(minimal);
      expect(terms).toContain('oxford');
      expect(terms).toContain('dphil');
    });
  });

  describe('hasApplicationChanged', () => {
    it('returns false when only non-searchable fields change', () => {
      const original = sampleApps[0];
      const modified = {
        ...original,
        applicationFee: 150,
        isPinned: !original.isPinned,
      };
      expect(hasApplicationChanged(original, modified)).toBe(false);
    });

    it('detects changes across all searchable fields', () => {
      const base = sampleApps[0];
      expect(hasApplicationChanged(base, { ...base, universityName: 'Harvard' })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, programName: 'AI PhD' })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, department: 'Statistics' })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, location: 'Boston, MA' })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, notes: 'Updated notes' })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, tags: ['Safety'] })).toBe(true);
      expect(hasApplicationChanged(base, { ...base, facultyContacts: [] })).toBe(true);
    });
  });

  describe('addToIndex and removeFromIndex', () => {
    it('adds terms for an application and prunes empty term sets on removal', () => {
      const index: SearchIndex = {};
      addToIndex(index, sampleApps[0]);
      expect(index['stanford']?.has('app-1')).toBe(true);

      addToIndex(index, sampleApps[1]);
      expect(index['computer']?.has('app-1')).toBe(true);
      expect(index['computer']?.has('app-2')).toBe(true);

      removeFromIndex(index, 'app-1');
      expect(index['stanford']).toBeUndefined();
      expect(index['computer']?.has('app-1')).toBe(false);
      expect(index['computer']?.has('app-2')).toBe(true);
    });
  });

  describe('state lifecycle and incremental updates', () => {
    it('indexes, updates, removes, searches, and clears state cleanly', () => {
      const state = createSearchIndexState();
      expect(getIndexStats(state).health).toBe('needs_rebuild');

      indexApplicationInState(state, sampleApps[0]);
      expect(getIndexStats(state).indexedApplications).toBe(1);
      expect(getIndexStats(state).health).toBe('healthy');
      expect(searchIndexState(state, 'vision').map(a => a.id)).toEqual(['app-1']);

      // Updating existing application removes stale terms
      const renamed = {
        ...sampleApps[0],
        universityName: 'Berkeley',
        location: 'Berkeley, CA',
        notes: 'Compilers',
      };
      indexApplicationInState(state, renamed);
      expect(state.index['stanford']).toBeUndefined();
      expect(searchIndexState(state, 'stanford')).toEqual([]);
      expect(searchIndexState(state, 'berkeley').map(a => a.id)).toEqual(['app-1']);

      // Batch indexing
      indexApplicationsBatchInState(state, [sampleApps[1], sampleApps[2]]);
      expect(state.applications.size).toBe(3);

      // Empty/short query returns all applications
      expect(searchIndexState(state, '').length).toBe(3);
      expect(searchIndexState(state, 'a').length).toBe(3);

      // Remove one application
      removeApplicationFromState(state, 'app-2');
      expect(state.applications.size).toBe(2);
      expect(searchIndexState(state, 'robotics')).toEqual([]);

      // Clear state
      clearIndexState(state);
      expect(state.applications.size).toBe(0);
      expect(Object.keys(state.index).length).toBe(0);
      expect(getIndexStats(state).health).toBe('needs_rebuild');
    });

    it('reports degraded health when applications exist without indexed terms', () => {
      const state = createSearchIndexState();
      const emptyTextApp = makeApplication({
        id: 'empty-1',
        universityName: '',
        programName: '',
      });
      indexApplicationInState(state, emptyTextApp);

      const stats = getIndexStats(state);
      expect(stats.indexedApplications).toBe(1);
      expect(stats.indexTerms).toBe(0);
      expect(stats.health).toBe('degraded');
    });

    it('updates incrementally when changeRatio <= 0.5 and rebuilds when changeRatio > 0.5', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

      const state = createSearchIndexState();
      rebuildIndexState(state, sampleApps);
      const initialRebuildTime = state.lastRebuildTime;

      // Advance clock and make a small change (1/3 = 0.333 <= 0.5) -> no rebuild
      vi.setSystemTime(new Date('2026-01-01T00:05:00.000Z'));
      const smallUpdate = [
        sampleApps[0],
        sampleApps[1],
        { ...sampleApps[2], notes: 'Updated NLP focus' },
      ];
      const smallSummary = updateApplicationsInState(state, smallUpdate);
      expect(smallSummary).toEqual({ updated: 1, removed: 0 });
      expect(state.lastRebuildTime).toBe(initialRebuildTime);
      expect(getIndexStats(state).lastUpdated).toBe(initialRebuildTime);

      // No-op update
      const noopSummary = updateApplicationsInState(state, smallUpdate);
      expect(noopSummary).toEqual({ updated: 0, removed: 0 });
      expect(state.lastRebuildTime).toBe(initialRebuildTime);

      // Large change (2 changed out of 3 = 0.667 > 0.5) -> triggers rebuild
      vi.setSystemTime(new Date('2026-01-01T00:10:00.000Z'));
      const largeUpdate = [
        { ...sampleApps[0], notes: 'Changed notes 1' },
        { ...sampleApps[1], notes: 'Changed notes 2' },
        smallUpdate[2],
      ];
      const largeSummary = updateApplicationsInState(state, largeUpdate);
      expect(largeSummary).toEqual({ updated: 2, removed: 0 });
      expect(state.lastRebuildTime).toBe(Date.now());
      expect(getIndexStats(state).lastUpdated).toBe(Date.now());
    });

    it('ranks applications with stronger term overlap first', () => {
      const state = createSearchIndexState();
      rebuildIndexState(state, sampleApps);

      const results = searchIndexState(state, 'robotics mit');
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].id).toBe('app-2');
    });
  });

  describe('runtime parity between ApplicationSearchIndex and searchIndex.worker', () => {
    async function createWorkerHarness() {
      const responses: WorkerResponse[] = [];
      vi.spyOn(self, 'postMessage').mockImplementation((message: unknown) => {
        responses.push(message as WorkerResponse);
      });

      // Import once to register the worker message listener on `self`
      await import('../searchIndex.worker');

      const send = (message: WorkerMessage): WorkerResponse => {
        const before = responses.length;
        self.dispatchEvent(new MessageEvent('message', { data: message }));
        expect(responses.length).toBe(before + 1);
        return responses[responses.length - 1];
      };

      // Reset module-level worker state between tests
      send({ type: 'clear', id: 'init-clear' });

      return { send };
    }

    it('produces identical search results, update summaries, and stats across main-thread and worker shells', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-15T12:00:00.000Z'));

      const { send } = await createWorkerHarness();
      const mainIndex = new ApplicationSearchIndex();

      // 1. Rebuild both at the same timestamp
      mainIndex.rebuild(sampleApps);
      const rebuildRes = send({ type: 'rebuild', id: 'req-1', payload: sampleApps });
      expect(rebuildRes).toEqual({
        type: 'indexed',
        id: 'req-1',
        payload: { count: sampleApps.length },
      });

      // 2. Compare stats after advancing time (both must report lastRebuildTime, not Date.now())
      vi.setSystemTime(new Date('2026-03-15T12:05:00.000Z'));
      const mainStatsAfterRebuild = mainIndex.getStats();
      const workerStatsRes = send({ type: 'getStats', id: 'req-2' });
      expect(workerStatsRes.type).toBe('stats');
      expect(workerStatsRes.payload).toEqual(mainStatsAfterRebuild);

      // 3. Compare search results for multiple queries
      for (const query of ['computer science', 'robotics', 'fei-fei', 'dream', '']) {
        const mainResults = mainIndex.search(query).map(a => a.id);
        const workerSearchRes = send({ type: 'search', id: `search-${query}`, payload: query });
        expect(workerSearchRes.type).toBe('searchResults');
        const workerResults = (workerSearchRes.payload as Application[]).map(a => a.id);
        expect(workerResults).toEqual(mainResults);
      }

      // 4. Incremental update (1 updated, 1 removed out of 3 -> changeRatio = 2/2 = 1.0 > 0.5 -> rebuild)
      vi.setSystemTime(new Date('2026-03-15T12:10:00.000Z'));
      const updatedApps = [
        { ...sampleApps[0], tags: ['Dream School', 'Systems'] },
        sampleApps[2],
      ];
      mainIndex.updateApplications(updatedApps);
      const updateRes = send({ type: 'update', id: 'req-3', payload: updatedApps });
      expect(updateRes).toEqual({
        type: 'indexed',
        id: 'req-3',
        payload: { updated: 1, removed: 1 },
      });

      // Stats and search results remain identical after update
      const mainStatsAfterUpdate = mainIndex.getStats();
      const workerStatsAfterUpdate = send({ type: 'getStats', id: 'req-4' });
      expect(workerStatsAfterUpdate.payload).toEqual(mainStatsAfterUpdate);
      expect(mainStatsAfterUpdate.lastUpdated).toBe(Date.now());

      const mainSystems = mainIndex.search('systems').map(a => a.id);
      const workerSystems = (
        send({ type: 'search', id: 'req-5', payload: 'systems' }).payload as Application[]
      ).map(a => a.id);
      expect(workerSystems).toEqual(mainSystems);

      // 5. Index single, indexBatch, remove, and clear parity
      const extraApp = makeApplication({
        id: 'app-4',
        universityName: 'Carnegie Mellon University',
        programName: 'Machine Learning PhD',
        department: 'MLD',
        location: 'Pittsburgh, PA',
      });
      mainIndex.indexApplication(extraApp);
      expect(send({ type: 'index', id: 'req-6', payload: extraApp })).toEqual({
        type: 'indexed',
        id: 'req-6',
      });

      const batchApp = makeApplication({
        id: 'app-5',
        universityName: 'ETH Zurich',
        programName: 'Computer Science MSc',
        department: 'D-INFK',
        location: 'Zurich, Switzerland',
      });
      mainIndex.indexApplicationsBatch([batchApp]);
      expect(send({ type: 'indexBatch', id: 'req-7', payload: [batchApp] })).toEqual({
        type: 'indexed',
        id: 'req-7',
        payload: { count: 1 },
      });

      mainIndex.removeApplication('app-4');
      expect(send({ type: 'remove', id: 'req-8', payload: 'app-4' })).toEqual({
        type: 'removed',
        id: 'req-8',
      });

      expect(
        (send({ type: 'search', id: 'req-9', payload: 'zurich' }).payload as Application[]).map(
          a => a.id
        )
      ).toEqual(mainIndex.search('zurich').map(a => a.id));

      expect(send({ type: 'getStats', id: 'req-10' }).payload).toEqual(mainIndex.getStats());

      // 6. Clear parity
      mainIndex.clear();
      expect(send({ type: 'clear', id: 'req-11' })).toEqual({
        type: 'cleared',
        id: 'req-11',
      });
      expect(send({ type: 'getStats', id: 'req-12' }).payload).toEqual(mainIndex.getStats());
    });

    it('returns an error response for unknown worker message types', async () => {
      const { send } = await createWorkerHarness();
      const res = send({
        type: 'unknownOp' as WorkerMessage['type'],
        id: 'req-err',
      });
      expect(res).toEqual({
        type: 'error',
        id: 'req-err',
        payload: { message: 'Unknown message type: unknownOp' },
      });
    });
  });
});
