export const MATCH_SECTIONS = ['Overview', 'Stats', 'Lineups', 'Commentary'] as const;
export type MatchSection = (typeof MATCH_SECTIONS)[number];
export type CommentaryType = 'all' | 'key' | 'goals' | 'cards' | 'substitutions' | 'shots' | 'stoppages';

const COMMENTARY_TYPES: ReadonlySet<string> = new Set([
  'all',
  'key',
  'goals',
  'cards',
  'substitutions',
  'shots',
  'stoppages',
] satisfies CommentaryType[]);

interface MatchViewState {
  section: MatchSection;
  eventType: CommentaryType | null;
  lineupTeamId: string | null;
  inspectedPlayer: { teamId: string; name: string } | null;
  statisticGroup: string;
}
export interface MatchMemory {
  view: MatchViewState;
  scroll: Partial<Record<MatchSection, number>>;
}
export const MAX_MATCH_SESSIONS = 48;

export const createMatchMemory = (): MatchMemory => ({
  view: {
    section: 'Overview',
    eventType: null,
    lineupTeamId: null,
    inspectedPlayer: null,
    statisticGroup: 'Key',
  },
  scroll: {},
});

// Scroll positions come from DOM events and programmatic restores; a clamped
// or non-finite value must never be persisted as a restore target.
export function sanitizeScrollTop(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function getMatchScroll(memory: MatchMemory, section: MatchSection): number {
  return sanitizeScrollTop(memory.scroll[section]);
}

export function setMatchScroll(memory: MatchMemory, section: MatchSection, value: number): number {
  const stored = sanitizeScrollTop(value);
  memory.scroll[section] = stored;
  return stored;
}

// Mutations happen through direct field writes (MatchDetails/MatchCentre), so
// sanitize at the session boundary: entries can arrive from a component that
// wrote a raw scrollTop, a clamped restore, or a stale shape.
function sanitizeMatchMemory(memory: MatchMemory): MatchMemory {
  const scroll: Partial<Record<MatchSection, number>> = {};
  for (const section of MATCH_SECTIONS) {
    const value = memory.scroll?.[section];
    if (value !== undefined) scroll[section] = sanitizeScrollTop(value);
  }
  memory.scroll = scroll;
  const view = memory.view;
  if (!view || !(MATCH_SECTIONS as readonly string[]).includes(view.section)) view.section = 'Overview';
  if (view.eventType !== null && !COMMENTARY_TYPES.has(view.eventType)) view.eventType = null;
  if (view.lineupTeamId !== null && typeof view.lineupTeamId !== 'string') view.lineupTeamId = null;
  if (
    view.inspectedPlayer !== null &&
    (typeof view.inspectedPlayer?.teamId !== 'string' || typeof view.inspectedPlayer?.name !== 'string')
  )
    view.inspectedPlayer = null;
  if (typeof view.statisticGroup !== 'string' || !view.statisticGroup) view.statisticGroup = 'Key';
  return memory;
}

export function pruneMatchSessions(sessions: Map<string, MatchMemory>, maxSessions: number = MAX_MATCH_SESSIONS): void {
  const limit = Math.max(0, Math.floor(maxSessions));
  while (sessions.size > limit) {
    const oldest = sessions.keys().next().value;
    if (oldest === undefined) break;
    sessions.delete(oldest);
  }
}

export function rememberMatchSession(sessions: Map<string, MatchMemory>, id: string, memory: MatchMemory): void {
  if (!id) return;
  sanitizeMatchMemory(memory);
  // Delete-then-set promotes the entry to most-recently-used. A plain set on
  // an existing key keeps its original insertion order, so the eviction
  // below would drop a session that was just used.
  sessions.delete(id);
  pruneMatchSessions(sessions, MAX_MATCH_SESSIONS - 1);
  sessions.set(id, memory);
}

// Independent scroll positions for the five home tabs. The record has a fixed
// set of keys, so the memory is bounded by construction and never leaks.
const HOME_TABS = ['All', 'Live', 'Upcoming', 'Results', 'Table'] as const;
export type HomeTab = (typeof HOME_TABS)[number];

export interface HomeTabMemory {
  scroll: Record<HomeTab, number>;
}

export const createHomeTabMemory = (): HomeTabMemory => ({
  scroll: { All: 0, Live: 0, Upcoming: 0, Results: 0, Table: 0 },
});

export function homeScrollFor(memory: HomeTabMemory, tab: HomeTab): number {
  return sanitizeScrollTop(memory.scroll?.[tab]);
}

export function rememberHomeScroll(memory: HomeTabMemory, tab: HomeTab, value: number): number {
  const stored = sanitizeScrollTop(value);
  memory.scroll[tab] = stored;
  return stored;
}

// Reset one tab (e.g. its filter changed) or every tab when omitted.
export function resetHomeScroll(memory: HomeTabMemory, tab?: HomeTab): void {
  if (tab) memory.scroll[tab] = 0;
  else for (const name of HOME_TABS) memory.scroll[name] = 0;
}

export interface RestoreScrollOptions {
  maxFrames?: number;
  settleFrames?: number;
  onAttempt?: () => void;
  onDone?: () => void;
  isCancelled?: () => boolean;
}

/**
 * Restore `el.scrollTop` to `target`, retrying on animation frames while
 * layout (images, late content) keeps pulling it away. Returns a cancel
 * function; `onDone` runs on finish or cancel. The first attempt is
 * synchronous, matching the layout-effect restores in App and MatchDetails.
 */
export function restoreScroll(el: HTMLElement, target: number, options: RestoreScrollOptions = {}): () => void {
  const maxFrames = options.maxFrames ?? 30;
  const settleFrames = options.settleFrames ?? 0;
  let frames = 0;
  let settled = 0;
  let raf = 0;
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    options.onDone?.();
  };
  const step = () => {
    if (stopped || options.isCancelled?.()) return;
    if (el.scrollTop !== target) {
      settled = 0;
      if (frames >= maxFrames) {
        options.onAttempt?.();
        finish();
        return;
      }
      frames += 1;
      el.scrollTop = target;
      options.onAttempt?.();
      if (settleFrames === 0 && el.scrollTop === target) {
        finish();
        return;
      }
    } else {
      options.onAttempt?.();
      if (settled < settleFrames) {
        settled += 1;
        raf = requestAnimationFrame(step);
        return;
      }
      finish();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  step();
  return () => {
    if (!stopped && raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    finish();
  };
}
