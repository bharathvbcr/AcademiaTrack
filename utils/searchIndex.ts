import { Application } from '../types';

export interface SearchIndex {
  [key: string]: Set<string>; // term -> set of application IDs
}

export interface IndexStats {
  indexedApplications: number;
  indexTerms: number;
  totalIndexEntries: number;
  lastUpdated: number;
  health: 'healthy' | 'degraded' | 'needs_rebuild';
}

export class ApplicationSearchIndex {
  private index: Map<string, Set<string>> = new Map();
  private appTerms: Map<string, Set<string>> = new Map();
  private applications: Map<string, Application> = new Map();
  private lastRebuildTime: number = Date.now();

  constructor() {
  }

  indexApplication(app: Application) {
    this.applications.set(app.id, app);
    this.removeFromIndex(app.id);
    this.addToIndex(app);
  }

  indexApplicationsBatch(apps: Application[]) {
    apps.forEach(app => {
      this.applications.set(app.id, app);
      this.removeFromIndex(app.id);
      this.addToIndex(app);
    });
  }

  removeApplication(id: string) {
    this.removeFromIndex(id);
    this.applications.delete(id);
  }

  private addToIndex(app: Application) {
    const terms = new Set(this.extractTerms(app));
    this.appTerms.set(app.id, terms);
    terms.forEach(term => {
      let ids = this.index.get(term);
      if (!ids) {
        ids = new Set();
        this.index.set(term, ids);
      }
      ids.add(app.id);
    });
  }

  private removeFromIndex(id: string) {
    const terms = this.appTerms.get(id);
    if (!terms) {
      return;
    }
    terms.forEach(term => {
      const ids = this.index.get(term);
      if (ids) {
        ids.delete(id);
        if (ids.size === 0) {
          this.index.delete(term);
        }
      }
    });
    this.appTerms.delete(id);
  }

  // Incremental update: only update changed applications
  updateApplications(applications: Application[]): { updated: number; removed: number } {
    const currentIds = new Set(this.applications.keys());
    const newIds = new Set(applications.map(app => app.id));
    
    // Find added/updated applications
    const toAddOrUpdate: Application[] = [];
    applications.forEach(app => {
      if (!this.applications.has(app.id)) {
        toAddOrUpdate.push(app);
      } else {
        // Check if application changed (simple comparison)
        const existing = this.applications.get(app.id);
        if (existing && this.hasApplicationChanged(existing, app)) {
          toAddOrUpdate.push(app);
        }
      }
    });

    // Find removed applications
    const toRemove: string[] = [];
    currentIds.forEach(id => {
      if (!newIds.has(id)) {
        toRemove.push(id);
      }
    });

    // If too many changes, rebuild directly without running incremental updates first
    const changeRatio = (toAddOrUpdate.length + toRemove.length) / Math.max(applications.length, 1);
    if (changeRatio > 0.5) {
      this.rebuild(applications);
      return { updated: toAddOrUpdate.length, removed: toRemove.length };
    }

    // Batch process changes
    if (toRemove.length > 0) {
      toRemove.forEach(id => this.removeApplication(id));
    }

    if (toAddOrUpdate.length > 0) {
      this.indexApplicationsBatch(toAddOrUpdate);
    }

    return { updated: toAddOrUpdate.length, removed: toRemove.length };
  }

  private hasApplicationChanged(oldApp: Application, newApp: Application): boolean {
    // Compare key searchable fields
    return (
      oldApp.universityName !== newApp.universityName ||
      oldApp.programName !== newApp.programName ||
      oldApp.department !== newApp.department ||
      oldApp.location !== newApp.location ||
      oldApp.notes !== newApp.notes ||
      JSON.stringify(oldApp.tags) !== JSON.stringify(newApp.tags) ||
      JSON.stringify(oldApp.facultyContacts) !== JSON.stringify(newApp.facultyContacts)
    );
  }

