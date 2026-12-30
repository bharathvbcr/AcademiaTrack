import { Application } from '../types';

export interface SearchIndex {
  [key: string]: Set<string>;
}

export interface IndexStats {
  indexedApplications: number;
  indexTerms: number;
  totalIndexEntries: number;
  lastUpdated: number;
  health: 'healthy' | 'degraded' | 'needs_rebuild';
}

interface TrieNode {
  children: Map<string, TrieNode>;
  isEnd: boolean;
  refCount: number;
}

class PrefixTrie {
  private root: TrieNode = { children: new Map(), isEnd: false, refCount: 0 };

  insert(term: string): void {
    if (!term) return;
    let node = this.root;
    const path: TrieNode[] = [node];

    for (const ch of term) {
      let next = node.children.get(ch);
      if (!next) {
        next = { children: new Map(), isEnd: false, refCount: 0 };
        node.children.set(ch, next);
      }
      node = next;
      path.push(node);
    }

    if (!node.isEnd) {
      node.isEnd = true;
      for (const n of path) {
        n.refCount += 1;
      }
    }
  }

  remove(term: string): void {
    if (!term) return;
    let node = this.root;
    const path: Array<{ parent: TrieNode; ch: string; child: TrieNode }> = [];

    for (const ch of term) {
      const next = node.children.get(ch);
      if (!next) return;
      path.push({ parent: node, ch, child: next });
      node = next;
    }

    if (!node.isEnd) return;
    node.isEnd = false;
    this.root.refCount = Math.max(0, this.root.refCount - 1);

    for (let i = path.length - 1; i >= 0; i--) {
      const { parent, ch, child } = path[i];
      child.refCount = Math.max(0, child.refCount - 1);
      if (child.refCount === 0 && !child.isEnd && child.children.size === 0) {
        parent.children.delete(ch);
      }
    }
  }

  findByPrefix(prefix: string): string[] {
    if (!prefix) return [];
    let node = this.root;
    for (const ch of prefix) {
      const next = node.children.get(ch);
      if (!next) return [];
      node = next;
    }

    const results: string[] = [];
    const stack: Array<{ node: TrieNode; current: string }> = [{ node, current: prefix }];

    while (stack.length > 0) {
      const { node: curr, current } = stack.pop()!;
      if (curr.isEnd) {
        results.push(current);
      }
      for (const [ch, child] of curr.children.entries()) {
        stack.push({ node: child, current: current + ch });
      }
    }

    return results;
  }

  clear(): void {
    this.root = { children: new Map(), isEnd: false, refCount: 0 };
  }
}

const TOKEN_REGEX = /[\p{L}\p{N}]+/gu;

export function tokenize(text: string): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(TOKEN_REGEX);
  return matches ? matches : [];
}

export function extractTerms(app: Application): Set<string> {
  const terms = new Set<string>();

  const addText = (text?: string | null) => {
    if (!text) return;
    for (const token of tokenize(text)) {
      terms.add(token);
    }
  };

  addText(app.universityName);
  addText(app.programName);
  addText(app.department);
  addText(app.location);
  addText(app.notes);

  if (app.facultyContacts) {
    for (const faculty of app.facultyContacts) {
      addText(faculty.name);
      addText(faculty.researchArea);
    }
  }

  if (app.tags) {
    for (const tag of app.tags) {
      addText(tag);
    }
  }

  return terms;
}

export function hasApplicationChanged(oldApp: Application, newApp: Application): boolean {
  if (
    oldApp.universityName !== newApp.universityName ||
    oldApp.programName !== newApp.programName ||
    oldApp.department !== newApp.department ||
    oldApp.location !== newApp.location ||
    oldApp.notes !== newApp.notes
  ) {
    return true;
  }

  const oldTags = oldApp.tags ?? [];
  const newTags = newApp.tags ?? [];
  if (oldTags.length !== newTags.length) return true;
  for (let i = 0; i < oldTags.length; i++) {
    if (oldTags[i] !== newTags[i]) return true;
  }

  const oldContacts = oldApp.facultyContacts ?? [];
  const newContacts = newApp.facultyContacts ?? [];
  if (oldContacts.length !== newContacts.length) return true;
  for (let i = 0; i < oldContacts.length; i++) {
    if (
      oldContacts[i].name !== newContacts[i].name ||
      oldContacts[i].researchArea !== newContacts[i].researchArea
    ) {
      return true;
    }
  }

  return false;
}

export interface UpdateSummary {
  updated: number;
  removed: number;
  rebuilt: boolean;
}

export class SearchIndexCore {
  private index: Map<string, Set<string>> = new Map();
  private docTerms: Map<string, Set<string>> = new Map();
  private applications: Map<string, Application> = new Map();
  private trie: PrefixTrie = new PrefixTrie();
  private totalIndexEntries = 0;
  private lastUpdatedTime: number = Date.now();

  indexApplication(app: Application): void {
    this.removeFromIndex(app.id);
    this.applications.set(app.id, app);
    this.addToIndex(app);
    this.lastUpdatedTime = Date.now();
  }

  indexApplicationsBatch(apps: Application[]): void {
    for (const app of apps) {
      this.removeFromIndex(app.id);
      this.applications.set(app.id, app);
      this.addToIndex(app);
    }
    this.lastUpdatedTime = Date.now();
  }

  removeApplication(id: string): void {
    this.removeFromIndex(id);
    this.applications.delete(id);
    this.lastUpdatedTime = Date.now();
  }

  private addToIndex(app: Application): void {
    const terms = extractTerms(app);
    this.docTerms.set(app.id, terms);

    for (const term of terms) {
      let postingSet = this.index.get(term);
      if (!postingSet) {
        postingSet = new Set();
        this.index.set(term, postingSet);
        this.trie.insert(term);
      }
      if (!postingSet.has(app.id)) {
        postingSet.add(app.id);
        this.totalIndexEntries += 1;
      }
    }
  }

