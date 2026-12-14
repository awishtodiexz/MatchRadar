import { leagueInfo, selectedCompetitions } from './leagues';
import { isLive, scoreStatusLabel } from './fixtures';
import type { Competition, CompetitionView, LeagueResults, Match, Snapshot } from './types';

export const competitionLeagues = (view: CompetitionView = 'premierLeague'): Competition[] =>
  selectedCompetitions(view);

export const competitionSlug = (league: Competition) => leagueInfo(league).slug;
export const competitionName = (league: Competition) => leagueInfo(league).name;

interface ViewStatus {
  updatedAt?: string | null;
  fixtureUpdatedAt?: string | null;
  fixtureError?: string | null;
  scoreError?: string | null;
  error?: string | null;
  partial?: boolean;
  hasData?: boolean;
}

const earliest = (values: Array<string | null | undefined>): string | null => {
  const present = values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)));
  if (present.length !== values.length) return null;
  return present.length ? present.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;
};
const joinErrors = (labels: string[], errors: Array<string | null | undefined>): string | null => {
  const present = errors.flatMap((error, index) => (error ? [`${labels[index]}: ${error}`] : []));
  return present.length ? present.join('; ') : null;
};

/** Status for the selected competition(s), falling back to legacy aggregate fields. */
export function competitionStatus(snapshot: Snapshot | null, view: CompetitionView = 'premierLeague'): ViewStatus {
  if (!snapshot) return {};
  const leagues = competitionLeagues(view);
  const statuses = leagues.map((league) => snapshot.leagueStatus?.[competitionSlug(league)]);
  const labels = leagues.map(competitionName);
  const hasData = snapshot.matches.some((match) => leagues.includes(match.league ?? 'premierLeague'));
  if (!statuses.some(Boolean)) {
    if (!leagues.includes('premierLeague')) return { hasData };
    return {
      updatedAt: snapshot.updatedAt,
      fixtureUpdatedAt: snapshot.fixtureUpdatedAt,
      fixtureError: snapshot.fixtureError,
      scoreError: snapshot.scoreError,
      error: snapshot.error,
      partial: snapshot.partial,
      hasData,
    };
  }
  // Only claim a checked timestamp when every selected competition reported;
  // otherwise one league's success would masquerade as complete freshness.
  const complete = statuses.every(Boolean);
  const updatedAt = complete ? earliest(statuses.map((status) => status?.updatedAt)) : null;
  const fixtureUpdatedAt = complete ? earliest(statuses.map((status) => status?.fixtureUpdatedAt)) : null;
  const fixtureError = joinErrors(
    labels,
    statuses.map((status) => status?.fixtureError),
  );
  const scoreError = joinErrors(
    labels,
    statuses.map((status) => status?.scoreError),
  );
  const errors = [fixtureError, scoreError].filter(Boolean);
  const hasSuccessfulSource = statuses.some(
    (status) =>
      !!status && ((!status.fixtureError && !!status.fixtureUpdatedAt) || (!status.scoreError && !!status.updatedAt)),
  );
  const partial = !!errors.length && hasSuccessfulSource;
  return {
    updatedAt,
    fixtureUpdatedAt,
    fixtureError,
    scoreError,
    error: errors.length ? errors.join('; ') : null,
    partial,
    hasData,
  };
}

export interface LiveScoreStatus {
  pending?: boolean;
  updatedAt: string | null;
  error: string | null;
  stale: boolean;
}

/**
 * Freshness of the live scores on screen: the oldest confirmation among them.
 * Leagues without a live match are polled far less often, so their age says
 * nothing about these scores. Null when no live match is shown.
 */
export function liveScoreStatus(snapshot: Snapshot | null, shown: Match[]): LiveScoreStatus | null {
  const live = shown.filter(isLive);
  if (!snapshot || !live.length) return null;
  const statusOf = (league: Competition) =>
    snapshot.leagueStatus?.[competitionSlug(league)] ?? (league === 'premierLeague' ? snapshot : undefined);
  const leagues = [...new Set(live.map((match) => match.league ?? 'premierLeague'))];
  return {
    updatedAt: earliest(
      live.map((match) => match.scoreUpdatedAt ?? statusOf(match.league ?? 'premierLeague')?.updatedAt),
    ),
    error: joinErrors(
      leagues.map(competitionName),
      leagues.map((league) => statusOf(league)?.scoreError),
    ),
    stale: live.some((match) => !!match.scoreStale),
    pending: live.some((match) => scoreStatusLabel(match) === 'Pending'),
  };
}

