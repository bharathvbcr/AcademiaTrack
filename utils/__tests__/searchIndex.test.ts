import { describe, expect, it, vi } from 'vitest';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  FacultyContactStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { ApplicationSearchIndex } from '../searchIndex';

function createApplication(overrides: Partial<Application> & { id: string }): Application {
  return {
    universityName: 'Stanford University',
    programName: 'Computer Science',
    programType: ProgramType.PhD,
    department: 'School of Engineering',
    location: 'Stanford, CA',
    isR1: true,
    universityRanking: '2',
    departmentRanking: '1',
    status: ApplicationStatus.InProgress,
    deadline: '2026-12-01',
    preferredDeadline: null,
    admissionTerm: 'Fall',
    admissionYear: '2027',
    applicationFee: 125,
    feeWaiverStatus: ApplicationFeeWaiverStatus.NotRequested,
    portalLink: '',
    documents: {
      cv: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      statementOfPurpose: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      transcripts: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      lor1: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      lor2: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      lor3: { required: true, status: DocumentStatus.NotStarted, submitted: null },
      writingSample: { required: false, status: DocumentStatus.NotStarted, submitted: null },
    },
    facultyContacts: [],
    notes: '',
    tags: [],
    englishTest: { type: 'TOEFL', status: TestStatus.Required },
    gre: { status: TestStatus.Required },
    ...overrides,
  };
}

