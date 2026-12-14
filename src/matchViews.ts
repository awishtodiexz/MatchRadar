export type MatchView = 'All' | 'Live' | 'Upcoming' | 'Results' | 'Table';
import type { Match } from './types';
import { isInProgress } from './fixtures';
import { confirmedAt } from './freshness';

// `All` is the superset: postponed, cancelled (including abandoned) and
// unknown-status matches are listed only there. Suspended matches count as
// Live; every fulltime outcome (FT, AET, PEN, forfeit) counts as a Result.
export function matchesView(matches: Match[], view: MatchView, favorites: string[], followedOnly = false) {
  if (view === 'Table') return [];
  const followed = followedOnly && favorites.length > 0 ? new Set(favorites) : null;
  if (followedOnly && !followed) return [];
  const filtered = matches.filter(
    (m) =>
      (!followed || followed.has(m.home.id) || followed.has(m.away.id)) &&
      (view === 'All' ||
        (view === 'Live' && isInProgress(m)) ||
        (view === 'Upcoming' && m.status === 'scheduled') ||
        (view === 'Results' && m.status === 'fulltime')),
  );
  // Duplicate feed rows collapse to the first copy that passes this view, so
  // counts and lists can never double-count one match.
  const seen = new Set<string>();
  return filtered.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
}

// Tie-break only: when neither copy carries a fresher score timestamp, the
// copy that progressed further (e.g. fulltime over a stale scheduled fixture)
// wins so a result is never downgraded by an equal-time merge.
const STATUS_RANK: Record<Match['status'], number> = {
  unknown: 0,
  scheduled: 0,
  postponed: 1,
  live: 2,
  halftime: 2,
  suspended: 2,
  cancelled: 3,
  fulltime: 4,
};

// Rich outcome detail that a fresher score copy may omit: the winner supplies
// the score/status, the loser only fills fields the winner is missing.
const RICH_FIELDS = ['shootout', 'redCards', 'aggregate', 'leg'] as const;

function fillRicherFields(winner: Match, loser: Match): Match {
  let merged = winner;
  for (const field of RICH_FIELDS) {
    if (merged[field] == null && loser[field] != null) merged = { ...merged, [field]: loser[field] };
  }
  if (!merged.detail?.trim() && loser.detail?.trim()) merged = { ...merged, detail: loser.detail };
  return merged;
}

function prefer(a: Match, b: Match, now: number): Match {
  const aTime = confirmedAt(a.scoreUpdatedAt, now);
  const bTime = confirmedAt(b.scoreUpdatedAt, now);
  const invalidA = !!a.scoreUpdatedAt && aTime === null;
  const invalidB = !!b.scoreUpdatedAt && bTime === null;
  if (invalidA !== invalidB) return invalidA ? b : a;
  if (a.status === 'fulltime' && b.status === 'fulltime') {
    const completeA = a.homeScore != null && a.awayScore != null;
    const completeB = b.homeScore != null && b.awayScore != null;
    if (completeA !== completeB) return completeA ? a : b;
  }
  if (aTime !== bTime)
    return (aTime ?? -Infinity) > (bTime ?? -Infinity) ? fillRicherFields(a, b) : fillRicherFields(b, a);
  const aRank = STATUS_RANK[a.status] ?? 0;
  const bRank = STATUS_RANK[b.status] ?? 0;
  if (aRank !== bRank) return aRank > bRank ? fillRicherFields(a, b) : fillRicherFields(b, a);
  // Exact tie: the earlier (history) copy stays authoritative, enriched by `b`.
  return fillRicherFields(a, b);
}

// History is authoritative on legacy ties; individually fresher daily scores win.
// Duplicates (the same match in recent results and in the snapshot) collapse to
// one entry that keeps the winning score and any shootout/card detail either
// copy reported.
export function mergeResults(history: Match[], fixtures: Match[], now = Date.now()): Match[] {
  const matches = new Map<string, Match>();
  for (const match of [...history, ...fixtures]) {
    const previous = matches.get(match.id);
    matches.set(match.id, previous ? prefer(previous, match, now) : match);
  }
  return [...matches.values()];
}
