import React, { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UniversitySearchInput from '../UniversitySearchInput';
import type { UniversityResult } from '../../types';

const mockSearchUniversities = vi.fn();
const mockSetShowSuggestions = vi.fn();
let mockSuggestions: UniversityResult[] = [];
let mockShowSuggestions = false;

vi.mock('../../hooks/useUniversityData', () => ({
    useUniversityData: () => ({
        universitySuggestions: mockSuggestions,
        setUniversitySuggestions: vi.fn(),
        showSuggestions: mockShowSuggestions,
        setShowSuggestions: mockSetShowSuggestions,
        isSearching: false,
        searchUniversities: mockSearchUniversities,
    }),
}));

const stanford: UniversityResult = {
    name: 'Stanford University',
    country: 'United States',
    'state-province': 'California',
    domains: ['stanford.edu'],
    web_pages: ['https://stanford.edu'],
};

const harvard: UniversityResult = {
    name: 'Harvard University',
    country: 'United States',
    'state-province': 'Massachusetts',
    domains: ['harvard.edu'],
    web_pages: ['https://harvard.edu'],
};

const ControlledWrapper: React.FC<{
    initialValue?: string;
    onChangeSpy?: (value: string) => void;
    onSelectSpy?: (uni: UniversityResult) => void;
}> = ({ initialValue = '', onChangeSpy, onSelectSpy }) => {
    const [value, setValue] = useState(initialValue);
    return (
        <UniversitySearchInput
            value={value}
            onChange={(e) => {
                setValue(e.target.value);
                onChangeSpy?.(e.target.value);
            }}
            onSelect={(uni) => {
                setValue(uni.name);
                onSelectSpy?.(uni);
            }}
        />
    );
};

describe('UniversitySearchInput', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        mockSuggestions = [];
        mockShowSuggestions = false;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('debounces searchUniversities by 150ms while invoking onChange immediately', () => {
        const onChangeSpy = vi.fn();
        render(<ControlledWrapper onChangeSpy={onChangeSpy} />);

        const input = screen.getByPlaceholderText('Type to search...') as HTMLInputElement;

        fireEvent.change(input, { target: { value: 'sta' } });
        fireEvent.change(input, { target: { value: 'stan' } });
        fireEvent.change(input, { target: { value: 'stanford un' } });

        expect(onChangeSpy).toHaveBeenCalledTimes(3);
        expect(input.value).toBe('stanford un');
        expect(mockSearchUniversities).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(149);
        });
        expect(mockSearchUniversities).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(mockSearchUniversities).toHaveBeenCalledTimes(1);
        expect(mockSearchUniversities).toHaveBeenCalledWith('stanford un');
    });

    it('cancels pending debounce timer and calls searchUniversities immediately when input drops below 3 characters', () => {
        render(<ControlledWrapper />);
        const input = screen.getByPlaceholderText('Type to search...');

        fireEvent.change(input, { target: { value: 'stan' } });
        expect(mockSearchUniversities).not.toHaveBeenCalled();

        // Clear below 3 characters before 150ms elapses
        fireEvent.change(input, { target: { value: 'st' } });
        expect(mockSearchUniversities).toHaveBeenCalledTimes(1);
        expect(mockSearchUniversities).toHaveBeenCalledWith('st');

        // Advancing timers should not fire the cancelled 'stan' search
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(mockSearchUniversities).toHaveBeenCalledTimes(1);
    });

    it('cancels pending debounce timer when selecting a suggestion', () => {
        mockSuggestions = [stanford, harvard];
        mockShowSuggestions = true;
        const onSelectSpy = vi.fn();

        render(<ControlledWrapper initialValue="stan" onSelectSpy={onSelectSpy} />);
        const input = screen.getByPlaceholderText('Type to search...');

        // Queue a debounced search
        fireEvent.change(input, { target: { value: 'stanf' } });
        expect(mockSearchUniversities).not.toHaveBeenCalled();

        // Select a suggestion before debounce fires
        fireEvent.click(screen.getByText('Stanford University'));

        expect(onSelectSpy).toHaveBeenCalledWith(stanford);
        expect(mockSetShowSuggestions).toHaveBeenCalledWith(false);

        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(mockSearchUniversities).not.toHaveBeenCalled();
    });

    it('cancels pending debounce timer on unmount', () => {
        const { unmount } = render(<ControlledWrapper />);
        const input = screen.getByPlaceholderText('Type to search...');

        fireEvent.change(input, { target: { value: 'stanford' } });
        unmount();

        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(mockSearchUniversities).not.toHaveBeenCalled();
    });

    it('does not trigger search or open dropdown on mount when initialized with an existing university name', () => {
        render(<ControlledWrapper initialValue="Stanford University" />);

        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(mockSearchUniversities).not.toHaveBeenCalled();
        expect(mockSetShowSuggestions).not.toHaveBeenCalled();
        expect(screen.getByText('New')).toBeInTheDocument();
    });

    it('preserves keyboard navigation and Escape handling', () => {
        mockSuggestions = [stanford, harvard];
        mockShowSuggestions = true;
        const onSelectSpy = vi.fn();

        render(<ControlledWrapper initialValue="uni" onSelectSpy={onSelectSpy} />);
        const input = screen.getByPlaceholderText('Type to search...');

        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(onSelectSpy).toHaveBeenCalledWith(harvard);
        expect(mockSetShowSuggestions).toHaveBeenCalledWith(false);

        fireEvent.keyDown(input, { key: 'Escape' });
        expect(mockSetShowSuggestions).toHaveBeenCalledWith(false);
    });
});
