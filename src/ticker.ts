import { isInProgress, isLive } from './fixtures';
import { ageMsOf } from './freshness';
import type { LiveTransition } from './liveEvents';
import type { Match } from './types';

const KICKOFF_GRACE_MS = 30 * 60_000;
const UPCOMING_WINDOW_MS = 24 * 60 * 60_000;
const RECENT_FT_KICKOFF_MS = 180 * 60_000;
const RECENT_FT_UPDATED_MS = 60 * 60_000;

export const TICKER_EVENT_HOLD_MS = 10_000;

const HIGH_IMPACT_KINDS: ReadonlySet<LiveTransition['kind']> = new Set([
  'goal',
  'own-goal',
  'penalty-scored',
  'goal-disallowed',
  'red-card',
  'second-yellow-card',
  'shootout',
]);

export interface SelectLiveTickerMatchParams {
  ordered: Match[];
  currentId: string | null;
  pinnedId: string | null;
  manualLockUntil?: number;
  transitions: readonly LiveTransition[];
  favorites: readonly string[];
  now: number;
}

type LiveTickerSelectionReason = 'pinned' | 'manual' | 'event-hold' | 'followed-live' | 'default';

export interface LiveTickerSelection {
  matchId: string | null;
  reason: LiveTickerSelectionReason;
  activeTransition: LiveTransition | null;
}

export function selectLiveTickerMatch(params: SelectLiveTickerMatchParams): LiveTickerSelection {
  const { ordered, currentId, pinnedId, manualLockUntil, transitions, favorites, now } = params;
  if (!ordered.length) return { matchId: null, reason: 'default', activeTransition: null };
  const byId = new Map(ordered.map((match) => [match.id, match]));
  if (pinnedId && byId.has(pinnedId)) return { matchId: pinnedId, reason: 'pinned', activeTransition: null };
  if (manualLockUntil != null && now < manualLockUntil && currentId && byId.has(currentId)) {
    return { matchId: currentId, reason: 'manual', activeTransition: null };
  }
  const followed = (match: Match) => favorites.includes(match.home.id) || favorites.includes(match.away.id);
  const candidates = transitions.filter((transition) => {
    if (!HIGH_IMPACT_KINDS.has(transition.kind)) return false;
    if (!byId.has(transition.matchId)) return false;
    const age = now - transition.at;
    return age >= 0 && age < TICKER_EVENT_HOLD_MS;
  });
  if (candidates.length) {
    const isFollowed = (transition: LiveTransition) => {
      const match = byId.get(transition.matchId)!;
      return (
        followed(match) ||
        (transition.teamId != null && favorites.includes(transition.teamId)) ||
        ((transition.side === 'home' || transition.side === 'away') && favorites.includes(match[transition.side].id))
      );
    };
    const active = [...candidates].sort(
      (a, b) =>
        Number(isFollowed(b)) - Number(isFollowed(a)) || b.seq - a.seq || b.at - a.at || b.id.localeCompare(a.id),
    )[0];
    return { matchId: active.matchId, reason: 'event-hold', activeTransition: active };
  }
  if (currentId && byId.has(currentId)) return { matchId: currentId, reason: 'default', activeTransition: null };
  const first = ordered[0];
  return {
    matchId: first.id,
    reason: followed(first) && isInProgress(first) ? 'followed-live' : 'default',
    activeTransition: null,
  };
}

function isRecentFullTime(match: Match, now: number): boolean {
  if (match.status !== 'fulltime') return false;
  const kickoff = Date.parse(match.kickoff);
  if (!Number.isFinite(kickoff) || kickoff > now) return false;
  if (now - kickoff <= RECENT_FT_KICKOFF_MS) return true;
  const age = ageMsOf(match.scoreUpdatedAt, now);
  return age !== null && age <= RECENT_FT_UPDATED_MS && now - kickoff <= 270 * 60_000;
}

export function tickerMatches(matches: Match[], favorites: string[], now: number): Match[] {
  const followed = (match: Match) => favorites.includes(match.home.id) || favorites.includes(match.away.id);
  const priority = (match: Match) =>
    isInProgress(match) ? (match.scoreStale ? 2 : isLive(match) ? 0 : 1) : match.status === 'fulltime' ? 3 : 4;
  const upcoming = matches
    .filter((match) => match.status === 'scheduled')
    .map((match) => Date.parse(match.kickoff))
    .filter((kickoff) => kickoff > now - KICKOFF_GRACE_MS);
  const upcomingUntil = Math.max(now, Math.min(...upcoming)) + UPCOMING_WINDOW_MS;
  const sorted = matches
    .filter(
      (match) =>
        isInProgress(match) ||
        isRecentFullTime(match, now) ||
        (match.status === 'scheduled' &&
          Date.parse(match.kickoff) > now - KICKOFF_GRACE_MS &&
          (followed(match) || Date.parse(match.kickoff) <= upcomingUntil)),
    )
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        Number(followed(b)) - Number(followed(a)) ||
        Date.parse(a.kickoff) - Date.parse(b.kickoff) ||
        a.id.localeCompare(b.id),
    );
  // A feed that repeats an id in one snapshot must not double ticker rows.
  const seen = new Set<string>();
  return sorted.filter((match) => {
    if (seen.has(match.id)) return false;
    seen.add(match.id);
    return true;
  });
}
