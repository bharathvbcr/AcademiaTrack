import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCorruptStorageBackup,
  getCorruptStorageBackup,
  getLocalStorage,
  getStorageItem,
  readJsonFromStorage,
  removeStorageItem,
  setStorageItem,
  writeJsonToStorage,
} from '../browserStorage';

describe('browserStorage', () => {
  const originalWindowStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindowStorage) {
      Object.defineProperty(window, 'localStorage', originalWindowStorage);
    }
    window.localStorage.clear();
  });

  it('reads and writes JSON values when storage is available', () => {
    expect(writeJsonToStorage('settings', { theme: 'dark' })).toBe(true);
    expect(readJsonFromStorage<{ theme: string }>('settings')).toEqual({ theme: 'dark' });
  });

  it('removes malformed JSON entries instead of throwing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.localStorage.setItem('broken', '{');

    expect(readJsonFromStorage('broken')).toBeNull();
    expect(window.localStorage.getItem('broken')).toBeNull();
    expect(window.localStorage.getItem('broken__corrupt')).toBe('{');
  });

  it('reports corrupt backup creation and pre-existing backups via callback', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onCorruptBackup = vi.fn();

    window.localStorage.setItem('phd-applications', '{bad');
    expect(readJsonFromStorage('phd-applications', { onCorruptBackup })).toBeNull();
    expect(onCorruptBackup).toHaveBeenCalledWith('phd-applications__corrupt');
    expect(getCorruptStorageBackup('phd-applications')).toBe('{bad');

    // Subsequent read when primary key is cleared still reports existing __corrupt key
    onCorruptBackup.mockClear();
    expect(readJsonFromStorage('phd-applications', { onCorruptBackup })).toBeNull();
    expect(onCorruptBackup).toHaveBeenCalledWith('phd-applications__corrupt');

    // Clearing the backup stops further notifications
    expect(clearCorruptStorageBackup('phd-applications')).toBe(true);
    onCorruptBackup.mockClear();
    expect(readJsonFromStorage('phd-applications', { onCorruptBackup })).toBeNull();
    expect(onCorruptBackup).not.toHaveBeenCalled();
  });

  it('returns safe fallbacks when storage APIs are unavailable', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {},
    });

    expect(getLocalStorage()).toBeNull();
    expect(getStorageItem('missing')).toBeNull();
    expect(setStorageItem('key', 'value')).toBe(false);
    expect(removeStorageItem('key')).toBe(false);
  });
});
