import { useState, useEffect, useCallback, useRef } from 'react';
import { UniversityResult } from '../types';

interface IndexedUniversity {
    uni: UniversityResult;
    lowerName: string;
}

const MAX_SUGGESTIONS = 10;

let cachedUniversities: IndexedUniversity[] | null = null;
let loadUniversitiesPromise: Promise<IndexedUniversity[]> | null = null;

const loadUniversities = (): Promise<IndexedUniversity[]> => {
    if (cachedUniversities !== null) {
        return Promise.resolve(cachedUniversities);
    }

    if (loadUniversitiesPromise === null) {
        loadUniversitiesPromise = (async () => {
            try {
                const module = await import('../src/data/universities.json');
                const data = (module.default || module) as unknown as UniversityResult[];
                if (!Array.isArray(data)) {
                    console.error('Loaded university data is not an array:', data);
                    loadUniversitiesPromise = null;
                    return [];
                }

                const indexed: IndexedUniversity[] = new Array(data.length);
                for (let i = 0; i < data.length; i++) {
                    const uni = data[i];
                    indexed[i] = {
                        uni,
                        lowerName: uni.name.toLowerCase(),
                    };
                }

                cachedUniversities = indexed;
                return indexed;
            } catch (error) {
                console.error('Failed to load universities:', error);
                loadUniversitiesPromise = null;
                return [];
            }
        })();
    }

    return loadUniversitiesPromise;
};

export const useUniversityData = () => {
    const [universitySuggestions, setUniversitySuggestions] = useState<UniversityResult[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const requestIdRef = useRef(0);

    useEffect(() => {
        return () => {
            requestIdRef.current += 1;
        };
    }, []);

    const searchUniversities = useCallback(async (query: string) => {
        const requestId = ++requestIdRef.current;

        if (query.length < 3) {
            setUniversitySuggestions([]);
            setShowSuggestions(false);
            setIsSearching(false);
            return;
        }

        setIsSearching(true);

        try {
            const dataToSearch = cachedUniversities ?? (await loadUniversities());
            if (requestId !== requestIdRef.current) {
                return;
            }

            const lowerQuery = query.toLowerCase();
            const results: UniversityResult[] = [];
            for (let i = 0; i < dataToSearch.length; i++) {
                const entry = dataToSearch[i];
                if (entry.lowerName.includes(lowerQuery)) {
                    results.push(entry.uni);
                    if (results.length === MAX_SUGGESTIONS) {
                        break;
                    }
                }
            }

            setUniversitySuggestions(results);
            setShowSuggestions(true);
        } catch (error) {
            if (requestId !== requestIdRef.current) {
                return;
            }
            console.error('Error searching universities:', error);
        } finally {
            if (requestId === requestIdRef.current) {
                setIsSearching(false);
            }
        }
    }, []);

    return {
        universitySuggestions,
        setUniversitySuggestions,
        showSuggestions,
        setShowSuggestions,
        isSearching,
        searchUniversities
    };
};
