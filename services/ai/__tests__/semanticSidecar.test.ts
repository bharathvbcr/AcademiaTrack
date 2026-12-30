import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AISettings } from '../types';

const invoke = vi.hoisted(() => vi.fn());
const listen = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
    invoke,
}));

vi.mock('@tauri-apps/api/event', () => ({
    listen,
}));

vi.mock('../../../lib/desktopBridge', () => ({
    isTauriRuntime: vi.fn(() => true),
}));

const baseSettings: AISettings = {
    enabled: true,
    provider: 'ollama',
    baseUrl: 'http://localhost:11434',
    model: 'llama3.1',
    temperature: 0.5,
    semanticEnabled: true,
};

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    invoke.mockReset();
    listen.mockReset();
});

describe('semanticSidecar runtime status', () => {
    it('buildSemanticRuntimeStatus marks ready when health is enabled and ready', async () => {
        const { buildSemanticRuntimeStatus } = await import('../semanticSidecar');
        const status = buildSemanticRuntimeStatus(
            baseSettings,
            { enabled: true, ready: true },
            {
                phase: 'running',
                port: 8765,
                spawnedByApp: true,
                healthEnabled: true,
                healthReady: true,
            },
        );
        expect(status.ready).toBe(true);
        expect(status.label).toContain('Ready');
    });

    it('formatSemanticRuntimeLabel surfaces sidecar errors', async () => {
        const { buildSemanticRuntimeStatus } = await import('../semanticSidecar');
        const status = buildSemanticRuntimeStatus(baseSettings, null, {
            phase: 'failed',
            port: 8765,
            spawnedByApp: false,
            error: 'Python not found',
            healthEnabled: false,
            healthReady: false,
        });
        expect(status.label).toBe('Python not found');
    });

    it('shouldManageSemanticSidecar requires desktop + ollama + toggle', async () => {
        const bridge = await import('../../../lib/desktopBridge');
        vi.mocked(bridge.isTauriRuntime).mockReturnValue(false);
        const { shouldManageSemanticSidecar } = await import('../semanticSidecar');
        expect(shouldManageSemanticSidecar(baseSettings)).toBe(false);

        vi.mocked(bridge.isTauriRuntime).mockReturnValue(true);
        expect(shouldManageSemanticSidecar({ ...baseSettings, semanticEnabled: false })).toBe(false);
        expect(shouldManageSemanticSidecar({ ...baseSettings, provider: 'openai-compatible' })).toBe(
            false,
        );
        expect(shouldManageSemanticSidecar(baseSettings)).toBe(true);
    });

    it('invokeStartSemanticSidecar forwards port parsed from base URL', async () => {
        invoke.mockResolvedValue({
            phase: 'running',
            port: 8765,
            spawned_by_app: true,
            health_enabled: true,
            health_ready: true,
        });

        const { invokeStartSemanticSidecar } = await import('../semanticSidecar');
        const status = await invokeStartSemanticSidecar({
            ...baseSettings,
            semanticBaseUrl: 'http://127.0.0.1:8765',
        });

        expect(invoke).toHaveBeenCalledWith('start_semantic_sidecar', { port: 8765 });
        expect(status?.phase).toBe('running');
        expect(status?.spawnedByApp).toBe(true);
    });
});

describe('refreshSemanticRuntimeStatus', () => {
    it('combines health probe and Tauri status', async () => {
        invoke.mockResolvedValue({
            phase: 'external',
            port: 8765,
            spawned_by_app: false,
            health_enabled: true,
            health_ready: true,
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 }),
            ),
        );

        const { refreshSemanticRuntimeStatus } = await import('../semanticSidecar');
        const status = await refreshSemanticRuntimeStatus(baseSettings);

        expect(status.ready).toBe(true);
        expect(status.sidecar?.phase).toBe('external');
        expect(status.label).toContain('external sidecar');
    });
});

