import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSnapshot } from './test-fixtures/fixtures';
import {
  createHomeTabMemory,
  createMatchMemory,
  getMatchScroll,
  homeScrollFor,
  MAX_MATCH_SESSIONS,
  pruneMatchSessions,
  rememberHomeScroll,
  rememberMatchSession,
  resetHomeScroll,
  sanitizeScrollTop,
  setMatchScroll,
} from './matchMemory';
import type { MatchMemory } from './matchMemory';
import type { Settings, Snapshot } from './types';

const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: bridge.invoke }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let store: (typeof import('./store'))['useApp'];
let reads: ReturnType<typeof deferred<Snapshot>>[];
let writes: { settings: Settings; task: ReturnType<typeof deferred<Settings>> }[];
const initial = (): Snapshot =>
  structuredClone({ ...mockSnapshot, updatedAt: '2026-10-28T12:00:00Z', settings: { ...mockSnapshot.settings } });
const fresh = (): Snapshot => ({
  ...initial(),
  matches: [{ ...mockSnapshot.matches[0], homeScore: 4, scoreStale: true }],
  updatedAt: '2026-10-28T12:01:00Z',
  fixtureUpdatedAt: '2026-10-28T12:02:00Z',
  scoreError: 'Daily scores unavailable',
  partial: true,
  error: 'Partial feed failure',
  refreshing: true,
});

beforeEach(async () => {
  vi.resetModules();
  reads = [];
  writes = [];
  bridge.invoke.mockReset();
  bridge.invoke.mockImplementation((command: string, args?: { settings: Settings }) => {
    if (command === 'get_snapshot') {
      const task = deferred<Snapshot>();
      reads.push(task);
      return task.promise;
    }
    if (command === 'save_settings' && args) {
      const task = deferred<Settings>();
      writes.push({ settings: args.settings, task });
      return task.promise;
    }
    throw new Error(`Unexpected native command: ${command}`);
  });
  store = (await import('./store')).useApp;
  const load = store.getState().load();
  reads[0].resolve(initial());
  await load;
  reads = [];
});

