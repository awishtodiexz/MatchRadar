import { countdownLabel } from './countdown';
import { isInProgress, isKickoffDelayed } from './fixtures';
import type { MatchView } from './matchViews';
import { relativeDay, timeLabel } from './presentation';
import type { Match } from './types';

type LiveEmptyKind = 'checking' | 'saved' | 'unavailable' | 'filtered' | 'quiet';
type LiveHiddenReason = 'following' | 'competition' | 'search';
export type LiveEmptyRecoveryAction = 'show-all' | 'show-all-competitions' | 'clear-search';

export interface NextKickoffSummary {
  label: string;
  kickoff: string;
  teams: string;
}

export interface LiveEmptyStateResult {
  title: string;
  message: string;
  canShowAll: boolean;
  kind: LiveEmptyKind;
  hiddenLiveCount: number;
  hiddenLiveReason: LiveHiddenReason | null;
  hiddenLiveMessage: string | null;
  recoveryLabel: string | null;
  recoveryAction: LiveEmptyRecoveryAction | null;
  nextKickoff: NextKickoffSummary | null;
  nextKickoffLabel: string | null;
}

export interface LiveEmptyStateInput {
  checking?: boolean;
  scoreError: boolean;
  savedLive: boolean;
  live: number;
  followedOnly: boolean;
  view: MatchView;
  competition?: string;
  both?: boolean;
  hiddenLiveByCompetition?: number;
  hiddenLiveByFollowing?: number;
  hiddenLiveBySearch?: number;
  searchQuery?: string;
  upcoming?: readonly Match[] | null;
  now?: Date;
}

const UPCOMING_GRACE_MS = 60_000;

export function nextKickoffSummary(
  upcoming: readonly Match[] | null | undefined,
  now: Date = new Date(),
): NextKickoffSummary | null {
  if (!upcoming?.length) return null;
  const nowMs = now.getTime();
  const next = upcoming
    .filter((match) => match.status === 'scheduled' && !isKickoffDelayed(match))
    .map((match) => ({ match, at: Date.parse(match.kickoff) }))
    .filter(({ at }) => Number.isFinite(at) && at >= nowMs - UPCOMING_GRACE_MS)
    .sort(
      (a, b) =>
        a.at - b.at ||
        a.match.home.name.localeCompare(b.match.home.name) ||
        a.match.away.name.localeCompare(b.match.away.name) ||
        a.match.id.localeCompare(b.match.id),
    )[0];
  if (!next) return null;
  const day = relativeDay(next.match.kickoff, now);
  const time = timeLabel(next.match.kickoff);
  const when = day === 'Today' ? time : `${day}, ${time}`;
  const countdown = countdownLabel(next.match.kickoff, now);
  let label: string;
  if (!countdown || countdown === 'Awaiting match update') label = `Next kick-off · ${when}`;
  else if (countdown === 'Starting soon') label = `Next kick-off soon · ${when}`;
  else label = `Next kick-off ${countdown.replace(/^Starts in /, 'in ')} · ${when}`;
  return {
    label,
    kickoff: next.match.kickoff,
    teams: `${next.match.home.name} v ${next.match.away.name}`,
  };
}

export function liveCount(matches: readonly Match[]): number {
  return matches.filter(isInProgress).length;
}

export interface HiddenLiveBreakdown {
  byCompetition: number;
  byFollowing: number;
  bySearch: number;
  total: number;
}

export function partitionHiddenLive(input: {
  all: readonly Match[];
  inCompetitions: readonly Match[];
  followed: readonly Match[];
  visible: readonly Match[];
}): HiddenLiveBreakdown {
  const liveIds = (matches: readonly Match[]) => new Set(matches.filter(isInProgress).map((match) => match.id));
  const inCompetitions = liveIds(input.inCompetitions);
  const followed = liveIds(input.followed);
  const visible = liveIds(input.visible);
  let byCompetition = 0;
  let byFollowing = 0;
  let bySearch = 0;
  for (const id of liveIds(input.all)) {
    if (!inCompetitions.has(id)) byCompetition += 1;
    else if (!followed.has(id)) byFollowing += 1;
    else if (!visible.has(id)) bySearch += 1;
  }
  return { byCompetition, byFollowing, bySearch, total: byCompetition + byFollowing + bySearch };
}

const matchWord = (count: number) => (count === 1 ? 'match' : 'matches');
const positiveCount = (count: number | undefined) => Math.max(0, Math.floor(count ?? 0));

