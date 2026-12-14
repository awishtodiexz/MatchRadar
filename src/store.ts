import { create } from 'zustand';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Settings, Snapshot, Team } from './types';

type Patch = Partial<Settings>;
type Store = {
  snapshot: Snapshot | null;
  loading: boolean;
  error: string | null;
  refreshFailed: boolean;
  opacityPreview: number | null;
  setOpacityPreview: (value: number | null) => void;
  load: () => Promise<void>;
  refresh: () => Promise<boolean>;
  save: (patch: Patch) => Promise<boolean>;
};
const pending: Patch[] = [];
let queue: Promise<void> = Promise.resolve();
let readSequence = 0;
let acceptedRead = 0;
let settingsRevision = 0;
let confirmed: Settings | null = null;
// A transport error can hide a write Rust already persisted; until a read
// dispatched after the failure lands, `confirmed` is a guess and must not be
// the base of another write. `reconcileAfter` pins that ordering.
let settingsUnverified = false;
let reconcileAfter = 0;
let reconcile: Promise<void> | null = null;
const startReconcile = (load: () => Promise<void>) => {
  reconcileAfter = readSequence;
  const attempt = load().catch(() => {});
  reconcile = attempt;
  void attempt.finally(() => {
    if (reconcile === attempt) reconcile = null;
  });
  return attempt;
};
let feed: Snapshot | null = null;
// One refresh at a time: overlapping callers (footer button, detail refresh,
// tray/event retries) share the in-flight promise instead of issuing
// parallel native refreshes whose completion order decides the outcome.
let refreshInFlight: Promise<boolean> | null = null;
const loadError = 'Could not load your matches.';
async function readSnapshot() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      invoke('get_snapshot'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(loadError)), 10_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const refreshError = 'Could not refresh matches.';
const recoveredError = (error: string | null) => (error === loadError || error === refreshError ? null : error);
const dataStamp = (snapshot: Snapshot | null) =>
  snapshot ? `${snapshot.updatedAt ?? ''}|${snapshot.fixtureUpdatedAt ?? ''}` : '';
const isValidTeam = (team: unknown): team is Team =>
  !!team &&
  typeof team === 'object' &&
  typeof (team as Team).id === 'string' &&
  typeof (team as Team).name === 'string';