describe('native snapshot and preference ordering', () => {
  it('persists system theme without changing the following filter', async () => {
    const saving = store.getState().save({ theme: 'system' });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].settings).toMatchObject({ theme: 'system', followedOnly: false });
    writes[0].task.resolve(writes[0].settings);
    await saving;
    expect(store.getState().snapshot?.settings).toMatchObject({ theme: 'system', followedOnly: false });
  });
  it('clears an obsolete read error on a later successful snapshot without hiding save errors', async () => {
    const failed = store.getState().load();
    reads[0].reject(new Error('IPC unavailable'));
    await failed;
    expect(store.getState().error).toBe('Could not load your matches.');
    const recovered = store.getState().load();
    reads[1].resolve(fresh());
    await recovered;
    expect(store.getState().error).toBeNull();
    store.setState({ error: 'Could not save settings. Please try again.' });
    const again = store.getState().load();
    reads[2].resolve(fresh());
    await again;
    expect(store.getState().error).toBe('Could not save settings. Please try again.');
  });

  it('clears a refresh failure after a successful refresh/read and makes no extra requests', async () => {
    await store.getState().refresh(); // The controlled bridge rejects unknown commands.
    expect(store.getState().error).toBe('Could not refresh matches.');
    bridge.invoke.mockImplementationOnce(() => Promise.resolve());
    const recovered = store.getState().refresh();
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    reads[0].resolve(fresh());
    await recovered;
    expect(store.getState().error).toBeNull();
    expect(bridge.invoke.mock.calls.filter(([name]) => name === 'refresh')).toHaveLength(2);
  });

  it('keeps a failed refresh flagged until a read proves newer data or a refresh succeeds', async () => {
    await store.getState().refresh();
    expect(store.getState().refreshFailed).toBe(true);
    const repeated = store.getState().load();
    reads[0].resolve(initial());
    await repeated;
    expect(store.getState().refreshFailed).toBe(true);
    expect(store.getState().snapshot?.updatedAt).toBe('2026-10-28T12:00:00Z');
    const newer = store.getState().load();
    reads[1].resolve(fresh());
    await newer;
    expect(store.getState().refreshFailed).toBe(false);
  });

  it('clears the failed-refresh flag when a retry succeeds without new data', async () => {
    await store.getState().refresh();
    expect(store.getState().refreshFailed).toBe(true);
    bridge.invoke.mockImplementation((command: string) => {
      if (command === 'refresh') return Promise.resolve(null);
      return Promise.resolve(initial());
    });
    const retry = store.getState().refresh();
    await retry;
    expect(store.getState().refreshFailed).toBe(false);
  });
  it('keeps the previous scores marked as saved when the refresh succeeds but reading its result fails', async () => {
    bridge.invoke.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Snapshot unavailable'));
    expect(await store.getState().refresh()).toBe(false);
    expect(store.getState().refreshFailed).toBe(true);
    expect(store.getState().snapshot?.updatedAt).toBe(initial().updatedAt);
  });
  it('F02: accepts a fresh event snapshot finishing after a cosmetic save', async () => {
    const save = store.getState().save({ opacity: 80 });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const eventLoad = store.getState().load();
    writes[0].task.resolve(writes[0].settings);
    await save;
    reads[0].resolve(fresh());
    await eventLoad;
    expect(store.getState().snapshot).toMatchObject({
      matches: [{ homeScore: 4, scoreStale: true }],
      updatedAt: '2026-10-28T12:01:00Z',
      fixtureUpdatedAt: '2026-10-28T12:02:00Z',
      scoreError: 'Daily scores unavailable',
      partial: true,
      error: 'Partial feed failure',
      refreshing: true,
      settings: { opacity: 80 },
    });
  });

  it('preserves data arriving before the save acknowledgement', async () => {
    const save = store.getState().save({ theme: 'light' });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const eventLoad = store.getState().load();
    reads[0].resolve(fresh());
    await eventLoad;
    expect(store.getState().snapshot?.settings.theme).toBe('light');
    writes[0].task.resolve(writes[0].settings);
    await save;
    expect(store.getState().snapshot).toMatchObject({
      matches: [{ homeScore: 4 }],
      error: 'Partial feed failure',
      settings: { theme: 'light' },
    });
  });

  it('ignores an older read completing after a newer accepted read', async () => {
    const older = store.getState().load();
    const newer = store.getState().load();
    reads[1].resolve(fresh());
    await newer;
    reads[0].resolve(initial());
    await older;
    expect(store.getState().snapshot).toMatchObject({
      matches: [{ homeScore: 4 }],
      error: 'Partial feed failure',
      refreshing: true,
    });
  });

  it('serializes rapid patches and keeps all later edits optimistic', async () => {
    const first = store.getState().save({ opacity: 80 });
    const second = store.getState().save({ opacity: 75 });
    const third = store.getState().save({ alwaysOnTop: false, theme: 'light' });
    expect(store.getState().snapshot?.settings).toMatchObject({ opacity: 75, alwaysOnTop: false, theme: 'light' });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].settings.opacity).toBe(80);
    writes[0].task.resolve(writes[0].settings);
    await first;
    expect(store.getState().snapshot?.settings.opacity).toBe(75);
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    writes[1].task.resolve(writes[1].settings);
    await second;
    await vi.waitFor(() => expect(writes).toHaveLength(3));
    expect(writes[2].settings).toMatchObject({ opacity: 75, alwaysOnTop: false, theme: 'light' });
    writes[2].task.resolve(writes[2].settings);
    await third;
    expect(bridge.invoke.mock.calls.map(([name]) => name)).not.toContain('refresh');
  });

  it('rolls back failed preferences while retaining fresh data and later edits', async () => {
    const failed = store.getState().save({ alwaysOnTop: false });
    const later = store.getState().save({ theme: 'light' });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const eventLoad = store.getState().load();
    reads[0].resolve(fresh());
    await eventLoad;
    writes[0].task.reject(new Error('Disk full'));
    expect(await failed).toBe(false);
    expect(store.getState().snapshot).toMatchObject({
      matches: [{ homeScore: 4 }],
      updatedAt: '2026-10-28T12:01:00Z',
      error: 'Partial feed failure',
      settings: { alwaysOnTop: true, theme: 'light' },
    });
    // The queued save waits on the reconcile read the failure dispatched: a
    // transport error can hide a persisted write, so merging on the stale
    // confirmed state could overwrite the change that did persist (R4-FE-01).
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    reads[1].resolve({ ...fresh(), settings: { ...initial().settings, alwaysOnTop: false } });
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].settings.alwaysOnTop).toBe(false);
    writes[1].task.resolve(writes[1].settings);
    expect(await later).toBe(true);
    await vi.waitFor(() => expect(store.getState().snapshot?.settings.theme).toBe('light'));
    expect(store.getState().error).toMatch(/Could not save/);
  });

  it('F14: uses normalized settings without allowing a pre-save snapshot to restore rejected alerts', async () => {
    const submitted = { invalid: { enabled: true, expiresAt: 'expired' } };
    const save = store.getState().save({ matchAlerts: submitted, opacity: 60 });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const oldSettingsLoad = store.getState().load();
    writes[0].task.resolve({ ...writes[0].settings, matchAlerts: {}, opacity: 70 });
    await save;
    reads[0].resolve({ ...fresh(), settings: { ...initial().settings, matchAlerts: submitted } });
    await oldSettingsLoad;
    expect(store.getState().snapshot).toMatchObject({
      matches: [{ homeScore: 4 }],
      settings: { matchAlerts: {}, opacity: 70 },
    });
    expect(store.getState().snapshot?.settings.matchAlerts).toEqual({});
    const next = store.getState().save({ compact: true });
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].settings).toMatchObject({ matchAlerts: {}, opacity: 70, compact: true });
    writes[1].task.resolve(writes[1].settings);
    await next;
  });

  it('retries reconciliation when the first post-failure read fails', async () => {
    const failed = store.getState().save({ opacity: 80 });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    writes[0].task.reject(new Error('IPC unavailable'));
    expect(await failed).toBe(false);
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    reads[0].reject(new Error('IPC still unavailable'));
    await vi.waitFor(() => expect(store.getState().error).toMatch(/Could not save/));

    const retry = store.getState().save({ theme: 'light' });
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    reads[1].resolve({ ...fresh(), settings: initial().settings });
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].settings).toMatchObject({ opacity: 96, theme: 'light' });
    writes[1].task.resolve(writes[1].settings);
    expect(await retry).toBe(true);
  });

  it('shares one in-flight refresh between overlapping callers', async () => {
    let releaseRefresh!: () => void;
    bridge.invoke.mockImplementation((command: string) => {
      if (command === 'refresh')
        return new Promise<void>((resolve) => {
          releaseRefresh = resolve;
        });
      if (command === 'get_snapshot') {
        const task = deferred<Snapshot>();
        reads.push(task);
        return task.promise;
      }
      throw new Error(`Unexpected native command: ${command}`);
    });
    const first = store.getState().refresh();
    const second = store.getState().refresh();
    expect(second).toBe(first);
    expect(bridge.invoke.mock.calls.filter(([name]) => name === 'refresh')).toHaveLength(1);
    releaseRefresh();
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    reads[0].resolve(fresh());
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    // Once settled, the next refresh issues a fresh native request.
    const third = store.getState().refresh();
    expect(third).not.toBe(first);
    expect(bridge.invoke.mock.calls.filter(([name]) => name === 'refresh')).toHaveLength(2);
    releaseRefresh();
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    reads[1].resolve(fresh());
    expect(await third).toBe(true);
  });

  it('keeps a queued edit based on the first acknowledged write when a stale read lands between them', async () => {
    const first = store.getState().save({ opacity: 80 });
    const second = store.getState().save({ theme: 'light' });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const staleRead = store.getState().load();
    // Rust normalizes the submitted opacity; the later edit must build on that value.
    writes[0].task.resolve({ ...writes[0].settings, opacity: 85 });
    await first;
    reads[0].resolve(initial());
    await staleRead;
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].settings).toMatchObject({ opacity: 85, theme: 'light' });
    writes[1].task.resolve(writes[1].settings);
    await second;
    expect(store.getState().snapshot?.settings).toMatchObject({ opacity: 85, theme: 'light' });
    expect(store.getState().snapshot?.matches).toHaveLength(mockSnapshot.matches.length);
  });
});

