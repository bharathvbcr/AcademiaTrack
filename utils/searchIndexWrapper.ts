import { Application } from '../types';
import { ApplicationSearchIndex } from './searchIndex';
import { ApplicationSearchIndexWorker, IndexStats } from './searchIndexWorker';

export interface SearchIndexInterface {
  indexApplication(app: Application): void | Promise<void>;
  indexApplicationsBatch(apps: Application[]): void | Promise<void>;
  removeApplication(id: string): void | Promise<void>;
  search(query: string): Application[] | Promise<Application[]>;
  rebuild(applications: Application[]): void | Promise<void>;
  updateApplications(applications: Application[]): void | Promise<void>;
  getStats(): IndexStats | Promise<IndexStats>;
  clear(): void | Promise<void>;
}

/**
 * Wrapper that uses Web Worker when available, falls back to synchronous implementation.
 * Buffers operations until worker initialization settles so startup builds the index once
 * on the active backend without redundant fallback rebuilds.
 */
export class ApplicationSearchIndexWrapper implements SearchIndexInterface {
  private worker: ApplicationSearchIndexWorker | null = null;
  private fallback: ApplicationSearchIndex;
  private useWorker = false;
  private initSettled = false;
  private initPromise: Promise<void>;
  private pendingWritePromise: Promise<void> = Promise.resolve();
  private updateVersion = 0;
  private destroyed = false;

  constructor() {
    this.fallback = new ApplicationSearchIndex();
    if (typeof Worker === 'undefined') {
      this.initSettled = true;
      this.initPromise = Promise.resolve();
    } else {
      this.initPromise = this.initWorker();
    }
  }

  private async initWorker(): Promise<void> {
    try {
      if (typeof Worker !== 'undefined') {
        const workerInstance = new ApplicationSearchIndexWorker();
        try {
          await workerInstance.getStats();
          if (this.destroyed) {
            workerInstance.destroy();
            return;
          }
          this.worker = workerInstance;
          this.useWorker = true;
        } catch (error) {
          console.warn('Web Worker not available, using fallback:', error);
          workerInstance.destroy();
          this.worker = null;
          this.useWorker = false;
        }
      }
    } catch (error) {
      console.warn('Failed to initialize Web Worker, using fallback:', error);
      this.worker = null;
      this.useWorker = false;
    } finally {
      this.initSettled = true;
    }
  }

  private async waitForReady(): Promise<boolean> {
    if (!this.initSettled) {
      await this.initPromise;
    }
    return !this.destroyed;
  }

  private enqueueWrite(task: () => Promise<void> | void): Promise<void> {
    const next = this.pendingWritePromise.then(async () => {
      if (!(await this.waitForReady())) return;
      await task();
    });
    this.pendingWritePromise = next.catch(() => {});
    return next;
  }

  async indexApplication(app: Application): Promise<void> {
    return this.enqueueWrite(() => {
      if (this.useWorker && this.worker) {
        return this.worker.indexApplication(app);
      }
      this.fallback.indexApplication(app);
    });
  }

  async indexApplicationsBatch(apps: Application[]): Promise<void> {
    return this.enqueueWrite(() => {
      if (this.useWorker && this.worker) {
        return this.worker.indexApplicationsBatch(apps);
      }
      this.fallback.indexApplicationsBatch(apps);
    });
  }

  async removeApplication(id: string): Promise<void> {
    return this.enqueueWrite(() => {
      if (this.useWorker && this.worker) {
        return this.worker.removeApplication(id);
      }
      this.fallback.removeApplication(id);
    });
  }

  async search(query: string): Promise<Application[]> {
    if (!(await this.waitForReady())) return [];
    await this.pendingWritePromise;
    if (this.destroyed) return [];
    if (this.useWorker && this.worker) {
      return this.worker.search(query);
    }
    return this.fallback.search(query);
  }

  async rebuild(applications: Application[]): Promise<void> {
    const version = ++this.updateVersion;
    return this.enqueueWrite(() => {
      if (version !== this.updateVersion) return;
      if (this.useWorker && this.worker) {
        return this.worker.rebuild(applications);
      }
      this.fallback.rebuild(applications);
    });
  }

  async updateApplications(applications: Application[]): Promise<void> {
    const version = ++this.updateVersion;
    return this.enqueueWrite(() => {
      if (version !== this.updateVersion) return;
      if (this.useWorker && this.worker) {
        return this.worker.updateApplications(applications);
      }
      this.fallback.updateApplications(applications);
    });
  }

  async getStats(): Promise<IndexStats> {
    if (!(await this.waitForReady())) {
      return this.fallback.getStats();
    }
    await this.pendingWritePromise;
    if (this.useWorker && this.worker) {
      return this.worker.getStats();
    }
    return this.fallback.getStats();
  }

  async clear(): Promise<void> {
    const version = ++this.updateVersion;
    return this.enqueueWrite(() => {
      if (version !== this.updateVersion) return;
      if (this.useWorker && this.worker) {
        return this.worker.clear();
      }
      this.fallback.clear();
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.worker?.destroy();
    this.worker = null;
    this.useWorker = false;
  }
}