export function resultsStatus(
  results: { updatedAt?: string | null; error?: string | null; leagues?: Record<string, LeagueResults> },
  view: CompetitionView = 'premierLeague',
): ViewStatus {
  const leagues = competitionLeagues(view);
  const entries = leagues.map((league) => results.leagues?.[competitionSlug(league)]);
  if (!entries.some(Boolean)) {
    if (!leagues.includes('premierLeague')) return {};
    return { updatedAt: results.updatedAt, error: results.error };
  }
  const labels = leagues.map(competitionName);
  const complete = entries.every(Boolean);
  const updatedAt = complete ? earliest(entries.map((entry) => entry?.updatedAt)) : null;
  const error = joinErrors(
    labels,
    entries.map((entry) => entry?.error),
  );
  return { updatedAt, error };
}

const failureParts = (leagues: Competition[], failed: (league: Competition) => string[]) =>
  leagues.flatMap((league) => {
    const scopes = failed(league);
    return scopes.length ? [`${competitionName(league)} ${scopes.join(' and ')}`] : [];
  });

const failureLine = (leagues: Competition[], failed: (league: Competition) => string[]) => {
  const parts = failureParts(leagues, failed);
  return parts.length ? `${parts.join(', ')} unavailable` : null;
};

const summariseParts = (parts: string[]) =>
  !parts.length
    ? null
    : parts.length > 2
      ? `${parts.length} competitions unavailable`
      : `${parts.join(', ')} unavailable`;

export function failureDetail(snapshot: Snapshot | null, view: CompetitionView = 'premierLeague'): string | null {
  const leagueStatus = snapshot?.leagueStatus;
  if (!leagueStatus) return null;
  return failureLine(competitionLeagues(view), (league) => {
    const status = leagueStatus[competitionSlug(league)];
    return [...(status?.fixtureError ? ['fixtures'] : []), ...(status?.scoreError ? ['scores'] : [])];
  });
}

export function failureSummary(snapshot: Snapshot | null, view: CompetitionView = 'premierLeague'): string | null {
  const leagueStatus = snapshot?.leagueStatus;
  if (!leagueStatus) return null;
  return summariseParts(
    failureParts(competitionLeagues(view), (league) => {
      const status = leagueStatus[competitionSlug(league)];
      return [...(status?.fixtureError ? ['fixtures'] : []), ...(status?.scoreError ? ['scores'] : [])];
    }),
  );
}

export function resultsFailureDetail(
  results: { leagues?: Record<string, LeagueResults> },
  view: CompetitionView = 'premierLeague',
): string | null {
  if (!results.leagues) return null;
  return failureLine(competitionLeagues(view), (league) =>
    results.leagues?.[competitionSlug(league)]?.error ? ['results'] : [],
  );
}

export function resultsFailureSummary(
  results: { leagues?: Record<string, LeagueResults> },
  view: CompetitionView = 'premierLeague',
): string | null {
  if (!results.leagues) return null;
  return summariseParts(
    failureParts(competitionLeagues(view), (league) =>
      results.leagues?.[competitionSlug(league)]?.error ? ['results'] : [],
    ),
  );
}

/** The host-wide ESPN rate-limit deadline while it is still in the future. */
export function rateLimitedUntil(snapshot: Snapshot | null, now = Date.now()): string | null {
  const until = snapshot?.rateLimitedUntil;
  return until && Date.parse(until) > now ? until : null;
}

/** A live score not confirmed within this window is saved data, not live data. */
export const LIVE_SCORE_STALE_MS = 150_000;
/** Below this age a successful check is "just now" rather than merely cached. */
export const RECENT_FRESH_MS = 5 * 60_000;
/** Default age after which a successful feed check counts as saved/stale data. */
export const DEFAULT_FRESH_WINDOW_MS = 35 * 60_000;

export const confirmedAt = (timestamp: string | null | undefined, now: number): number | null => {
  if (!timestamp) return null;
  const parsed = Date.parse(timestamp);
  return parsed <= now ? parsed : null;
};

