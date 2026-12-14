import { Application } from '../types';
import {
  clearIndexState,
  createSearchIndexState,
  getIndexStats,
  indexApplicationInState,
  indexApplicationsBatchInState,
  rebuildIndexState,
  removeApplicationFromState,
  searchIndexState,
  updateApplicationsInState,
  type SearchIndex,
  type SearchIndexState,
} from './searchIndexCore';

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

// Worker state
const state: SearchIndexState = createSearchIndexState();

// Handle messages from main thread
self.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
  const { type, payload, id } = event.data;

  try {
    switch (type) {
      case 'index': {
        const app = payload as Application;
        indexApplicationInState(state, app);
        self.postMessage({ type: 'indexed', id } as WorkerResponse);
        break;
      }

      case 'indexBatch': {
        const apps = payload as Application[];
        indexApplicationsBatchInState(state, apps);
        self.postMessage({ type: 'indexed', id, payload: { count: apps.length } } as WorkerResponse);
        break;
      }

      case 'remove': {
        const appId = payload as string;
        removeApplicationFromState(state, appId);
        self.postMessage({ type: 'removed', id } as WorkerResponse);
        break;
      }

      case 'search': {
        const query = payload as string;
        const results = searchIndexState(state, query);
        self.postMessage({ type: 'searchResults', id, payload: results } as WorkerResponse);
        break;
      }

      case 'rebuild': {
        const apps = payload as Application[];
        rebuildIndexState(state, apps);
        self.postMessage({ type: 'indexed', id, payload: { count: apps.length } } as WorkerResponse);
        break;
      }

      case 'update': {
        const apps = payload as Application[];
        const summary = updateApplicationsInState(state, apps);
        self.postMessage({ type: 'indexed', id, payload: summary } as WorkerResponse);
        break;
      }

      case 'getStats': {
        const stats = getIndexStats(state);
        self.postMessage({
          type: 'stats',
          id,
          payload: stats,
        } as WorkerResponse);
        break;
      }

      case 'clear': {
        clearIndexState(state);
        self.postMessage({ type: 'cleared', id } as WorkerResponse);
        break;
      }

      default:
        self.postMessage({ type: 'error', id, payload: { message: `Unknown message type: ${type}` } } as WorkerResponse);
    }
  } catch (error) {
    self.postMessage({ type: 'error', id, payload: { message: error instanceof Error ? error.message : 'Unknown error' } } as WorkerResponse);
  }
});
