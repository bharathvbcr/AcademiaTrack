import React, { useEffect, useRef, useState } from 'react';
import { readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';

const LOCAL_STORAGE_SYNC_EVENT = 'academiatrack:local-storage-sync';

interface LocalStorageSyncDetail {
  key: string;
  value: unknown;
  sourceId: symbol;
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const sourceIdRef = useRef<symbol>(Symbol('useLocalStorage'));
  const initialValueRef = useRef<T>(initialValue);
  initialValueRef.current = initialValue;

  const [storedValue, setStoredValue] = useState<T>(() => {
    const item = readJsonFromStorage<T>(key);
    return item ?? initialValue;
  });

  const valueRef = useRef<T>(storedValue);
  valueRef.current = storedValue;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleSync = (event: Event) => {
      const customEvent = event as CustomEvent<LocalStorageSyncDetail>;
      if (customEvent.detail?.key === key && customEvent.detail.sourceId !== sourceIdRef.current) {
        const nextValue = customEvent.detail.value as T;
        valueRef.current = nextValue;
        setStoredValue(nextValue);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === key) {
        const item = readJsonFromStorage<T>(key);
        const nextValue = item ?? initialValueRef.current;
        valueRef.current = nextValue;
        setStoredValue(nextValue);
      }
    };

    window.addEventListener(LOCAL_STORAGE_SYNC_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOCAL_STORAGE_SYNC_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, [key]);

  const setValue: React.Dispatch<React.SetStateAction<T>> = React.useCallback((value) => {
    const nextValue = value instanceof Function ? value(valueRef.current) : value;
    try {
      writeJsonToStorageOrThrow(key, nextValue);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        console.error('Storage quota exceeded when saving setting:', key);
      }
      throw e;
    }
    valueRef.current = nextValue;
    setStoredValue(nextValue);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<LocalStorageSyncDetail>(LOCAL_STORAGE_SYNC_EVENT, {
        detail: { key, value: nextValue, sourceId: sourceIdRef.current },
      }));
    }
  }, [key]);

  return [storedValue, setValue];
}
