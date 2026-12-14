import React, { useEffect, useState } from 'react';
import { readJsonFromStorage, writeJsonToStorageOrThrow } from '../utils/browserStorage';

type StorageListener = (value: unknown) => void;
const keyListeners = new Map<string, Set<StorageListener>>();

function subscribeKey(key: string, listener: StorageListener): () => void {
  let set = keyListeners.get(key);
  if (!set) {
    set = new Set();
    keyListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      keyListeners.delete(key);
    }
  };
}

function notifyKey(key: string, value: unknown): void {
  const set = keyListeners.get(key);
  if (!set) return;
  set.forEach(listener => listener(value));
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    const item = readJsonFromStorage<T>(key);
    return item ?? initialValue;
  });

  useEffect(() => {
    return subscribeKey(key, (next) => {
      setStoredValue(next as T);
    });
  }, [key]);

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
      notifyKey(key, nextValue);
      return nextValue;
    });
  }, [key]);

  return [storedValue, setValue];
}
