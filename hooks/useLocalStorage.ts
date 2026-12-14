import React, { useEffect, useRef, useState } from 'react';
import { readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';

export const LOCAL_STORAGE_SYNC_EVENT = 'academiatrack:local-storage-sync';

interface LocalStorageSyncDetail {
  key: string;
  value: unknown;
  source: symbol;
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const instanceIdRef = useRef<symbol>(Symbol('useLocalStorage'));
  const [storedValue, setStoredValue] = useState<T>(() => {
    const item = readJsonFromStorage<T>(key);
    return item ?? initialValue;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleSync = (event: Event) => {
      const custom = event as CustomEvent<LocalStorageSyncDetail>;
      if (custom.detail?.key !== key) return;
      if (custom.detail.source === instanceIdRef.current) return;
      setStoredValue(custom.detail.value as T);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      const item = readJsonFromStorage<T>(key);
      setStoredValue(item ?? initialValue);
    };

    window.addEventListener(LOCAL_STORAGE_SYNC_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOCAL_STORAGE_SYNC_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, [initialValue, key]);

  const setValue: React.Dispatch<React.SetStateAction<T>> = React.useCallback((value) => {
    setStoredValue(prev => {
      const nextValue = value instanceof Function ? value(prev) : value;
      try {
        writeJsonToStorageOrThrow(key, nextValue);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'QuotaExceededError') {
          console.error('Storage quota exceeded when saving setting:', key);
        }
        throw e;
      }
      if (typeof window !== 'undefined') {
        const source = instanceIdRef.current;
        queueMicrotask(() => {
          window.dispatchEvent(
            new CustomEvent<LocalStorageSyncDetail>(LOCAL_STORAGE_SYNC_EVENT, {
              detail: { key, value: nextValue, source },
            })
          );
        });
      }
      return nextValue;
    });
  }, [key]);

  return [storedValue, setValue];
}