  /**
   * Removes an application's terms from the inverted index in O(T) time
   * using the reverse docTerms map instead of scanning all indexed terms.
   */
  private removeFromIndex(id: string): void {
    const terms = this.docTerms.get(id);
    if (!terms) return;

    for (const term of terms) {
      const postingSet = this.index.get(term);
      if (!postingSet) continue;

      if (postingSet.delete(id)) {
        this.totalIndexEntries = Math.max(0, this.totalIndexEntries - 1);
      }
      if (postingSet.size === 0) {
        this.index.delete(term);
        this.trie.remove(term);
      }
    }

    this.docTerms.delete(id);
  }

  updateApplications(applications: Application[]): UpdateSummary {
    const newIds = new Set<string>();
    const toAddOrUpdate: Application[] = [];

    for (const app of applications) {
      newIds.add(app.id);
      const existing = this.applications.get(app.id);
      if (!existing) {
        toAddOrUpdate.push(app);
      } else if (hasApplicationChanged(existing, app)) {
        toAddOrUpdate.push(app);
      } else {
        // Keep latest object reference for non-indexed fields (e.g. status/deadline)
        this.applications.set(app.id, app);
      }
    }

    const toRemove: string[] = [];
    for (const id of this.applications.keys()) {
      if (!newIds.has(id)) {
        toRemove.push(id);
      }
    }

    if (toAddOrUpdate.length === 0 && toRemove.length === 0) {
      return { updated: 0, removed: 0, rebuilt: false };
    }

    // Check changeRatio BEFORE performing incremental updates to avoid duplicate work
    const changeRatio = (toAddOrUpdate.length + toRemove.length) / Math.max(applications.length, 1);
    if (changeRatio > 0.5) {
      this.rebuild(applications);
      return { updated: toAddOrUpdate.length, removed: toRemove.length, rebuilt: true };
    }

    for (const id of toRemove) {
      this.removeFromIndex(id);
      this.applications.delete(id);
    }

    if (toAddOrUpdate.length > 0) {
      this.indexApplicationsBatch(toAddOrUpdate);
    } else if (toRemove.length > 0) {
      this.lastUpdatedTime = Date.now();
    }

    return { updated: toAddOrUpdate.length, removed: toRemove.length, rebuilt: false };
  }

  search(query: string): Application[] {
    const trimmed = query.trim();
    if (!trimmed) {
      return Array.from(this.applications.values());
    }

    const queryTerms = tokenize(trimmed);
    if (queryTerms.length === 0) {
      return [];
    }

    // Deduplicate query tokens while preserving order
    const uniqueQueryTerms = Array.from(new Set(queryTerms));

    // Score and intersect across all query tokens (AND semantics)
    let accumulatedScores: Map<string, number> | null = null;

    for (const qTerm of uniqueQueryTerms) {
      const matchedTerms = this.trie.findByPrefix(qTerm);
      if (matchedTerms.length === 0) {
        return [];
      }

      const tokenScores = new Map<string, number>();

      for (const indexedTerm of matchedTerms) {
        const postingSet = this.index.get(indexedTerm);
        if (!postingSet) continue;

        // Exact token match scores higher than prefix match; closer prefix matches score higher
        const termScore = indexedTerm === qTerm
          ? 3
          : 1 + (qTerm.length / indexedTerm.length);

        for (const id of postingSet) {
          const prev = tokenScores.get(id) ?? 0;
          if (termScore > prev) {
            tokenScores.set(id, termScore);
          }
        }
      }

      if (accumulatedScores === null) {
        accumulatedScores = tokenScores;
      } else {
        const nextScores = new Map<string, number>();
        for (const [id, score] of accumulatedScores.entries()) {
          const tokenScore = tokenScores.get(id);
          if (tokenScore !== undefined) {
            nextScores.set(id, score + tokenScore);
          }
        }
        accumulatedScores = nextScores;
      }

      if (accumulatedScores.size === 0) {
        return [];
      }
    }

    if (!accumulatedScores || accumulatedScores.size === 0) {
      return [];
    }

    const sortedIds = Array.from(accumulatedScores.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);

    const results: Application[] = [];
    for (const id of sortedIds) {
      const app = this.applications.get(id);
      if (app) results.push(app);
    }
    return results;
  }

  rebuild(applications: Application[]): void {
    this.index.clear();
    this.docTerms.clear();
    this.applications.clear();
    this.trie.clear();
    this.totalIndexEntries = 0;

    for (const app of applications) {
      this.applications.set(app.id, app);
      this.addToIndex(app);
    }
    this.lastUpdatedTime = Date.now();
  }

  getStats(): IndexStats {
    const indexedApplications = this.applications.size;
    const indexTerms = this.index.size;
    const totalIndexEntries = this.totalIndexEntries;

    let health: 'healthy' | 'degraded' | 'needs_rebuild' = 'healthy';
    if (indexedApplications === 0 && indexTerms === 0) {
      health = 'needs_rebuild';
    } else if (indexTerms === 0 || totalIndexEntries === 0) {
      health = 'degraded';
    }

    return {
      indexedApplications,
      indexTerms,
      totalIndexEntries,
      lastUpdated: this.lastUpdatedTime,
      health,
    };
  }

  getDocumentTerms(id: string): ReadonlySet<string> | undefined {
    return this.docTerms.get(id);
  }

  clear(): void {
    this.index.clear();
    this.docTerms.clear();
    this.applications.clear();
    this.trie.clear();
    this.totalIndexEntries = 0;
    this.lastUpdatedTime = Date.now();
  }
}
