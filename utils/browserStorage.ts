const hasStorageShape = (storage: Storage | null | undefined): storage is Storage =>
  !!storage &&
  typeof storage.getItem === 'function' &&
  typeof storage.setItem === 'function' &&
  typeof storage.removeItem === 'function';

export const getLocalStorage = (): Storage | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  return hasStorageShape(window.localStorage) ? window.localStorage : null;
};

export const getStorageItem = (key: string): string | null => {
  const storage = getLocalStorage();
  if (!storage) {
    return null;
  }

  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

export const setStorageItem = (key: string, value: string): boolean => {
  const storage = getLocalStorage();
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(key, value);
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e;
    return false;
  }
};

export const removeStorageItem = (key: string): boolean => {
  const storage = getLocalStorage();
  if (!storage) {
    return false;
  }

  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const readJsonFromStorage = <T>(key: string): T | null => {
  const item = getStorageItem(key);
  if (item === null) {
    return null;
  }

  try {
    return JSON.parse(item) as T;
  } catch {
    // Corrupted JSON: preserve a recoverable copy before clearing the original so
    // the user's data is not silently and permanently lost, then warn.
    try {
      setStorageItem(`${key}__corrupt`, item);
    } catch {
      // Best-effort: if the copy cannot be written (e.g. quota), don't block load.
    }
    console.warn(
      `Corrupted JSON at storage key "${key}"; preserved a recovery copy at "${key}__corrupt" and cleared the original.`
    );
    removeStorageItem(key);
    return null;
  }
};

export const writeJsonToStorage = (key: string, value: unknown): boolean =>
  setStorageItem(key, JSON.stringify(value));

export const writeJsonToStorageOrThrow = (key: string, value: unknown): void => {
  if (!writeJsonToStorage(key, value)) {
    throw new Error(`Failed to write storage key "${key}".`);
  }
};

/**
 * Computes an FNV-1a 64-bit hex fingerprint over UTF-8 bytes, matching
 * `fingerprint()` in `src-tauri/src/store.rs`. Returns "absent" for null.
 */
export const computeFingerprint = (raw: string | null): string => {
  if (raw === null) {
    return 'absent';
  }
  const bytes = new TextEncoder().encode(raw);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
};

export interface BrowserQuarantineIndexEntry {
  id: string;
  timestamp: string;
  size: number;
  error: string;
}

export const MAX_BROWSER_QUARANTINE_SNAPSHOTS = 5;

const quarantineIndexKey = (baseKey: string) => `${baseKey}__quarantine_index`;
const quarantineEntryPrefix = (baseKey: string) => `${baseKey}__quarantine__`;

let browserQuarantineSeq = 0;

export const readBrowserQuarantineIndex = (baseKey: string): BrowserQuarantineIndexEntry[] => {
  const raw = getStorageItem(quarantineIndexKey(baseKey));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BrowserQuarantineIndexEntry =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as BrowserQuarantineIndexEntry).id === 'string' &&
        typeof (item as BrowserQuarantineIndexEntry).timestamp === 'string' &&
        typeof (item as BrowserQuarantineIndexEntry).size === 'number' &&
        typeof (item as BrowserQuarantineIndexEntry).error === 'string'
    );
  } catch {
    return [];
  }
};

const writeBrowserQuarantineIndex = (baseKey: string, entries: BrowserQuarantineIndexEntry[]): void => {
  try {
    setStorageItem(quarantineIndexKey(baseKey), JSON.stringify(entries));
  } catch {
    // Best effort if quota is completely full.
  }
};

export const quarantineBrowserPayload = (
  baseKey: string,
  rawPayload: string,
  error: string,
  maxSnapshots = MAX_BROWSER_QUARANTINE_SNAPSHOTS
): BrowserQuarantineIndexEntry => {
  const timestamp = new Date().toISOString();
  const safeStamp = timestamp.replace(/[:.]/g, '-');
  browserQuarantineSeq += 1;
  const id = `${quarantineEntryPrefix(baseKey)}${safeStamp}-${browserQuarantineSeq}`;
  const size = new TextEncoder().encode(rawPayload).byteLength;
  const entry: BrowserQuarantineIndexEntry = { id, timestamp, size, error };

  const entries = readBrowserQuarantineIndex(baseKey);

  // Evict oldest entries if at or above cap before inserting the new one.
  while (entries.length >= maxSnapshots) {
    const oldest = entries.pop();
    if (oldest) {
      removeStorageItem(oldest.id);
    }
  }

  let stored = false;
  while (!stored) {
    try {
      stored = setStorageItem(id, rawPayload);
      if (!stored) break;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError' && entries.length > 0) {
        const oldest = entries.pop();
        if (oldest) {
          removeStorageItem(oldest.id);
          continue;
        }
      }
      break;
    }
  }

  entries.unshift(entry);
  writeBrowserQuarantineIndex(baseKey, entries);
  return entry;
};

export const readBrowserQuarantinePayload = (id: string): string | null =>
  getStorageItem(id);

