import '@testing-library/jest-dom';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// The first <App /> mount in a file can take over a second on a loaded CI runner,
// which is past the 1000 ms default for findBy* and waitFor. Passing queries still
// return at once, and this stays below Vitest's 5000 ms test timeout.
configure({ asyncUtilTimeout: 4000 });

const openModalDialogs: HTMLDialogElement[] = [];

if (typeof HTMLDialogElement !== 'undefined') {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) {
            this.setAttribute('open', '');
        }
        const existingIndex = openModalDialogs.indexOf(this);
        if (existingIndex !== -1) {
            openModalDialogs.splice(existingIndex, 1);
        }
        openModalDialogs.push(this);
    };

    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement, returnValue?: string) {
        if (typeof returnValue === 'string') {
            this.returnValue = returnValue;
        }
        this.removeAttribute('open');
        const existingIndex = openModalDialogs.indexOf(this);
        if (existingIndex !== -1) {
            openModalDialogs.splice(existingIndex, 1);
        }
        this.dispatchEvent(new Event('close'));
    };

    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            for (let i = openModalDialogs.length - 1; i >= 0; i--) {
                const dialog = openModalDialogs[i];
                if (!dialog.isConnected || !dialog.hasAttribute('open')) {
                    openModalDialogs.splice(i, 1);
                    continue;
                }
                const cancelEvent = new Event('cancel', { bubbles: false, cancelable: true });
                dialog.dispatchEvent(cancelEvent);
                if (!cancelEvent.defaultPrevented) {
                    dialog.close();
                }
                break;
            }
        });
    }
}

const createStorage = (): Storage => {
    const store = new Map<string, string>();

    return {
        get length() {
            return store.size;
        },
        clear: () => {
            store.clear();
        },
        getItem: (key: string) => store.get(key) ?? null,
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        removeItem: (key: string) => {
            store.delete(key);
        },
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
    };
};

const localStorageMock = createStorage();

Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: localStorageMock,
});

Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorageMock,
});

// Cleanup after each test case (e.g. clearing jsdom)
afterEach(() => {
    openModalDialogs.length = 0;
    localStorageMock.clear();
    cleanup();
});
