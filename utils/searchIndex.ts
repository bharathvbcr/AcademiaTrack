import { Application } from '../types';
import { IndexStats, SearchIndex, SearchIndexCore } from './searchIndexCore';

export type { SearchIndex, IndexStats };

export class ApplicationSearchIndex {
  private core: SearchIndexCore;

  constructor() {
    this.core = new SearchIndexCore();
  }

  indexApplication(app: Application): void {
    this.core.indexApplication(app);
  }

  indexApplicationsBatch(apps: Application[]): void {
    this.core.indexApplicationsBatch(apps);
  }

  removeApplication(id: string): void {
    this.core.removeApplication(id);
  }

  updateApplications(applications: Application[]): void {
    this.core.updateApplications(applications);
  }

  search(query: string): Application[] {
    return this.core.search(query);
  }

  rebuild(applications: Application[]): void {
    this.core.rebuild(applications);
  }

  getStats(): IndexStats {
    return this.core.getStats();
  }

  clear(): void {
    this.core.clear();
  }
}
