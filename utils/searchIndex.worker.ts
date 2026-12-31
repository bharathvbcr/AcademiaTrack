import { Application } from '../types';
import { SearchIndex, SearchIndexCore } from './searchIndexCore';

export type { SearchIndex };

export interface WorkerMessage {
  type: 'index' | 'indexBatch' | 'remove' | 'search' | 'rebuild' | 'update' | 'getStats' | 'clear';
  payload?: any;
  id?: string; // For request/response matching
}

export interface WorkerResponse {
  type: 'indexed' | 'removed' | 'searchResults' | 'stats' | 'cleared' | 'error';
  payload?: any;
  id?: string;
}

const core = new SearchIndexCore();

// Handle messages from main thread
self.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
  const { type, payload, id } = event.data;

  try {
    switch (type) {
      case 'index': {
        const app = payload as Application;
        core.indexApplication(app);
        self.postMessage({ type: 'indexed', id } as WorkerResponse);
        break;
      }

      case 'indexBatch': {
        const apps = payload as Application[];
        core.indexApplicationsBatch(apps);
        self.postMessage({ type: 'indexed', id, payload: { count: apps.length } } as WorkerResponse);
        break;
      }

      case 'remove': {
        const appId = payload as string;
        core.removeApplication(appId);
        self.postMessage({ type: 'removed', id } as WorkerResponse);
        break;
      }

      case 'search': {
        const query = payload as string;
        const results = core.search(query);
        self.postMessage({ type: 'searchResults', id, payload: results } as WorkerResponse);
        break;
      }

      case 'rebuild': {
        const apps = payload as Application[];
        core.rebuild(apps);
        self.postMessage({ type: 'indexed', id, payload: { count: apps.length } } as WorkerResponse);
        break;
      }

      case 'update': {
        const apps = payload as Application[];
        const summary = core.updateApplications(apps);
        self.postMessage({
          type: 'indexed',
          id,
          payload: { updated: summary.updated, removed: summary.removed },
        } as WorkerResponse);
        break;
      }

      case 'getStats': {
        self.postMessage({
          type: 'stats',
          id,
          payload: core.getStats(),
        } as WorkerResponse);
        break;
      }

      case 'clear': {
        core.clear();
        self.postMessage({ type: 'cleared', id } as WorkerResponse);
        break;
      }

      default:
        self.postMessage({ type: 'error', id, payload: { message: `Unknown message type: ${type}` } } as WorkerResponse);
    }
  } catch (error) {
    self.postMessage({
      type: 'error',
      id,
      payload: { message: error instanceof Error ? error.message : 'Unknown error' },
    } as WorkerResponse);
  }
});
