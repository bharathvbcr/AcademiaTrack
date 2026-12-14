import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauriRuntime } from '../lib/desktopBridge';
import { AISettings } from '../services/ai';
import {
    areSemanticRuntimeStatusesEqual,
    buildSemanticRuntimeStatus,
    buildSemanticRuntimeStatusFromSidecar,
    invokeGetSemanticSidecarStatus,
    invokeStartSemanticSidecar,
    invokeStopSemanticSidecar,
    isSemanticRoutingDesired,
    refreshSemanticRuntimeStatus,
    SemanticRuntimeStatus,
    subscribeSemanticSidecarStatus,
} from '../services/ai/semanticSidecar';

const POLL_MS = 4000;

const IDLE_STATUS: SemanticRuntimeStatus = {
    desired: false,
    health: null,
    sidecar: null,
    ready: false,
    label: 'Off',
};

function isDocumentVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

/**
 * Keeps the Tauri-managed semantic sidecar aligned with AI settings and exposes
 * live readiness for the settings UI and chat routing.
 */
export function useSemanticSidecar(settings: AISettings) {
    const [status, setStatus] = useState<SemanticRuntimeStatus>(IDLE_STATUS);
    const statusRef = useRef<SemanticRuntimeStatus>(IDLE_STATUS);
    const requestIdRef = useRef(0);
    const wasManagingRef = useRef(false);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;

    const setStatusIfChanged = useCallback((next: SemanticRuntimeStatus) => {
        if (areSemanticRuntimeStatusesEqual(statusRef.current, next)) {
            return;
        }
        statusRef.current = next;
        setStatus(next);
    }, []);

    const refresh = useCallback(async () => {
        const requestId = requestIdRef.current + 1;
        requestIdRef.current = requestId;
        const next = await refreshSemanticRuntimeStatus(settings).catch(() =>
            buildSemanticRuntimeStatus(settings, null, null),
        );
        if (requestIdRef.current === requestId) {
            setStatusIfChanged(next);
        }
        return next;
    }, [settings, setStatusIfChanged]);

    useEffect(() => {
        let cancelled = false;
        const settingsSnapshot = settingsRef.current;
        const desired = isSemanticRoutingDesired(settingsSnapshot);

        if (!desired) {
            if (wasManagingRef.current) {
                wasManagingRef.current = false;
                void invokeStopSemanticSidecar().catch(() => null);
            }
            setStatusIfChanged(IDLE_STATUS);
            return () => {
                cancelled = true;
            };
        }

        if (isTauriRuntime()) {
            wasManagingRef.current = true;
            let unlisten: (() => void) | null = null;

            const startTauriSubscription = async () => {
                const unsubscribe = await subscribeSemanticSidecarStatus((sidecar) => {
                    if (cancelled) return;
                    setStatusIfChanged(
                        buildSemanticRuntimeStatusFromSidecar(settingsRef.current, sidecar),
                    );
                }).catch(() => () => {});

                if (cancelled) {
                    unsubscribe();
                    return;
                }
                unlisten = unsubscribe;

                const started = await invokeStartSemanticSidecar(settingsSnapshot).catch(
                    () => null,
                );
                if (cancelled) return;

                if (started) {
                    setStatusIfChanged(
                        buildSemanticRuntimeStatusFromSidecar(settingsRef.current, started),
                    );
                    return;
                }

                // Fall back to a single hydration call if start failed unexpectedly.
                const hydrated = await invokeGetSemanticSidecarStatus(settingsSnapshot).catch(
                    () => null,
                );
                if (!cancelled) {
                    setStatusIfChanged(
                        buildSemanticRuntimeStatusFromSidecar(settingsRef.current, hydrated),
                    );
                }
            };

            void startTauriSubscription();

            return () => {
                cancelled = true;
                if (unlisten) {
                    unlisten();
                    unlisten = null;
                }
            };
        }

        // Plain browser development fallback: conditional, visibility-aware HTTP polling.
        wasManagingRef.current = false;
        let interval: ReturnType<typeof setInterval> | undefined;

        const pollOnce = () => {
            void refreshSemanticRuntimeStatus(settingsRef.current)
                .then((next) => {
                    if (!cancelled) {
                        setStatusIfChanged(next);
                    }
                })
                .catch(() => {});
        };

        const stopPolling = () => {
            if (interval !== undefined) {
                clearInterval(interval);
                interval = undefined;
            }
        };

        const startPolling = () => {
            if (interval === undefined && isDocumentVisible()) {
                interval = setInterval(() => {
                    if (isDocumentVisible()) {
                        pollOnce();
                    }
                }, POLL_MS);
            }
        };

        const handleVisibilityChange = () => {
            if (isDocumentVisible()) {
                pollOnce();
                startPolling();
            } else {
                stopPolling();
            }
        };

        if (isDocumentVisible()) {
            pollOnce();
            startPolling();
        }

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        return () => {
            cancelled = true;
            stopPolling();
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
        };
    }, [
        settings.enabled,
        settings.provider,
        settings.semanticEnabled,
        settings.semanticBaseUrl,
        setStatusIfChanged,
    ]);

    return { semanticStatus: status, refreshSemanticStatus: refresh };
}

export type UseSemanticSidecarReturn = ReturnType<typeof useSemanticSidecar>;
