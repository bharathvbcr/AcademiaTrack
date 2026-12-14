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

export interface SearchIndexState {
  index: SearchIndex;
  applications: Map<string, Application>;
  lastRebuildTime: number;
}

export interface IndexUpdateSummary {
  updated: number;
  removed: number;
}

export function createSearchIndexState(): SearchIndexState {
  return {
    index: {},
    applications: new Map(),
    lastRebuildTime: Date.now(),
  };
}

export function tokenize(text: string): string[] {
  const normalized = text.toLowerCase();
  const words = normalized.split(/\s+/);
  const terms: string[] = [];

  // Add individual words
  words.forEach(word => {
    if (word.length >= 2) {
      terms.push(word);
      // Add prefixes for fuzzy matching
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

export function extractTerms(app: Application): string[] {
  const terms: string[] = [];

  // University name
  tokenize(app.universityName).forEach(term => terms.push(term));

  // Program name
  tokenize(app.programName).forEach(term => terms.push(term));

  // Department
  if (app.department) {
    tokenize(app.department).forEach(term => terms.push(term));
  }

  // Location
  if (app.location) {
    tokenize(app.location).forEach(term => terms.push(term));
  }

  // Notes
  if (app.notes) {
    tokenize(app.notes).forEach(term => terms.push(term));
  }

  // Faculty contacts
  app.facultyContacts?.forEach(faculty => {
    tokenize(faculty.name).forEach(term => terms.push(term));
    if (faculty.researchArea) {
      tokenize(faculty.researchArea).forEach(term => terms.push(term));
    }
  });

  // Tags
  app.tags?.forEach(tag => {
    tokenize(tag).forEach(term => terms.push(term));
  });

  return terms;
}

export function addToIndex(index: SearchIndex, app: Application): void {
  const terms = extractTerms(app);
  terms.forEach(term => {
    if (!index[term]) {
      index[term] = new Set();
    }
    index[term].add(app.id);
  });
}

export function removeFromIndex(index: SearchIndex, id: string): void {
  Object.keys(index).forEach(term => {
    index[term].delete(id);
    if (index[term].size === 0) {
      delete index[term];
    }
  });
}

export function hasApplicationChanged(oldApp: Application, newApp: Application): boolean {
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

export function indexApplicationInState(state: SearchIndexState, app: Application): void {
  state.applications.set(app.id, app);
  removeFromIndex(state.index, app.id);
  addToIndex(state.index, app);
}

export function indexApplicationsBatchInState(state: SearchIndexState, apps: Application[]): void {
  apps.forEach(app => {
    indexApplicationInState(state, app);
  });
}

export function removeApplicationFromState(state: SearchIndexState, id: string): void {
  removeFromIndex(state.index, id);
  state.applications.delete(id);
}

export function rebuildIndexState(state: SearchIndexState, applications: Application[]): void {
  state.index = {};
  state.applications.clear();
  applications.forEach(app => {
    state.applications.set(app.id, app);
    addToIndex(state.index, app);
  });
  state.lastRebuildTime = Date.now();
}

export function updateApplicationsInState(
  state: SearchIndexState,
  applications: Application[]
): IndexUpdateSummary {
  const currentIds = new Set(state.applications.keys());
  const newIds = new Set(applications.map(app => app.id));

  // Find added/updated applications
  const toAddOrUpdate: Application[] = [];
  applications.forEach(app => {
    if (!state.applications.has(app.id)) {
      toAddOrUpdate.push(app);
    } else {
      const existing = state.applications.get(app.id);
      if (existing && hasApplicationChanged(existing, app)) {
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

  // Process changes
  if (toRemove.length > 0) {
    toRemove.forEach(id => removeApplicationFromState(state, id));
  }

  if (toAddOrUpdate.length > 0) {
    indexApplicationsBatchInState(state, toAddOrUpdate);
  }

  // If too many changes, rebuild for efficiency
  const changeRatio = (toAddOrUpdate.length + toRemove.length) / Math.max(applications.length, 1);
  if (changeRatio > 0.5) {
    rebuildIndexState(state, applications);
  }

  return {
    updated: toAddOrUpdate.length,
    removed: toRemove.length,
  };
}

export function searchIndexState(state: SearchIndexState, query: string): Application[] {
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0) {
    return Array.from(state.applications.values());
  }

  const matchingIds = new Map<string, number>(); // ID -> score

  queryTerms.forEach(term => {
    Object.keys(state.index).forEach(indexedTerm => {
      if (indexedTerm.includes(term) || term.includes(indexedTerm)) {
        state.index[indexedTerm].forEach(id => {
          matchingIds.set(id, (matchingIds.get(id) || 0) + 1);
        });
      }
    });
  });

  // Sort by relevance score
  const sortedIds = Array.from(matchingIds.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  return sortedIds
    .map(id => state.applications.get(id))
    .filter((app): app is Application => app !== undefined);
}

export function getIndexStats(state: SearchIndexState): IndexStats {
  let health: 'healthy' | 'degraded' | 'needs_rebuild' = 'healthy';

  // Determine health status
  const indexedApplications = state.applications.size;
  const indexTerms = Object.keys(state.index).length;
  const totalIndexEntries = Object.values(state.index).reduce((sum, set) => sum + set.size, 0);

  if (indexedApplications === 0 && indexTerms === 0) {
    health = 'needs_rebuild';
  } else if (indexTerms === 0 || totalIndexEntries === 0) {
    health = 'degraded';
  }

  return {
    indexedApplications,
    indexTerms,
    totalIndexEntries,
    lastUpdated: state.lastRebuildTime,
    health,
  };
}

export function clearIndexState(state: SearchIndexState): void {
  state.index = {};
  state.applications.clear();
}