describe('matchMemory navigation bounds', () => {
  it('promotes a revisited session so eviction drops the least recently used', () => {
    const sessions = new Map<string, MatchMemory>();
    for (let index = 0; index < MAX_MATCH_SESSIONS; index++)
      rememberMatchSession(sessions, `m${index}`, createMatchMemory());
    expect(sessions.size).toBe(MAX_MATCH_SESSIONS);
    rememberMatchSession(sessions, 'm0', createMatchMemory());
    rememberMatchSession(sessions, 'new', createMatchMemory());
    expect(sessions.size).toBe(MAX_MATCH_SESSIONS);
    expect(sessions.has('m0')).toBe(true);
    expect(sessions.has('m1')).toBe(false);
    expect(sessions.has('new')).toBe(true);
  });

  it('prunes an oversized session map back to the bound, oldest first', () => {
    const sessions = new Map<string, MatchMemory>();
    for (let index = 0; index < MAX_MATCH_SESSIONS + 12; index++) sessions.set(`m${index}`, createMatchMemory());
    pruneMatchSessions(sessions);
    expect(sessions.size).toBe(MAX_MATCH_SESSIONS);
    expect(sessions.has('m0')).toBe(false);
    expect(sessions.has(`m${MAX_MATCH_SESSIONS + 11}`)).toBe(true);
  });

  it('sanitizes scroll positions and view state at the session boundary', () => {
    const memory = createMatchMemory();
    expect(setMatchScroll(memory, 'Stats', 240)).toBe(240);
    expect(setMatchScroll(memory, 'Stats', -5)).toBe(0);
    expect(setMatchScroll(memory, 'Stats', Number.NaN)).toBe(0);
    expect(getMatchScroll(memory, 'Lineups')).toBe(0);
    expect(sanitizeScrollTop(Number.POSITIVE_INFINITY)).toBe(0);
    expect(sanitizeScrollTop('120')).toBe(0);

    const corrupt = createMatchMemory();
    corrupt.scroll.Overview = -42;
    corrupt.view.section = 'Bogus' as never;
    corrupt.view.eventType = 'bogus' as never;
    corrupt.view.lineupTeamId = 7 as never;
    corrupt.view.inspectedPlayer = { teamId: '1' } as never;
    corrupt.view.statisticGroup = '';
    const sessions = new Map<string, MatchMemory>();
    rememberMatchSession(sessions, 'x', corrupt);
    expect(corrupt.scroll.Overview).toBe(0);
    expect(corrupt.view).toMatchObject({
      section: 'Overview',
      eventType: null,
      lineupTeamId: null,
      inspectedPlayer: null,
      statisticGroup: 'Key',
    });
  });

  it('keeps independent, sanitized scroll positions per home tab', () => {
    const memory = createHomeTabMemory();
    rememberHomeScroll(memory, 'All', 500);
    rememberHomeScroll(memory, 'Live', 120);
    rememberHomeScroll(memory, 'Results', -1);
    expect(homeScrollFor(memory, 'All')).toBe(500);
    expect(homeScrollFor(memory, 'Live')).toBe(120);
    expect(homeScrollFor(memory, 'Upcoming')).toBe(0);
    expect(homeScrollFor(memory, 'Results')).toBe(0);
    resetHomeScroll(memory, 'All');
    expect(homeScrollFor(memory, 'All')).toBe(0);
    expect(homeScrollFor(memory, 'Live')).toBe(120);
    resetHomeScroll(memory);
    expect(homeScrollFor(memory, 'Live')).toBe(0);
    expect(homeScrollFor(memory, 'Table')).toBe(0);
  });
});

