import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { UniversityResult } from '../../types';

const makeUniversity = (name: string, country = 'United States', state: string | null = 'California'): UniversityResult => ({
    name,
    country,
    'state-province': state,
    domains: [`${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.edu`],
    web_pages: [`https://${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.edu`],
});

describe('useUniversityData', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.restoreAllMocks();
    });

    afterEach(() => {
        vi.doUnmock('../../src/data/universities.json');
    });

    it('caches pre-lowercased universities at module scope across hook instances', async () => {
        const mockUniversities: UniversityResult[] = [
            makeUniversity('Stanford University'),
            makeUniversity('Harvard University', 'United States', 'Massachusetts'),
            makeUniversity('Massachusetts Institute of Technology', 'United States', 'Massachusetts'),
        ];
        const loader = vi.fn(() => ({ default: mockUniversities }));
        vi.doMock('../../src/data/universities.json', loader);

        const { useUniversityData } = await import('../useUniversityData');

        const first = renderHook(() => useUniversityData());
        await act(async () => {
            await first.result.current.searchUniversities('stan');
        });

        expect(loader).toHaveBeenCalledTimes(1);
        expect(first.result.current.universitySuggestions.map(u => u.name)).toEqual(['Stanford University']);
        expect(first.result.current.showSuggestions).toBe(true);
        expect(first.result.current.isSearching).toBe(false);

        const second = renderHook(() => useUniversityData());
        const toLowerCaseSpy = vi.spyOn(String.prototype, 'toLowerCase');
        await act(async () => {
            await second.result.current.searchUniversities('HARV');
        });

        // Module dataset is already cached; no second import and university names are not re-lowercased
        expect(loader).toHaveBeenCalledTimes(1);
        expect(toLowerCaseSpy.mock.instances).toContain('HARV');
        expect(toLowerCaseSpy.mock.instances).not.toContain('Stanford University');
        expect(toLowerCaseSpy.mock.instances).not.toContain('Harvard University');
        expect(toLowerCaseSpy.mock.instances).not.toContain('Massachusetts Institute of Technology');
        expect(second.result.current.universitySuggestions.map(u => u.name)).toEqual(['Harvard University']);
        expect(second.result.current.showSuggestions).toBe(true);
    });

    it('deduplicates concurrent dynamic imports while the first load is in flight', async () => {
        let resolveImport!: (value: { default: UniversityResult[] }) => void;
        const importPromise = new Promise<{ default: UniversityResult[] }>((resolve) => {
            resolveImport = resolve;
        });

        const loader = vi.fn(() => importPromise);
        vi.doMock('../../src/data/universities.json', loader);

        const { useUniversityData } = await import('../useUniversityData');
        const hookA = renderHook(() => useUniversityData());
        const hookB = renderHook(() => useUniversityData());

        let searchA!: Promise<void>;
        let searchB!: Promise<void>;
        act(() => {
            searchA = hookA.result.current.searchUniversities('stan');
            searchB = hookB.result.current.searchUniversities('harv');
        });

        resolveImport({
            default: [
                makeUniversity('Stanford University'),
                makeUniversity('Harvard University'),
            ],
        });

        await act(async () => {
            await Promise.all([searchA, searchB]);
        });

        expect(loader).toHaveBeenCalledTimes(1);
        expect(hookA.result.current.universitySuggestions.map(u => u.name)).toEqual(['Stanford University']);
        expect(hookB.result.current.universitySuggestions.map(u => u.name)).toEqual(['Harvard University']);
    });

    it('stops scanning after finding 10 matching universities', async () => {
        const mockUniversities: UniversityResult[] = Array.from({ length: 25 }, (_, i) =>
            makeUniversity(`Alpha University ${i + 1}`)
        );
        vi.doMock('../../src/data/universities.json', () => ({ default: mockUniversities }));

        const { useUniversityData } = await import('../useUniversityData');
        const { result } = renderHook(() => useUniversityData());

        // Warm the cache first
        await act(async () => {
            await result.current.searchUniversities('nonexistent');
        });

        const includesSpy = vi.spyOn(String.prototype, 'includes');
        await act(async () => {
            await result.current.searchUniversities('alpha');
        });

        expect(result.current.universitySuggestions).toHaveLength(10);
        expect(result.current.universitySuggestions[0].name).toBe('Alpha University 1');
        expect(result.current.universitySuggestions[9].name).toBe('Alpha University 10');
        expect(includesSpy).toHaveBeenCalledTimes(10);
    });

    it('clears suggestions immediately when query length drops below 3 and ignores stale async results', async () => {
        let resolveImport!: (value: { default: UniversityResult[] }) => void;
        const importPromise = new Promise<{ default: UniversityResult[] }>((resolve) => {
            resolveImport = resolve;
        });
        vi.doMock('../../src/data/universities.json', () => importPromise);

        const { useUniversityData } = await import('../useUniversityData');
        const { result } = renderHook(() => useUniversityData());

        let pendingSearch!: Promise<void>;
        act(() => {
            pendingSearch = result.current.searchUniversities('stan');
        });
        expect(result.current.isSearching).toBe(true);

        // User clears input below 3 chars before the import resolves
        await act(async () => {
            await result.current.searchUniversities('st');
        });

        expect(result.current.universitySuggestions).toEqual([]);
        expect(result.current.showSuggestions).toBe(false);
        expect(result.current.isSearching).toBe(false);

        resolveImport({
            default: [makeUniversity('Stanford University')],
        });

        await act(async () => {
            await pendingSearch;
        });

        // Stale async result must not repopulate or reopen suggestions
        expect(result.current.universitySuggestions).toEqual([]);
        expect(result.current.showSuggestions).toBe(false);
        expect(result.current.isSearching).toBe(false);
    });

    it('retries loading after a non-array payload or rejected dynamic import', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        let attempt = 0;

        vi.doMock('../../src/data/universities.json', () => {
            attempt += 1;
            if (attempt === 1) {
                return { default: { invalid: true } };
            }
            return { default: [makeUniversity('Stanford University')] };
        });

        const { useUniversityData } = await import('../useUniversityData');
        const { result } = renderHook(() => useUniversityData());

        await act(async () => {
            await result.current.searchUniversities('stan');
        });

        expect(result.current.universitySuggestions).toEqual([]);
        expect(consoleErrorSpy).toHaveBeenCalled();

        // Replace mock with a valid array to simulate retry succeeding
        vi.doUnmock('../../src/data/universities.json');
        vi.doMock('../../src/data/universities.json', () => ({
            default: [makeUniversity('Stanford University')],
        }));

        await act(async () => {
            await result.current.searchUniversities('stan');
        });

        expect(result.current.universitySuggestions.map(u => u.name)).toEqual(['Stanford University']);
        expect(result.current.showSuggestions).toBe(true);
    });

    it('resets cached import promise when dynamic import rejects so subsequent searches retry cleanly', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.doMock('../../src/data/universities.json', () => Promise.reject(new Error('Network error')));

        const { useUniversityData } = await import('../useUniversityData');
        const { result } = renderHook(() => useUniversityData());

        await act(async () => {
            await result.current.searchUniversities('stan');
        });

        expect(result.current.universitySuggestions).toEqual([]);
        expect(consoleErrorSpy).toHaveBeenCalled();

        vi.doUnmock('../../src/data/universities.json');
        vi.doMock('../../src/data/universities.json', () => ({
            default: [makeUniversity('Stanford University')],
        }));

        await act(async () => {
            await result.current.searchUniversities('stan');
        });

        expect(result.current.universitySuggestions.map(u => u.name)).toEqual(['Stanford University']);
        expect(result.current.showSuggestions).toBe(true);
    });
});
