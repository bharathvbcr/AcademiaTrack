import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatWithSemanticLayer } from '../chat';
import { ollamaProvider } from '../ollama';
import { AISettings, ChatMessage } from '../types';

const baseSettings: AISettings = {
    enabled: true,
    provider: 'ollama',
    baseUrl: 'http://localhost:11434',
    model: 'llama3.1',
    temperature: 0.5,
    semanticEnabled: true,
};

const messages: ChatMessage[] = [
    { role: 'system', content: 'You are helpful.' },
    { role: 'user', content: 'Summarize my portfolio.' },
];

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream({
        start(controller) {
            for (const c of chunks) controller.enqueue(encoder.encode(c));
            controller.close();
        },
    });
}

function semanticSseBody(response: string, cacheHit = true): ReadableStream<Uint8Array> {
    const meta = {
        type: 'done',
        response,
        cache_hit: cacheHit,
        model_id: 'cache',
        semantic_latency_ms: 4.2,
        breakdown_ms: { embed: 1.0 },
        cache_similarity: 0.99,
    };
    return streamOf([
        `data: ${JSON.stringify({ type: 'token', content: response })}\n\n`,
        `data: ${JSON.stringify(meta)}\n\n`,
    ]);
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('chatWithSemanticLayer', () => {
    it('uses semantic sidecar stream when healthy and enabled', async () => {
        const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
            if (url.endsWith('/health')) {
                return new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 });
            }
            expect(url).toContain('/v1/chat/stream');
            const body = JSON.parse(init?.body as string);
            expect(body.model).toBe('llama3.1');
            expect(body.messages).toEqual(messages);
            return new Response(semanticSseBody('Cached portfolio summary.'), { status: 200 });
        });
        vi.stubGlobal('fetch', fetchMock);

        const tokens: string[] = [];
        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            onToken: (d) => tokens.push(d),
        });

        expect(full).toBe('Cached portfolio summary.');
        expect(tokens.join('')).toBe(full);
        expect(fetchMock).toHaveBeenCalled();
    });

    it('uses JSON chat endpoint when streaming callback is omitted', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (url.endsWith('/health')) {
                return new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 });
            }
            expect(url).toContain('/v1/chat');
            expect(url).not.toContain('/stream');
            return new Response(
                JSON.stringify({
                    response: 'Direct JSON answer.',
                    cache_hit: false,
                    model_id: 'llama3.1',
                    semantic_latency_ms: 10,
                    breakdown_ms: {},
                    cache_similarity: 0,
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, { messages });
        expect(full).toBe('Direct JSON answer.');
    });

    it('falls back to direct provider when sidecar health fails', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                if (url.endsWith('/health')) {
                    return new Response(JSON.stringify({ enabled: false, ready: false }), { status: 200 });
                }
                throw new Error('should not call chat endpoint');
            }),
        );

        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Direct answer');

        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, { messages });
        expect(full).toBe('Direct answer');
        expect(providerChat).toHaveBeenCalledOnce();
    });

    it('waits briefly for sidecar warmup before falling back', async () => {
        let healthCalls = 0;
        const fetchMock = vi.fn(async (url: string) => {
            if (url.endsWith('/health')) {
                healthCalls += 1;
                if (healthCalls < 3) {
                    return new Response(JSON.stringify({ enabled: true, ready: false }), { status: 200 });
                }
                return new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 });
            }
            return new Response(
                JSON.stringify({
                    response: 'Warmup answer.',
                    cache_hit: false,
                    model_id: 'llama3.1',
                    semantic_latency_ms: 10,
                    breakdown_ms: {},
                    cache_similarity: 0,
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, { messages });
        expect(full).toBe('Warmup answer.');
        expect(healthCalls).toBeGreaterThanOrEqual(3);
    });

    it('skips semantic layer for non-Ollama providers', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Direct');

        await chatWithSemanticLayer(
            ollamaProvider,
            { ...baseSettings, provider: 'openai-compatible', semanticEnabled: true },
            { messages },
        );

        expect(fetchMock).not.toHaveBeenCalled();
        expect(providerChat).toHaveBeenCalledOnce();
    });

    it('falls back quickly after a single /health probe when sidecar is unreachable', async () => {
        let healthCalls = 0;
        const fetchMock = vi.fn(async (url: string) => {
            if (url.endsWith('/health')) {
                healthCalls += 1;
                throw new TypeError('Failed to fetch');
            }
            throw new Error('should not call semantic chat endpoint');
        });
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Fast fallback');

        const start = performance.now();
        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, { messages });
        const elapsedMs = performance.now() - start;

        expect(full).toBe('Fast fallback');
        expect(healthCalls).toBe(1);
        expect(elapsedMs).toBeLessThan(50);
        expect(providerChat).toHaveBeenCalledOnce();
    });

    it('reuses semanticStatus.ready to call /v1/chat/stream with zero /health probes', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            expect(url).toContain('/v1/chat/stream');
            expect(url).not.toContain('/health');
            return new Response(semanticSseBody('Ready cached stream.'), { status: 200 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Direct');

        const tokens: string[] = [];
        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            onToken: (d) => tokens.push(d),
            semanticStatus: {
                desired: true,
                health: { enabled: true, ready: true },
                sidecar: null,
                ready: true,
                label: 'Ready',
            },
        });

        expect(full).toBe('Ready cached stream.');
        expect(tokens.join('')).toBe('Ready cached stream.');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(providerChat).not.toHaveBeenCalled();
    });

    it('falls back to direct provider when semanticStatus.ready stream returns 503', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            expect(url).toContain('/v1/chat/stream');
            expect(url).not.toContain('/health');
            return new Response('Service Unavailable', { status: 503 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Fallback after 503');

        const metaCalls: Array<{ viaSemanticLayer: boolean }> = [];
        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            onToken: () => {},
            onMeta: (m) => metaCalls.push(m),
            semanticStatus: {
                desired: true,
                health: { enabled: true, ready: true },
                sidecar: null,
                ready: true,
                label: 'Ready',
            },
        });

        expect(full).toBe('Fallback after 503');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(providerChat).toHaveBeenCalledOnce();
        expect(metaCalls).toEqual([{ viaSemanticLayer: false }]);
    });

    it('skips probing and semantic chat when semanticStatus reports health.enabled === false', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Direct when disabled');

        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            semanticStatus: {
                desired: true,
                health: { enabled: false, ready: false },
                sidecar: null,
                ready: false,
                label: 'Sidecar disabled',
            },
        });

        expect(full).toBe('Direct when disabled');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(providerChat).toHaveBeenCalledOnce();
    });

    it('keeps waiting for unreachable sidecar when sidecar phase is starting', async () => {
        let healthCalls = 0;
        const fetchMock = vi.fn(async (url: string) => {
            if (url.endsWith('/health')) {
                healthCalls += 1;
                if (healthCalls < 2) {
                    throw new TypeError('Connection refused');
                }
                return new Response(JSON.stringify({ enabled: true, ready: true }), { status: 200 });
            }
            return new Response(
                JSON.stringify({
                    response: 'Started sidecar answer.',
                    cache_hit: false,
                    model_id: 'llama3.1',
                    semantic_latency_ms: 12,
                    breakdown_ms: {},
                    cache_similarity: 0,
                }),
                { status: 200 },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const full = await chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            semanticStatus: {
                desired: true,
                health: null,
                sidecar: {
                    phase: 'starting',
                    port: 8765,
                    spawnedByApp: true,
                    healthEnabled: false,
                    healthReady: false,
                },
                ready: false,
                label: 'Starting sidecar…',
            },
        });

        expect(full).toBe('Started sidecar answer.');
        expect(healthCalls).toBe(2);
    });

    it('propagates caller AbortError during health probe without falling back', async () => {
        const controller = new AbortController();
        const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    reject(new DOMException('Aborted', 'AbortError'));
                });
            });
        });
        vi.stubGlobal('fetch', fetchMock);
        const providerChat = vi.spyOn(ollamaProvider, 'chat').mockResolvedValue('Should not run');

        const promise = chatWithSemanticLayer(ollamaProvider, baseSettings, {
            messages,
            signal: controller.signal,
        });
        controller.abort();

        await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
        expect(providerChat).not.toHaveBeenCalled();
    });
});