describe('sanitizeSnapshot hostile collection caps', () => {
  const loadOnce = async (snapshot: Snapshot) => {
    const loading = store.getState().load();
    reads[reads.length - 1].resolve(snapshot);
    await loading;
  };

  it('keeps valid favorites and alerts alongside damaged entries', async () => {
    await loadOnce({
      ...initial(),
      settings: { ...initial().settings, favorites: '359' as unknown as string[] },
    });
    expect(store.getState().snapshot?.settings.favorites).toEqual([]);
    await loadOnce({
      ...initial(),
      settings: {
        ...initial().settings,
        favorites: ['359', 363] as unknown as string[],
        matchAlerts: {
          good: { enabled: true, expiresAt: '2099-01-01T00:00:00Z' },
          bad: null,
        } as unknown as Settings['matchAlerts'],
      },
    });
    expect(store.getState().snapshot?.settings.favorites).toEqual(['359']);
    expect(Object.keys(store.getState().snapshot!.settings.matchAlerts)).toEqual(['good']);
  });

  it('caps favorites at 1000 entries, keeping the first', async () => {
    const favorites = Array.from({ length: 1001 }, (_, index) => `fav-${index}`);
    await loadOnce({ ...initial(), settings: { ...initial().settings, favorites } });
    const stored = store.getState().snapshot?.settings.favorites;
    expect(stored).toHaveLength(1000);
    expect(stored?.[0]).toBe('fav-0');
    expect(stored?.[999]).toBe('fav-999');
    expect(stored).not.toContain('fav-1000');
  });

  it('normalizes non-object matchAlerts to {} and caps keys at 2000', async () => {
    await loadOnce({
      ...initial(),
      settings: { ...initial().settings, matchAlerts: [] as unknown as Settings['matchAlerts'] },
    });
    expect(store.getState().snapshot?.settings.matchAlerts).toEqual({});
    const matchAlerts = Object.fromEntries(
      Array.from({ length: 2001 }, (_, index) => [
        `alert-${index}`,
        { enabled: true, expiresAt: '2099-01-01T00:00:00Z' },
      ]),
    ) as Settings['matchAlerts'];
    await loadOnce({ ...initial(), settings: { ...initial().settings, matchAlerts } });
    const stored = store.getState().snapshot?.settings.matchAlerts;
    expect(Object.keys(stored ?? {})).toHaveLength(2000);
    expect(stored?.['alert-1999']).toEqual({ enabled: true, expiresAt: '2099-01-01T00:00:00Z' });
    expect(stored).not.toHaveProperty('alert-2000');
  });

  it('caps matches per snapshot at 2000, keeping the first', async () => {
    const matches = Array.from({ length: 2001 }, (_, index) => ({
      ...mockSnapshot.matches[0],
      id: `cap-${index}`,
    }));
    await loadOnce({ ...initial(), matches });
    const stored = store.getState().snapshot?.matches;
    expect(stored).toHaveLength(2000);
    expect(stored?.[0].id).toBe('cap-0');
    expect(stored?.[1999].id).toBe('cap-1999');
    expect(stored?.some((match) => match.id === 'cap-2000')).toBe(false);
  });

  it('passes a well-formed payload through unchanged', async () => {
    const snapshot = initial();
    await loadOnce(snapshot);
    expect(store.getState().snapshot?.settings.favorites).toEqual(snapshot.settings.favorites);
    expect(store.getState().snapshot?.settings.matchAlerts).toEqual(snapshot.settings.matchAlerts);
    expect(store.getState().snapshot?.matches).toEqual(snapshot.matches);
  });
});

// Must run last in this file: it replaces the Tauri mock with a non-Tauri one.
describe('non-Tauri refresh honesty', () => {
  it('does not fabricate updatedAt and fails without a held snapshot', async () => {
    try {
      vi.resetModules();
      vi.doMock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: bridge.invoke }));
      const webStore = (await import('./store')).useApp;
      webStore.setState({ snapshot: initial(), loading: false, error: null });
      expect(await webStore.getState().refresh()).toBe(true);
      expect(webStore.getState().snapshot?.updatedAt).toBe(initial().updatedAt);

      vi.resetModules();
      const emptyStore = (await import('./store')).useApp;
      expect(await emptyStore.getState().refresh()).toBe(false);
      expect(emptyStore.getState().refreshFailed).toBe(true);
      expect(emptyStore.getState().error).toBe('Match data is available in the desktop app.');
    } finally {
      vi.doUnmock('@tauri-apps/api/core');
      vi.resetModules();
    }
  });
});
