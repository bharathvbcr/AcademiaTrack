import { render, fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useKeyboardShortcuts } from '../useKeyboardShortcuts';
import { CommandProvider, useCommandRegistry } from '../../contexts/CommandContext';
import React, { useEffect } from 'react';

const ShortcutTester: React.FC<{ extra?: { [key: string]: () => void } }> = ({ extra }) => {
    useKeyboardShortcuts(extra);
    return <div data-testid="tester">Shortcut Tester</div>;
};

const CommandInjector: React.FC<{
    id: string;
    shortcut: string;
    alternateShortcuts?: string[];
    execute: () => void;
}> = ({ id, shortcut, alternateShortcuts, execute }) => {
    const { registerCommand } = useCommandRegistry();
    useEffect(() => {
        registerCommand({
            id,
            title: 'Test Command',
            group: 'Test',
            type: 'action',
            icon: 'test',
            shortcut,
            alternateShortcuts,
            execute,
        });
    }, [id, shortcut, alternateShortcuts, execute, registerCommand]);
    return null;
};

describe('useKeyboardShortcuts', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('triggers command from registry', () => {
        const mockExecute = vi.fn();
        render(
            <CommandProvider>
                <CommandInjector id="cmd-1" shortcut="Ctrl+K" execute={mockExecute} />
                <ShortcutTester />
            </CommandProvider>
        );

        fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
        expect(mockExecute).toHaveBeenCalled();
    });

    it('triggers extra shortcuts', () => {
        const mockExtra = vi.fn();
        render(
            <CommandProvider>
                <ShortcutTester extra={{ 'Ctrl+Shift+X': mockExtra }} />
            </CommandProvider>
        );

        fireEvent.keyDown(window, { key: 'x', ctrlKey: true, shiftKey: true });
        expect(mockExtra).toHaveBeenCalled();
    });

    it('extra shortcuts override registry', () => {
        const mockRegistry = vi.fn();
        const mockExtra = vi.fn();
        render(
            <CommandProvider>
                <CommandInjector id="cmd-1" shortcut="Ctrl+K" execute={mockRegistry} />
                <ShortcutTester extra={{ 'Ctrl+K': mockExtra }} />
            </CommandProvider>
        );

        fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
        expect(mockExtra).toHaveBeenCalled();
        expect(mockRegistry).not.toHaveBeenCalled();
    });

    it('does not trigger when typing in input', () => {
        const mockExecute = vi.fn();
        render(
            <CommandProvider>
                <CommandInjector id="cmd-1" shortcut="Ctrl+K" execute={mockExecute} />
                <ShortcutTester />
                <input data-testid="test-input" />
            </CommandProvider>
        );

        const input = screen.getByTestId('test-input');
        input.focus();
        fireEvent.keyDown(input, { key: 'k', ctrlKey: true });
        
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('triggers command via alternateShortcuts for Ctrl+Shift+Z and Cmd+Shift+Z', () => {
        const mockRedo = vi.fn();
        render(
            <CommandProvider>
                <CommandInjector
                    id="redo"
                    shortcut="Ctrl+Y"
                    alternateShortcuts={['Ctrl+Shift+Z']}
                    execute={mockRedo}
                />
                <ShortcutTester />
            </CommandProvider>
        );

        fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
        expect(mockRedo).toHaveBeenCalledTimes(1);

        fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });
        expect(mockRedo).toHaveBeenCalledTimes(2);

        fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
        expect(mockRedo).toHaveBeenCalledTimes(3);
    });

    it('does not trigger Ctrl/Cmd+Shift+Z alternate shortcut when focused inside an input', () => {
        const mockRedo = vi.fn();
        render(
            <CommandProvider>
                <CommandInjector
                    id="redo"
                    shortcut="Ctrl+Y"
                    alternateShortcuts={['Ctrl+Shift+Z']}
                    execute={mockRedo}
                />
                <ShortcutTester />
                <input data-testid="redo-input" />
                <textarea data-testid="redo-textarea" />
            </CommandProvider>
        );

        const input = screen.getByTestId('redo-input');
        input.focus();
        fireEvent.keyDown(input, { key: 'Z', ctrlKey: true, shiftKey: true });
        fireEvent.keyDown(input, { key: 'z', metaKey: true, shiftKey: true });

        const textarea = screen.getByTestId('redo-textarea');
        textarea.focus();
        fireEvent.keyDown(textarea, { key: 'Z', ctrlKey: true, shiftKey: true });

        expect(mockRedo).not.toHaveBeenCalled();
    });
});
