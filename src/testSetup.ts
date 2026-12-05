import { beforeEach } from 'vitest';

// jsdom normally supplies localStorage, but a Node global can shadow it and
// leave the whole suite unable to persist anything. That made local runs green
// while CI failed: with storage inert here, ticker mode and the commentary sort
// order never survived a test, so order-dependent leaks stayed hidden. Install a
// stable in-memory implementation when the ambient one is unusable, so every
// environment exercises persistence the same way. Files that run in the plain
// Node environment have no window and no storage to isolate.
function stableStorage() {
  try {
    window.localStorage.setItem('__matchradar_probe__', '1');
    window.localStorage.removeItem('__matchradar_probe__');
    return;
  } catch {
    // Fall through and install an in-memory replacement.
  }
  const entries = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key: string) => (entries.has(key) ? entries.get(key)! : null),
    key: (index: number) => [...entries.keys()][index] ?? null,
    removeItem: (key: string) => {
      entries.delete(key);
    },
    setItem: (key: string, value: string) => {
      entries.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true, writable: true });
}

// Every test starts from empty storage. The widget keeps ticker mode and the
// commentary sort order in localStorage, so without this one test's writes
// decide how the next test renders.
beforeEach(() => {
  if (typeof window === 'undefined') return;
  stableStorage();
  window.localStorage.clear();
});