describe('useSemanticSidecar event-driven desktop and browser fallback behavior', () => {
    it('does zero IPC, fetch, timer, or re-render work when AI is disabled in Tauri', async () => {
        const bridge = await import('../../../lib/desktopBridge');
        vi.mocked(bridge.isTauriRuntime).mockReturnValue(true);

        const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        const { useSemanticSidecar } = await import('../../../hooks/useSemanticSidecar');

        let renders = 0;
        const disabledSettings: AISettings = { ...baseSettings, enabled: false };
        const { result } = renderHook(() => {
            renders += 1;
            return useSemanticSidecar(disabledSettings);
        });

        await act(async () => {
            await Promise.resolve();
        });

        expect(result.current.semanticStatus.desired).toBe(false);
        expect(result.current.semanticStatus.label).toBe('Off');
        expect(invoke).not.toHaveBeenCalled();
        expect(listen).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(setIntervalSpy).not.toHaveBeenCalled();
        expect(renders).toBe(1);
    });

    it('uses Tauri push events with zero polling timers and skips duplicate re-renders', async () => {
        const bridge = await import('../../../lib/desktopBridge');
        vi.mocked(bridge.isTauriRuntime).mockReturnValue(true);

        const { getSemanticAuthToken, setSemanticAuthToken } = await import('../semanticBridge');
        setSemanticAuthToken(null);

        let eventHandler: ((event: { payload: Record<string, unknown> }) => void) | undefined;
        const unlisten = vi.fn();
        listen.mockImplementation(async (_eventName, cb) => {
            eventHandler = cb;
            return unlisten;
        });

        const startingPayload = {
            phase: 'starting',
            port: 8765,
            spawned_by_app: true,
            pid: 9001,
            error: null,
            health_enabled: false,
            health_ready: false,
            auth_token: 'session-token-1',
        };
        invoke.mockImplementation(async (cmd: string) => {
            if (cmd === 'start_semantic_sidecar') return startingPayload;
            if (cmd === 'stop_semantic_sidecar') {
                return {
                    phase: 'stopped',
                    port: 8765,
                    spawned_by_app: false,
                    pid: null,
                    error: null,
                    health_enabled: false,
                    health_ready: false,
                    auth_token: null,
                };
            }
            return startingPayload;
        });

        const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        const { useSemanticSidecar } = await import('../../../hooks/useSemanticSidecar');

        let renders = 0;
        const { result, rerender, unmount } = renderHook(
            ({ settings }: { settings: AISettings }) => {
                renders += 1;
                return useSemanticSidecar(settings);
            },
            { initialProps: { settings: baseSettings } },
        );

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(result.current.semanticStatus.sidecar?.phase).toBe('starting');
        expect(result.current.semanticStatus.label).toBe('Starting sidecar…');
        expect(getSemanticAuthToken()).toBe('session-token-1');

        // Zero timers, zero HTTP /health fetches, zero get_semantic_sidecar_status polls.
        expect(setIntervalSpy).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(invoke).toHaveBeenCalledWith('start_semantic_sidecar', { port: 8765 });

        const rendersAfterStart = renders;

        // Duplicate starting event should not trigger a re-render.
        act(() => {
            eventHandler?.({ payload: { ...startingPayload } });
        });
        expect(renders).toBe(rendersAfterStart);

        // Transition to running updates status and keeps token synced.
        const runningPayload = {
            ...startingPayload,
            phase: 'running',
            health_enabled: true,
            health_ready: true,
        };
        act(() => {
            eventHandler?.({ payload: runningPayload });
        });

        expect(result.current.semanticStatus.ready).toBe(true);
        expect(result.current.semanticStatus.label).toBe('Ready · started by app');
        expect(getSemanticAuthToken()).toBe('session-token-1');
        const rendersAfterRunning = renders;

        // Duplicate running event should not trigger a re-render.
        act(() => {
            eventHandler?.({ payload: { ...runningPayload } });
        });
        expect(renders).toBe(rendersAfterRunning);

        // Crash event clears auth token and surfaces failure.
        act(() => {
            eventHandler?.({
                payload: {
                    phase: 'failed',
                    port: 8765,
                    spawned_by_app: false,
                    pid: null,
                    error: 'Semantic sidecar exited unexpectedly.',
                    health_enabled: false,
                    health_ready: false,
                    auth_token: null,
                },
            });
        });

        expect(result.current.semanticStatus.ready).toBe(false);
        expect(result.current.semanticStatus.label).toBe('Semantic sidecar exited unexpectedly.');
        expect(getSemanticAuthToken()).toBeNull();

        // Disabling AI stops the sidecar and unsubscribes from events.
        rerender({ settings: { ...baseSettings, enabled: false } });
        await waitFor(() => {
            expect(invoke).toHaveBeenCalledWith('stop_semantic_sidecar');
        });
        expect(unlisten).toHaveBeenCalledTimes(1);
        expect(result.current.semanticStatus.label).toBe('Off');
        expect(fetchMock).not.toHaveBeenCalled();

        unmount();
    });

    it('polls /health conditionally and pauses when hidden in non-Tauri browser runtime', async () => {
        vi.useFakeTimers();
        const bridge = await import('../../../lib/desktopBridge');
        vi.mocked(bridge.isTauriRuntime).mockReturnValue(false);

        const fetchMock = vi.fn(async () =>
            new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);

        let visibilityState: DocumentVisibilityState = 'visible';
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => visibilityState,
        });

        const { useSemanticSidecar } = await import('../../../hooks/useSemanticSidecar');

        let renders = 0;
        const { result, unmount } = renderHook(() => {
            renders += 1;
            return useSemanticSidecar(baseSettings);
        });

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.current.semanticStatus.ready).toBe(true);
        const rendersAfterInitial = renders;

        // Next poll with identical payload must not cause a re-render.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(4000);
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(renders).toBe(rendersAfterInitial);

        // Hide the tab: polling must pause.
        visibilityState = 'hidden';
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(12000);
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);

        // Show the tab again: refreshes immediately and resumes polling.
        visibilityState = 'visible';
        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'));
            await Promise.resolve();
        });
        expect(fetchMock).toHaveBeenCalledTimes(3);

        unmount();
    });
});