export const ageMsOf = (timestamp: string | null | undefined, now: number): number | null => {
  const at = confirmedAt(timestamp, now);
  return at === null ? null : now - at;
};

export function updateStatus(
  snapshot: Snapshot | null,
  view: CompetitionView = 'premierLeague',
  now = Date.now(),
  refreshFailed = false,
  live: LiveScoreStatus | null = null,
): { label: string; timestamp?: string | null } {
  const status = footerStatus(snapshot, view, now, refreshFailed, live);
  const timestamp = status.label === 'Paused until' ? status.retryAfter : status.timestamp;
  return timestamp === null && status.label === 'Connecting…'
    ? { label: status.label }
    : { label: status.label, timestamp };
}

type FreshnessState = 'live' | 'fresh' | 'refreshing' | 'stale' | 'offline' | 'error' | 'loading';
type FreshnessTone = 'live' | 'fresh' | 'stale' | 'error' | 'neutral';

export interface FooterStatus {
  state: FreshnessState;
  tone: FreshnessTone;
  /** Same copy as `updateStatus` (or the section label), safe to render beside the age. */
  label: string;
  /** Short meaning for the footer tooltip / status-dot aria text. */
  detail: string;
  /** Last successful relevant timestamp. Never a failed attempt or a retry deadline. */
  timestamp: string | null;
  /** Rate-limit deadline while paused; null otherwise. */
  retryAfter: string | null;
  /** Milliseconds until `retryAfter`; null when not paused. */
  retryInMs: number | null;
  /** Age of `timestamp` at `now`; null when there is no parseable timestamp. */
  ageMs: number | null;
  partial: boolean;
}

interface FooterSection {
  name: string;
  scope?: string;
  updatedAt?: string | null;
  error?: string | null;
  stale?: boolean;
  loading?: boolean;
  tracksFeedRefresh?: boolean;
}

export interface FooterStatusOptions {
  /** Initial load in flight (App owns the store flag). */
  loading?: boolean;
  /** Load finished with no snapshot at all (App owns this derivation). */
  feedUnavailable?: boolean;
  /** Age past which a successful check is stale. Defaults to 35 minutes. */
  freshWindowMs?: number;
  /** Per-section source (results, fixtures, standings, details) when one is on screen. */
  section?: FooterSection | null;
}

/**
 * Structured footer status for App.tsx: one derivation behind the copy, the
 * tooltip and the status-dot tone, so the three can never disagree.
 *
 * `timestamp` is always the last successful relevant confirmation. A failed
 * or no-op refresh keeps the previous timestamp (see `refreshFailed`), a
 * rate limit keeps it in `timestamp` and puts the deadline in `retryAfter`,
 * and a refresh in flight keeps it beside "Updating…".
 */
