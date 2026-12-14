import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Application,
  ApplicationFeeWaiverStatus,
  ApplicationStatus,
  DocumentStatus,
  ProgramType,
  TestStatus,
} from '../../types';
import { ApplicationSearchIndex } from '../searchIndex';
import { SearchIndexCore } from '../searchIndexCore';
import { ApplicationSearchIndexWrapper } from '../searchIndexWrapper';
import { WorkerMessage, WorkerResponse } from '../searchIndex.worker';

const makeApp = (id: string, universityName: string, notes = ''): Application => ({
  id,
  universityName,
  programName: 'Computer Science',
  programType: ProgramType.PhD,
  department: 'CS',
  location: 'USA',
  isR1: true,
  universityRanking: '',
  departmentRanking: '',
  status: ApplicationStatus.NotStarted,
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
  facultyContacts: [],
  recommenders: [],
  reminders: [],
  notes,
  tags: [],
  customFields: {},
});

class MockSearchWorker {
  static instances: MockSearchWorker[] = [];
  public receivedMessages: WorkerMessage[] = [];
  private listeners = new Map<string, Set<(event: any) => void>>();
  private core = new SearchIndexCore();
  public terminated = false;

  constructor(_url: URL, _options?: WorkerOptions) {
    MockSearchWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: any) => void) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: any) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(message: WorkerMessage) {
    this.receivedMessages.push(message);
    // Simulate async worker response on microtask/macrotask
    setTimeout(() => {
      if (this.terminated) return;
      let response: WorkerResponse;
      switch (message.type) {
        case 'getStats':
          response = { type: 'stats', id: message.id, payload: this.core.getStats() };
          break;
        case 'update': {
          const summary = this.core.updateApplications(message.payload);
          response = { type: 'indexed', id: message.id, payload: summary };
          break;
        }
        case 'rebuild':
          this.core.rebuild(message.payload);
          response = { type: 'indexed', id: message.id, payload: { count: message.payload.length } };
          break;
        case 'search':
          response = { type: 'searchResults', id: message.id, payload: this.core.search(message.payload) };
          break;
        default:
          response = { type: 'indexed', id: message.id };
      }
      this.listeners.get('message')?.forEach(fn => fn({ data: response }));
    }, 5);
  }

  terminate() {
    this.terminated = true;
  }
}

describe('ApplicationSearchIndexWrapper', () => {
  const originalWorker = globalThis.Worker;

  afterEach(() => {
    MockSearchWorker.instances = [];
    if (originalWorker === undefined) {
      delete (globalThis as any).Worker;
    } else {
      globalThis.Worker = originalWorker;
    }
    vi.restoreAllMocks();
  });

  it('buffers startup updates until worker settles and builds index exactly once on worker with zero fallback builds', async () => {
    (globalThis as any).Worker = MockSearchWorker;
    const fallbackUpdateSpy = vi.spyOn(ApplicationSearchIndex.prototype, 'updateApplications');
    const fallbackRebuildSpy = vi.spyOn(ApplicationSearchIndex.prototype, 'rebuild');

    const wrapper = new ApplicationSearchIndexWrapper();
    const initialApps = [makeApp('1', 'Stanford University'), makeApp('2', 'MIT')];
    const updatedApps = [makeApp('1', 'Stanford University'), makeApp('2', 'MIT'), makeApp('3', 'CMU')];

    // Dispatch two rapid startup updates before worker init settles
    const p1 = wrapper.updateApplications(initialApps);
    const p2 = wrapper.updateApplications(updatedApps);
    await Promise.all([p1, p2]);

    expect(MockSearchWorker.instances).toHaveLength(1);
    const worker = MockSearchWorker.instances[0];

    // Only one build/update message should be sent to the worker (coalesced) and zero rebuilds
    const buildMessages = worker.receivedMessages.filter(m => m.type === 'update' || m.type === 'rebuild');
    expect(buildMessages).toHaveLength(1);
    expect(buildMessages[0].type).toBe('update');
    expect(buildMessages[0].payload).toHaveLength(3);

    // Zero fallback builds
    expect(fallbackUpdateSpy).not.toHaveBeenCalled();
    expect(fallbackRebuildSpy).not.toHaveBeenCalled();

    const results = await wrapper.search('cmu');
    expect(results.map(a => a.id)).toEqual(['3']);

    wrapper.destroy();
  });

  it('gracefully falls back to synchronous execution when Worker is unavailable', async () => {
    delete (globalThis as any).Worker;
    const fallbackUpdateSpy = vi.spyOn(ApplicationSearchIndex.prototype, 'updateApplications');

    const wrapper = new ApplicationSearchIndexWrapper();
    const apps = [
      makeApp('1', 'Stanford University', 'machine learning'),
      makeApp('2', 'Boston University', 'history'),
    ];

    await wrapper.updateApplications(apps);
    expect(fallbackUpdateSpy).toHaveBeenCalledTimes(1);

    const results = await wrapper.search('stanford');
    expect(results.map(a => a.id)).toEqual(['1']);

    wrapper.destroy();
  });
});