function filteredRecovery(reason: LiveHiddenReason): {
  recoveryLabel: string;
  recoveryAction: LiveEmptyRecoveryAction;
  canShowAll: boolean;
} {
  if (reason === 'following')
    return { recoveryLabel: 'Show all matches', recoveryAction: 'show-all', canShowAll: true };
  if (reason === 'competition')
    return { recoveryLabel: 'Show all competitions', recoveryAction: 'show-all-competitions', canShowAll: true };
  return { recoveryLabel: 'Clear search', recoveryAction: 'clear-search', canShowAll: false };
}

export function liveEmptyState(input: LiveEmptyStateInput): LiveEmptyStateResult | null {
  const {
    checking = false,
    scoreError,
    savedLive,
    live,
    followedOnly,
    view,
    competition = 'Premier League',
    both = false,
    hiddenLiveByCompetition,
    hiddenLiveByFollowing,
    hiddenLiveBySearch,
    searchQuery,
    upcoming = null,
    now = new Date(),
  } = input;
  if (view !== 'Live') return null;
  const empty = {
    hiddenLiveCount: 0,
    hiddenLiveReason: null,
    hiddenLiveMessage: null,
    recoveryLabel: null,
    recoveryAction: null,
    nextKickoff: null,
    nextKickoffLabel: null,
  } as const;
  if (checking)
    return {
      ...empty,
      kind: 'checking',
      title: both ? 'Checking live scores' : `Checking ${competition} live scores`,
      message: 'Live status will update when the first check completes.',
      canShowAll: false,
    };
  if (savedLive) {
    const canShowAll = followedOnly;
    return {
      ...empty,
      kind: 'saved',
      title: 'Live scores awaiting confirmation',
      message: 'Saved live scores may be out of date. Refresh to check for updates.',
      canShowAll,
      recoveryLabel: canShowAll ? 'Show all matches' : null,
      recoveryAction: canShowAll ? 'show-all' : null,
    };
  }
  if (scoreError) {
    const canShowAll = followedOnly && live > 0;
    return {
      ...empty,
      kind: 'unavailable',
      title: 'Live status unavailable',
      message: `Could not check the latest ${competition} scores. Please try again.`,
      canShowAll,
      recoveryLabel: canShowAll ? 'Show all matches' : null,
      recoveryAction: canShowAll ? 'show-all' : null,
    };
  }
  const bySearch = positiveCount(hiddenLiveBySearch);
  const byFollowing = positiveCount(hiddenLiveByFollowing);
  const byCompetition = positiveCount(hiddenLiveByCompetition);
  let hiddenLiveCount = 0;
  let hiddenLiveReason: LiveHiddenReason | null = null;
  if (bySearch > 0) {
    hiddenLiveCount = bySearch;
    hiddenLiveReason = 'search';
  } else if (byFollowing > 0) {
    hiddenLiveCount = byFollowing;
    hiddenLiveReason = 'following';
  } else if (byCompetition > 0) {
    hiddenLiveCount = byCompetition;
    hiddenLiveReason = 'competition';
  } else if (followedOnly && live > 0) {
    hiddenLiveCount = live;
    hiddenLiveReason = 'following';
  }
  const summary = nextKickoffSummary(upcoming, now);
  if (hiddenLiveReason) {
    const hiddenLiveMessage =
      hiddenLiveReason === 'following'
        ? `${hiddenLiveCount} live ${matchWord(hiddenLiveCount)} outside Following.`
        : hiddenLiveReason === 'competition'
          ? `${hiddenLiveCount} live ${matchWord(hiddenLiveCount)} in other competitions.`
          : `${hiddenLiveCount} live ${matchWord(hiddenLiveCount)} outside this search.`;
    const rawQuery = searchQuery?.trim() ?? '';
    const query = rawQuery.length > 24 ? `${rawQuery.slice(0, 24)}…` : rawQuery;
    return {
      kind: 'filtered',
      title:
        hiddenLiveReason === 'following'
          ? 'No followed clubs are live'
          : hiddenLiveReason === 'competition'
            ? 'No live matches in selected competitions'
            : query
              ? `No live matches for “${query}”`
              : 'No live matches for this search',
      message: hiddenLiveMessage,
      ...filteredRecovery(hiddenLiveReason),
      hiddenLiveCount,
      hiddenLiveReason,
      hiddenLiveMessage,
      nextKickoff: summary,
      nextKickoffLabel: summary?.label ?? null,
    };
  }
  return {
    ...empty,
    kind: 'quiet',
    title: 'No live matches',
    message: '',
    canShowAll: false,
    nextKickoff: summary,
    nextKickoffLabel: summary?.label ?? null,
  };
}
