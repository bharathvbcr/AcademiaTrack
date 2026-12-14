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
  type IndexStats,
  type SearchIndex,
  type SearchIndexState,
} from './searchIndexCore';

export type { SearchIndex, IndexStats };

export class ApplicationSearchIndex {
  private state: SearchIndexState = createSearchIndexState();
  private updateTimer: number | null = null;
  private readonly BATCH_UPDATE_DELAY = 100; // ms

  constructor() {
  }

  indexApplication(app: Application) {
    indexApplicationInState(this.state, app);
    this.scheduleBatchUpdate();
  }

  indexApplicationsBatch(apps: Application[]) {
    indexApplicationsBatchInState(this.state, apps);
    this.scheduleBatchUpdate();
  }

  removeApplication(id: string) {
    removeApplicationFromState(this.state, id);
    this.scheduleBatchUpdate();
  }

  private scheduleBatchUpdate() {
    if (this.updateTimer !== null) {
      clearTimeout(this.updateTimer);
    }
    this.updateTimer = window.setTimeout(() => {
      this.updateTimer = null;
    }, this.BATCH_UPDATE_DELAY);
  }

  // Incremental update: only update changed applications
  updateApplications(applications: Application[]) {
    const { updated, removed } = updateApplicationsInState(this.state, applications);
    if (updated > 0 || removed > 0) {
      this.scheduleBatchUpdate();
    }
  }

  search(query: string): Application[] {
    return searchIndexState(this.state, query);
  }

  rebuild(applications: Application[]) {
    rebuildIndexState(this.state, applications);
  }

  getStats(): IndexStats {
    return getIndexStats(this.state);
  }

  // Clear index (useful for debugging or reset)
  clear() {
    clearIndexState(this.state);
  }
}