describe('ApplicationSearchIndex', () => {
  it('supports prefix search across university, program, location, faculty, notes, and tags', () => {
    const index = new ApplicationSearchIndex();
    const stanford = createApplication({
      id: 'app-1',
      universityName: 'Stanford University',
      programName: 'Computer Science',
      department: 'Engineering',
      location: 'Palo Alto',
      notes: 'Strong robotics laboratory',
      tags: ['Dream'],
      facultyContacts: [
        {
          id: 'fac-1',
          name: 'Dr. Fei-Fei Li',
          website: '',
          email: '',
          researchArea: 'Computer Vision',
          contactStatus: FacultyContactStatus.NotContacted,
          contactDate: null,
          interviewDate: null,
        },
      ],
    });
    const mit = createApplication({
      id: 'app-2',
      universityName: 'Massachusetts Institute of Technology',
      programName: 'Electrical Engineering',
      department: 'EECS',
      location: 'Cambridge',
      notes: 'Quantum computing track',
      tags: ['Target'],
    });

    index.rebuild([stanford, mit]);

    expect(index.search('stan').map(a => a.id)).toEqual(['app-1']);
    expect(index.search('mass').map(a => a.id)).toEqual(['app-2']);
    expect(index.search('robot').map(a => a.id)).toEqual(['app-1']);
    expect(index.search('vis').map(a => a.id)).toEqual(['app-1']);
    expect(index.search('drea').map(a => a.id)).toEqual(['app-1']);
    expect(index.search('quant').map(a => a.id)).toEqual(['app-2']);
  });

  it('ranks multi-word queries by number of matched terms and exact phrase matches', () => {
    const index = new ApplicationSearchIndex();
    const bothExact = createApplication({
      id: 'both-exact',
      universityName: 'Stanford University',
      programName: 'Computer Science',
      location: 'Palo Alto, CA',
    });
    const bothSplit = createApplication({
      id: 'both-split',
      universityName: 'Stanford College',
      programName: 'Physics',
      location: 'Palo Alto, CA',
      notes: 'Top university program',
    });
    const singleMatch = createApplication({
      id: 'single-match',
      universityName: 'Harvard University',
      programName: 'Biology',
      location: 'Cambridge, MA',
    });

    index.rebuild([singleMatch, bothSplit, bothExact]);

    const results = index.search('stanford university');
    expect(results.map(a => a.id)).toEqual(['both-exact', 'both-split', 'single-match']);
  });

  it('supports incremental add, update, and remove without leaking stale terms', () => {
    const index = new ApplicationSearchIndex();
    const app1 = createApplication({
      id: 'app-1',
      universityName: 'Berkeley',
      programName: 'Data Science',
    });
    const app2 = createApplication({
      id: 'app-2',
      universityName: 'Cornell',
      programName: 'Statistics',
    });

    index.indexApplication(app1);
    index.indexApplication(app2);
    expect(index.search('berk').map(a => a.id)).toEqual(['app-1']);
    expect(index.search('corn').map(a => a.id)).toEqual(['app-2']);

    // Update app-1 so old unique terms are removed and new terms are searchable
    index.indexApplication(
      createApplication({
        id: 'app-1',
        universityName: 'Princeton',
        programName: 'Applied Mathematics',
      })
    );
    expect(index.search('berk')).toEqual([]);
    expect(index.search('princ').map(a => a.id)).toEqual(['app-1']);

    // Remove app-1 and app-2 and verify orphaned index terms are pruned
    index.removeApplication('app-1');
    expect(index.search('princ')).toEqual([]);
    expect(index.getStats().indexedApplications).toBe(1);

    index.removeApplication('app-2');
    const emptyStats = index.getStats();
    expect(emptyStats.indexedApplications).toBe(0);
    expect(emptyStats.indexTerms).toBe(0);
    expect(emptyStats.totalIndexEntries).toBe(0);
    expect(emptyStats.health).toBe('needs_rebuild');
  });

  it('rebuilds in a single pass without running incremental batch updates when changeRatio > 0.5', () => {
    const index = new ApplicationSearchIndex();
    const rebuildSpy = vi.spyOn(index, 'rebuild');
    const batchSpy = vi.spyOn(index, 'indexApplicationsBatch');
    const removeSpy = vi.spyOn(index, 'removeApplication');

    const initialApps = Array.from({ length: 10 }, (_, i) =>
      createApplication({
        id: `app-${i}`,
        universityName: `University ${i}`,
        programName: 'Computer Science',
      })
    );

    // Initial load: 10/10 = 1.0 > 0.5 -> rebuild directly, no incremental batch
    const initialResult = index.updateApplications(initialApps);
    expect(initialResult).toEqual({ updated: 10, removed: 0 });
    expect(rebuildSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();

    rebuildSpy.mockClear();
    batchSpy.mockClear();
    removeSpy.mockClear();

    // Small incremental edit (2 of 10 changed = 0.2 <= 0.5) -> incremental path, no rebuild
    const minorEdit = initialApps.map((app, i) =>
      i < 2 ? { ...app, notes: `Updated note ${i}` } : app
    );
    const minorResult = index.updateApplications(minorEdit);
    expect(minorResult).toEqual({ updated: 2, removed: 0 });
    expect(rebuildSpy).not.toHaveBeenCalled();
    expect(batchSpy).toHaveBeenCalledTimes(1);
    expect(index.search('updated').length).toBe(2);

    rebuildSpy.mockClear();
    batchSpy.mockClear();

    // Bulk replacement (8 of 10 replaced = 1.6 > 0.5) -> single-pass rebuild
    const bulkReplaced = [
      ...minorEdit.slice(0, 2),
      ...Array.from({ length: 8 }, (_, i) =>
        createApplication({
          id: `new-app-${i}`,
          universityName: `Institute ${i}`,
          programName: 'Robotics',
        })
      ),
    ];
    const bulkResult = index.updateApplications(bulkReplaced);
    expect(bulkResult).toEqual({ updated: 8, removed: 8 });
    expect(rebuildSpy).toHaveBeenCalledTimes(1);
    expect(batchSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(index.search('robotics').length).toBe(8);
  });

  it('handles Object.prototype property names safely without collisions', () => {
    const index = new ApplicationSearchIndex();
    const app = createApplication({
      id: 'app-1',
      universityName: 'Stanford University',
      programName: 'Computer Science',
    });
    index.rebuild([app]);

    expect(() => index.search('constructor')).not.toThrow();
    expect(index.search('constructor')).toEqual([]);
    expect(index.search('toString')).toEqual([]);
    expect(index.search('valueOf')).toEqual([]);
    expect(index.search('__proto__')).toEqual([]);

    // Indexing an application whose text actually contains "constructor" works normally
    const protoApp = createApplication({
      id: 'app-proto',
      universityName: 'Constructor University',
      programName: 'Software Engineering',
    });
    index.indexApplication(protoApp);
    expect(index.search('constructor').map(a => a.id)).toEqual(['app-proto']);
  });

  it('returns all indexed applications for empty or single-char queries and resets on clear()', () => {
    const index = new ApplicationSearchIndex();
    const apps = [
      createApplication({ id: 'app-1', universityName: 'MIT' }),
      createApplication({ id: 'app-2', universityName: 'Caltech' }),
    ];
    index.rebuild(apps);

    expect(index.search('').length).toBe(2);
    expect(index.search('   ').length).toBe(2);
    expect(index.search('a').length).toBe(2);

    index.clear();
    expect(index.search('').length).toBe(0);
    expect(index.getStats().indexedApplications).toBe(0);
    expect(index.getStats().indexTerms).toBe(0);
  });
});