export function footerStatus(
  snapshot: Snapshot | null,
  view: CompetitionView = 'premierLeague',
  now = Date.now(),
  refreshFailed = false,
  live: LiveScoreStatus | null = null,
  options: FooterStatusOptions = {},
): FooterStatus {
  const freshWindowMs = options.freshWindowMs ?? DEFAULT_FRESH_WINDOW_MS;
  const limited = rateLimitedUntil(snapshot, now);
  const retryInMs = limited ? Math.max(0, Date.parse(limited) - now) : null;
  const section = options.section ?? null;
  const make = (
    state: FreshnessState,
    tone: FreshnessTone,
    label: string,
    detail: string,
    timestamp: string | null,
    partial = false,
  ): FooterStatus => ({
    state,
    tone,
    label,
    detail,
    timestamp,
    retryAfter: limited,
    retryInMs,
    ageMs: ageMsOf(timestamp, now),
    partial,
  });

  if (options.feedUnavailable) return make('offline', 'error', 'Matches unavailable', 'Feed unavailable', null);

  const status = competitionStatus(snapshot, view);
  const lastSuccess = live?.updatedAt ?? status.updatedAt ?? status.fixtureUpdatedAt ?? null;

  if (section) {
    const prefix = section.scope ? `${section.scope} · ` : '';
    const sectionAge = ageMsOf(section.updatedAt, now);
    if (limited) return make('error', 'stale', 'Paused until', 'Feed paused', section.updatedAt ?? lastSuccess);
    if (section.loading)
      return make(
        'refreshing',
        'neutral',
        `Updating ${section.scope ? `${section.scope} ` : ''}${section.name.toLowerCase()}…`,
        'Refreshing…',
        section.updatedAt ?? lastSuccess,
      );
    if (section.error || section.stale)
      return section.updatedAt
        ? make('offline', 'stale', `${prefix}Saved ${section.name.toLowerCase()}`, 'Saved data', section.updatedAt)
        : make('error', 'error', `${prefix}${section.name} unavailable`, 'Feed unavailable', null);
    if (section.tracksFeedRefresh && refreshFailed)
      return section.updatedAt
        ? make(
            'error',
            'stale',
            `${prefix}Refresh failed · saved ${section.name.toLowerCase()}`,
            'Saved data',
            section.updatedAt,
          )
        : make('error', 'error', `${prefix}Refresh failed`, 'Update failed', null);
    if (section.updatedAt) {
      if (sectionAge === null || sectionAge > freshWindowMs)
        return make('stale', 'stale', `${prefix}${section.name} updated`, 'Saved data', section.updatedAt);
      if (live && !live.error && !live.stale && (ageMsOf(live.updatedAt, now) ?? Infinity) <= LIVE_SCORE_STALE_MS)
        return make('live', 'live', `${prefix}${section.name} updated`, 'Live feed connected', section.updatedAt);
      return make(
        'fresh',
        'fresh',
        `${prefix}${section.name} updated`,
        sectionAge < RECENT_FRESH_MS ? 'Up to date' : 'Cached data',
        section.updatedAt,
      );
    }
    return make('loading', 'neutral', `${prefix}Checking ${section.name.toLowerCase()}…`, 'Checking for data…', null);
  }

  if (snapshot?.refreshing) return make('refreshing', 'neutral', 'Updating…', 'Refreshing scores…', lastSuccess);
  if (limited) return make('error', 'stale', 'Paused until', 'Feed paused', lastSuccess);

  if (live) {
    if (live.pending)
      return make(live.error ? 'offline' : 'stale', 'stale', 'Live scores pending', 'Waiting for scores', null);
    const liveAge = ageMsOf(live.updatedAt, now);
    if (live.error) return make('offline', 'stale', 'Live scores saved · update failed', 'Saved data', live.updatedAt);
    if (live.stale || (live.updatedAt && (liveAge === null || liveAge > LIVE_SCORE_STALE_MS)))
      return make('stale', 'stale', 'Live scores saved', 'Saved data', live.updatedAt);
    if (refreshFailed)
      return live.updatedAt
        ? make('error', 'stale', 'Refresh failed · showing saved', 'Saved data', live.updatedAt)
        : make('error', 'error', 'Refresh failed · showing saved', 'Update failed', null);
    if (live.updatedAt) return make('live', 'live', 'Live scores updated', 'Live feed connected', live.updatedAt);
    return make('loading', 'neutral', 'Checking live scores…', 'Checking for data…', null);
  }

  if (status.error) {
    const saved = status.updatedAt ?? status.fixtureUpdatedAt ?? null;
    if (status.partial) return make('stale', 'stale', 'Partial update · showing saved', 'Saved data', saved, true);
    if (saved) return make('offline', 'stale', 'Scores unavailable · saved', 'Saved data', saved);
    if (status.hasData) return make('offline', 'stale', 'Scores unavailable · showing saved', 'Saved data', null);
    return make('error', 'error', 'Scores unavailable', 'Feed unavailable', null);
  }
  if (refreshFailed) {
    const saved = status.updatedAt ?? status.fixtureUpdatedAt ?? null;
    return saved
      ? make('error', 'stale', 'Refresh failed · showing saved', 'Saved data', saved)
      : make('error', 'error', 'Refresh failed', 'Update failed', null);
  }
  if (status.updatedAt || status.fixtureUpdatedAt) {
    const timestamp = status.updatedAt ?? status.fixtureUpdatedAt ?? null;
    const label = status.updatedAt ? 'Updated' : 'Fixtures updated';
    const age = ageMsOf(timestamp, now);
    return age === null || age > freshWindowMs
      ? make('stale', 'stale', label, 'Saved data', timestamp)
      : make('fresh', 'fresh', label, age < RECENT_FRESH_MS ? 'Up to date' : 'Cached data', timestamp);
  }
  return make('loading', 'neutral', 'Connecting…', 'Checking for data…', null);
}