  private extractTerms(app: Application): string[] {
    const terms: string[] = [];
    
    // University name
    this.tokenize(app.universityName).forEach(term => terms.push(term));
    
    // Program name
    this.tokenize(app.programName).forEach(term => terms.push(term));
    
    // Department
    if (app.department) {
      this.tokenize(app.department).forEach(term => terms.push(term));
    }
    
    // Location
    if (app.location) {
      this.tokenize(app.location).forEach(term => terms.push(term));
    }
    
    // Notes
    if (app.notes) {
      this.tokenize(app.notes).forEach(term => terms.push(term));
    }
    
    // Faculty contacts
    app.facultyContacts?.forEach(faculty => {
      this.tokenize(faculty.name).forEach(term => terms.push(term));
      if (faculty.researchArea) {
        this.tokenize(faculty.researchArea).forEach(term => terms.push(term));
      }
    });
    
    // Tags
    app.tags?.forEach(tag => {
      this.tokenize(tag).forEach(term => terms.push(term));
    });
    
    return terms;
  }

  private tokenize(text: string): string[] {
    const normalized = text.toLowerCase().trim();
    if (!normalized) {
      return [];
    }
    const words = normalized.split(/\s+/);
    const terms: string[] = [];
    
    // Add individual words and prefixes for prefix matching
    words.forEach(word => {
      if (word.length >= 2) {
        for (let i = 2; i <= word.length; i++) {
          terms.push(word.substring(0, i));
        }
      }
    });
    
    // Add full phrase
    if (normalized.length >= 3) {
      terms.push(normalized);
    }
    
    return terms;
  }

  private tokenizeQuery(query: string): string[] {
    const normalized = query.toLowerCase().trim();
    if (!normalized) {
      return [];
    }
    const words = normalized.split(/\s+/);
    const terms = new Set<string>();

    words.forEach(word => {
      if (word.length >= 2) {
        terms.add(word);
      }
    });

    if (normalized.length >= 3) {
      terms.add(normalized);
    }

    return Array.from(terms);
  }

  search(query: string): Application[] {
    const queryTerms = this.tokenizeQuery(query);
    if (queryTerms.length === 0) {
      return Array.from(this.applications.values());
    }

    const matchingIds = new Map<string, number>(); // ID -> score
    
    queryTerms.forEach(term => {
      const ids = this.index.get(term);
      if (ids) {
        ids.forEach(id => {
          matchingIds.set(id, (matchingIds.get(id) || 0) + 1);
        });
      }
    });

    // Sort by relevance score
    const sortedIds = Array.from(matchingIds.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);

    return sortedIds
      .map(id => this.applications.get(id))
      .filter((app): app is Application => app !== undefined);
  }

  rebuild(applications: Application[]) {
    this.index.clear();
    this.appTerms.clear();
    this.applications.clear();
    applications.forEach(app => {
      this.applications.set(app.id, app);
      this.addToIndex(app);
    });
    this.lastRebuildTime = Date.now();
  }

  getStats(): IndexStats {
    let health: 'healthy' | 'degraded' | 'needs_rebuild' = 'healthy';
    
    // Determine health status
    const indexedApplications = this.applications.size;
    const indexTerms = this.index.size;
    let totalIndexEntries = 0;
    for (const set of this.index.values()) {
      totalIndexEntries += set.size;
    }
    
    if (indexedApplications === 0 && indexTerms === 0) {
      health = 'needs_rebuild';
    } else if (indexTerms === 0 || totalIndexEntries === 0) {
      health = 'degraded';
    }

    const stats: IndexStats = {
      indexedApplications,
      indexTerms,
      totalIndexEntries,
      lastUpdated: this.lastRebuildTime,
      health,
    };

    return stats;
  }

  // Clear index (useful for debugging or reset)
  clear() {
    this.index.clear();
    this.appTerms.clear();
    this.applications.clear();
  }
}