// The IPC payload arrives as a cast, not a contract: a malformed snapshot
// (missing matches/settings, team-less rows, duplicated ids) must degrade
// to the load-error state or a filtered feed, never reach render and crash
// the whole widget. First copy wins on duplicate ids.
const MAX_SNAPSHOT_MATCHES = 2000;
const MAX_FAVORITES = 1000;
const MAX_MATCH_ALERTS = 2000;
const sanitizeSnapshot = (raw: unknown): Snapshot | null => {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as Partial<Snapshot>;
  if (!Array.isArray(snap.matches) || !snap.settings || typeof snap.settings !== 'object') return null;
  const seen = new Set<string>();
  // Slice before filtering so a hostile oversized array is never walked in full.
  const matches = snap.matches.slice(0, MAX_SNAPSHOT_MATCHES).filter((m) => {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !isValidTeam(m.home) || !isValidTeam(m.away))
      return false;
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  const rawAlerts = snap.settings.matchAlerts;
  const matchAlerts =
    rawAlerts && typeof rawAlerts === 'object' && !Array.isArray(rawAlerts)
      ? Object.fromEntries(
          Object.entries(rawAlerts)
            .slice(0, MAX_MATCH_ALERTS)
            .filter(
              ([id, alert]) =>
                id &&
                typeof alert?.enabled === 'boolean' &&
                typeof alert.expiresAt === 'string' &&
                Number.isFinite(Date.parse(alert.expiresAt)),
            ),
        )
      : {};
  const rawFavorites = snap.settings.favorites;
  const favorites = Array.isArray(rawFavorites)
    ? rawFavorites.slice(0, MAX_FAVORITES).filter((favorite) => typeof favorite === 'string' && favorite.trim())
    : [];
  const settings = { ...snap.settings, matchAlerts, favorites };
  return { ...snap, matches, settings };
};
let failedStamp = '';
// Paint hints only; Rust remains the authoritative preference store. Without
// them the shell would boot dark and unreduced on every launch, then flip when
// the snapshot lands.
const rememberAppearance = (settings: Settings) => {
  try {
    localStorage.setItem('matchradar.theme', settings.theme);
    localStorage.setItem('matchradar.reducedMotion', String(settings.reducedMotion));
    localStorage.setItem('matchradar.textSize', String(settings.textSize ?? 100));
  } catch {
    /* Storage can be unavailable. */
  }
};

// With no save in flight the projected settings are exactly `confirmed`;
// reusing that object keeps its identity stable across re-reads so memoized
// consumers do not re-render for an unchanged preference set.
let projectedSettings: Settings | null = null;
let projectedBase: Settings | null = null;
function projected(): Snapshot | null {
  if (!feed || !confirmed) return null;
  let settings: Settings;
  if (pending.length === 0 && projectedBase === confirmed && projectedSettings) {
    settings = projectedSettings;
  } else {
    settings = Object.assign({}, confirmed, ...pending);
    if (pending.length === 0) {
      projectedBase = confirmed;
      projectedSettings = settings;
    }
  }
  return { ...feed, settings };
}

export const useApp = create<Store>((set, get) => ({
  snapshot: null,
  loading: true,
  error: null,
  refreshFailed: false,
  opacityPreview: null,
  setOpacityPreview: (value) => set({ opacityPreview: value }),
  load: async () => {
    const sequence = ++readSequence;
    const revision = settingsRevision;
    try {
      const raw = isTauri() ? await readSnapshot() : get().snapshot;
      const snapshot = sanitizeSnapshot(raw);
      if (!snapshot) throw new Error('Desktop app required');
      if (sequence <= acceptedRead) return;
      acceptedRead = sequence;
      // Identical re-read (the common poll when nothing changed): keep the
      // current projected snapshot object so memoized rows/badges actually
      // skip rendering instead of receiving fresh identities every cycle.
      const unchanged = feed !== null && JSON.stringify(snapshot) === JSON.stringify(feed);
      feed = snapshot;
      // A read started before a save acknowledgement can contain old preferences
      // and still carry fresh matches/errors. Accept its data, not its settings.
      const postFailure = sequence > reconcileAfter;
      if (revision === settingsRevision || !confirmed || (settingsUnverified && postFailure)) {
        confirmed = snapshot.settings;
        if (postFailure) settingsUnverified = false;
        rememberAppearance(confirmed);
      }
      set((state) => ({
        snapshot: unchanged && state.snapshot ? state.snapshot : projected(),
        loading: false,
        error: recoveredError(state.error),
        refreshFailed: state.refreshFailed && dataStamp(snapshot) === failedStamp,
      }));
    } catch {
      if (sequence > acceptedRead)
        set((state) => ({
          loading: false,
          error: state.error ?? (isTauri() ? loadError : 'Match data is available in the desktop app.'),
        }));
    }
  },
  refresh: () => {
    if (refreshInFlight) return refreshInFlight;
    const task = (async (): Promise<boolean> => {
      try {
        if (isTauri()) {
          await invoke('refresh');
          const previousRead = acceptedRead;
          await get().load();
          if (acceptedRead === previousRead) throw new Error(loadError);
        } else {
          // No native retrieval exists outside the desktop app, so a refresh
          // can only re-read the snapshot already held. Stamping a fresh
          // updatedAt here would claim data was just retrieved when it was
          // not; success requires an accepted read, failure keeps the
          // existing desktop-app guidance error.
          const previousRead = acceptedRead;
          await get().load();
          if (acceptedRead === previousRead) throw new Error(loadError);
        }
        set({ refreshFailed: false });
        return true;
      } catch {
        failedStamp = dataStamp(feed);
        set((state) => ({ error: state.error ?? refreshError, refreshFailed: true }));
        return false;
      }
    })();
    refreshInFlight = task;
    void task.finally(() => {
      if (refreshInFlight === task) refreshInFlight = null;
    });
    return task;
  },
  save: (patch) => {
    pending.push(patch);
    set({ error: null, snapshot: projected() });
    const task = queue.then(async () => {
      try {
        if (!confirmed) throw new Error('Settings unavailable');
        if (isTauri() && settingsUnverified) {
          // The previous write may have landed on disk anyway; reconcile before
          // merging or this save can overwrite the change that did persist.
          await (reconcile ?? startReconcile(() => get().load()));
          if (settingsUnverified) await startReconcile(() => get().load());
          if (settingsUnverified) throw new Error('Could not reconcile settings');
        }
        const next: Settings = { ...confirmed, ...pending[0] };
        // Rust returns persisted, normalized preferences; never promote the payload
        // to authoritative state or copy a whole old snapshot on completion.
        const saved = isTauri() ? await invoke<Settings>('save_settings', { settings: next }) : next;
        confirmed = saved;
        rememberAppearance(saved);
        ++settingsRevision;
        pending.shift();
        set({ snapshot: projected() });
        return true;
      } catch {
        pending.shift();
        set({ snapshot: projected(), error: 'Could not save settings. Please try again.' });
        // A transport/event error can happen after Rust persisted the write.
        // Reconcile locally; a read dispatched now postdates the write handler.
        if (isTauri()) {
          settingsUnverified = true;
          void startReconcile(() => get().load());
        }
        return false;
      }
    });
    queue = task.then(() => {});
    return task;
  },
}));
