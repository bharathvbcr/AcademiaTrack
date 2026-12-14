import { describe, expect, it, vi } from 'vitest';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { SearchIndexCore, tokenize } from '../searchIndexCore';

const makeApp = (overrides: Partial<Application> = {}): Application => ({
  id: overrides.id ?? 'app-1',
  universityName: overrides.universityName ?? 'Stanford University',
  programName: overrides.programName ?? 'Computer Science',
  programType: ProgramType.PhD,
  department: overrides.department ?? 'CS',
  location: overrides.location ?? 'Palo Alto, CA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: overrides.status ?? ApplicationStatus.NotStarted,
  deadline: null,
  preferredDeadline: null,
  admissionTerm: null,
  admissionYear: null,
  applicationFee: 75,
  feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
  portalLink: '',
  documents: {
    cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
    lor1: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor2: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    lor3: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
  },
  gre: { status: TestStatus.NotApplicable },
  englishTest: { type: 'Not Required', status: TestStatus.NotApplicable },
  facultyContacts: overrides.facultyContacts ?? [],
  recommenders: [],
  reminders: [],
  notes: overrides.notes ?? '',
  tags: overrides.tags ?? [],
  customFields: {},
  ...overrides,
});

describe('SearchIndexCore', () => {
  it('tokenizes text into exact tokens without 2-character prefix expansion', () => {
    expect(tokenize('Stanford University')).toEqual(['stanford', 'university']);
    expect(tokenize('AI/ML, Ph.D.')).toEqual(['ai', 'ml', 'ph', 'd']);
  });

  it('avoids 2-letter prefix false positives and bidirectional includes matches', () => {
    const core = new SearchIndexCore();
    core.rebuild([
      makeApp({ id: 'stanford', universityName: 'Stanford University', programName: 'Computer Science', location: 'California' }),
      makeApp({ id: 'stats', universityName: 'State College', programName: 'Statistics', location: 'Ohio' }),
      makeApp({ id: 'boston', universityName: 'Boston University', programName: 'History', location: 'Massachusetts' }),
    ]);

    // Searching "stanford" must NOT match "Statistics" (shared "st") or "Boston" (contains "st")
    const stanfordMatches = core.search('stanford');
    expect(stanfordMatches.map(a => a.id)).toEqual(['stanford']);

    // Prefix search "stan" matches only "stanford", not "state" or "statistics"
    const stanMatches = core.search('stan');
    expect(stanMatches.map(a => a.id)).toEqual(['stanford']);

    // Genuine 2-letter prefix "st" matches words starting with "st", never "boston"
    const stMatches = core.search('st');
    expect(stMatches.map(a => a.id).sort()).toEqual(['stanford', 'stats']);
  });

  it('ranks exact token matches above prefix matches and supports multi-word AND queries', () => {
    const core = new SearchIndexCore();
    core.rebuild([
      makeApp({ id: 'prefix', universityName: 'Stanfordia Institute', programName: 'Computer Science' }),
      makeApp({ id: 'exact', universityName: 'Stanford University', programName: 'Computer Science' }),
      makeApp({ id: 'bio', universityName: 'Stanford University', programName: 'Biology' }),
    ]);

    const results = core.search('stanford computer');
    expect(results.map(a => a.id)).toEqual(['exact', 'prefix']);
  });

  it('removes an application in O(T) using the reverse map without touching unrelated terms', () => {
    const core = new SearchIndexCore();
    const apps = [
      makeApp({ id: 'a1', universityName: 'Alpha University', programName: 'Physics', notes: 'quantum optics' }),
      makeApp({ id: 'a2', universityName: 'Beta University', programName: 'Chemistry', notes: 'organic synthesis' }),
    ];
    core.rebuild(apps);

    expect(core.getDocumentTerms('a1')?.has('quantum')).toBe(true);
    expect(core.getDocumentTerms('a2')?.has('organic')).toBe(true);

    // Spy on Object.keys to verify removal does not scan all indexed keys
    const keysSpy = vi.spyOn(Object, 'keys');
    core.removeApplication('a1');
    expect(keysSpy).not.toHaveBeenCalled();
    keysSpy.mockRestore();

    expect(core.getDocumentTerms('a1')).toBeUndefined();
    expect(core.search('quantum')).toEqual([]);
    expect(core.search('alpha')).toEqual([]);
    // Unrelated document and shared term ("university") remain intact
    expect(core.search('organic').map(a => a.id)).toEqual(['a2']);
    expect(core.search('university').map(a => a.id)).toEqual(['a2']);
  });

  it('checks changeRatio > 0.5 before incremental updates to avoid duplicate work', () => {
    const core = new SearchIndexCore();
    const rebuildSpy = vi.spyOn(core, 'rebuild');
    const batchSpy = vi.spyOn(core, 'indexApplicationsBatch');

    const initial = [
      makeApp({ id: '1', universityName: 'MIT' }),
      makeApp({ id: '2', universityName: 'CMU' }),
      makeApp({ id: '3', universityName: 'Berkeley' }),
      makeApp({ id: '4', universityName: 'Cornell' }),
    ];

    // Initial load has changeRatio = 1.0 > 0.5 -> calls rebuild directly without incremental batch
    const summary1 = core.updateApplications(initial);
    expect(summary1.rebuilt).toBe(true);
    expect(rebuildSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).not.toHaveBeenCalled();

    // Unchanged list -> no work at all
    const summary2 = core.updateApplications(initial);
    expect(summary2).toEqual({ updated: 0, removed: 0, rebuilt: false });
    expect(rebuildSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).not.toHaveBeenCalled();

    // Small incremental edit (1/4 = 0.25 <= 0.5) -> incremental update, no rebuild
    const edited = initial.map(app =>
      app.id === '1' ? { ...app, notes: 'updated robotics note' } : app
    );
    const summary3 = core.updateApplications(edited);
    expect(summary3.rebuilt).toBe(false);
    expect(summary3.updated).toBe(1);
    expect(rebuildSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).toHaveBeenCalledTimes(1);
    expect(core.search('robotics').map(a => a.id)).toEqual(['1']);
  });

  it('reports accurate stats and clears completely', () => {
    const core = new SearchIndexCore();
    expect(core.getStats().health).toBe('needs_rebuild');

    core.indexApplication(makeApp({ id: '1', universityName: 'MIT', programName: 'EECS' }));
    const stats = core.getStats();
    expect(stats.indexedApplications).toBe(1);
    expect(stats.indexTerms).toBeGreaterThan(0);
    expect(stats.totalIndexEntries).toBeGreaterThan(0);
    expect(stats.health).toBe('healthy');

    core.clear();
    expect(core.getStats().indexedApplications).toBe(0);
    expect(core.getStats().indexTerms).toBe(0);
    expect(core.getStats().totalIndexEntries).toBe(0);
    expect(core.getStats().health).toBe('needs_rebuild');
  });
});