describe('semanticBridge message routing', () => {
    it('resolveSemanticEnabled respects settings override', async () => {
        const { resolveSemanticEnabled, readBuildTimeSemanticDefault } = await import('../semanticBridge');
        expect(resolveSemanticEnabled({ ...baseSettings, semanticEnabled: false })).toBe(false);
        expect(resolveSemanticEnabled({ ...baseSettings, semanticEnabled: true })).toBe(true);
        expect(readBuildTimeSemanticDefault()).toBe(true);
    });

    it('probeSemanticHealth aborts a hung /health request at the per-request timeout', async () => {
        const { probeSemanticHealth } = await import('../semanticBridge');
        let observedSignal: AbortSignal | undefined;
        const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
            observedSignal = init?.signal ?? undefined;
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    reject(new DOMException('Aborted', 'AbortError'));
                });
            });
        });
        vi.stubGlobal('fetch', fetchMock);

        const start = performance.now();
        const result = await probeSemanticHealth('http://127.0.0.1:8765', undefined, 40);
        const elapsedMs = performance.now() - start;

        expect(result).toBeNull();
        expect(observedSignal?.aborted).toBe(true);
        expect(elapsedMs).toBeGreaterThanOrEqual(30);
        expect(elapsedMs).toBeLessThan(300);
    });

    it('consumeSemanticSseStream parses token and done events', async () => {
        const { consumeSemanticSseStream } = await import('../semanticBridge');
        const tokens: string[] = [];
        const result = await consumeSemanticSseStream(
            semanticSseBody('Hello stream'),
            undefined,
            (delta) => tokens.push(delta),
        );
        expect(tokens.join('')).toBe('Hello stream');
        expect(result.response).toBe('Hello stream');
        expect(result.cache_hit).toBe(true);
    });
});
