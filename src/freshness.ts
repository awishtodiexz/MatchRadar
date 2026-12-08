import { leagueInfo, selectedCompetitions } from './leagues';
import { isLive } from './fixtures';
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

const failureLine = (leagues: Competition[], failed: (league: Competition) => string[]) => {
  const parts = leagues.flatMap((league) => {
    const scopes = failed(league);
    return scopes.length ? [`${competitionName(league)} ${scopes.join(' and ')}`] : [];
  });
  return parts.length ? `${parts.join(', ')} unavailable` : null;
};

export function failureDetail(snapshot: Snapshot | null, view: CompetitionView = 'premierLeague'): string | null {
  const leagueStatus = snapshot?.leagueStatus;
  if (!leagueStatus) return null;
  return failureLine(competitionLeagues(view), (league) => {
    const status = leagueStatus[competitionSlug(league)];
    return [...(status?.fixtureError ? ['fixtures'] : []), ...(status?.scoreError ? ['scores'] : [])];
  });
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

/** The host-wide ESPN rate-limit deadline while it is still in the future. */
export function rateLimitedUntil(snapshot: Snapshot | null, now = Date.now()): string | null {
  const until = snapshot?.rateLimitedUntil;
  return until && Date.parse(until) > now ? until : null;
}

export function updateStatus(
  snapshot: Snapshot | null,
  view: CompetitionView = 'premierLeague',
  now = Date.now(),
  refreshFailed = false,
  live: LiveScoreStatus | null = null,
): { label: string; timestamp?: string | null } {
  if (snapshot?.refreshing) return { label: 'Updating…' };
  // A manual refresh cannot bypass the provider's cooldown; say so instead of
  // flashing the spinner and silently leaving the data unchanged.
  const limited = rateLimitedUntil(snapshot, now);
  if (limited) return { label: 'Paused until', timestamp: limited };
  if (live) {
    const label =
      live.error || live.stale
        ? 'Live scores saved'
        : refreshFailed
          ? 'Refresh failed · showing saved'
          : live.updatedAt
            ? 'Live scores updated'
            : 'Checking live scores…';
    return { label, timestamp: live.updatedAt };
  }
  const status = competitionStatus(snapshot, view);
  if (status.error) {
    const saved = status.updatedAt ?? status.fixtureUpdatedAt;
    const label = status.partial
      ? 'Partial update · showing saved'
      : saved
        ? 'Scores unavailable · saved'
        : status.hasData
          ? 'Scores unavailable · showing saved'
          : 'Scores unavailable';
    return { label, timestamp: saved };
  }
  if (refreshFailed) {
    const saved = status.updatedAt ?? status.fixtureUpdatedAt;
    return { label: saved ? 'Refresh failed · showing saved' : 'Refresh failed', timestamp: saved };
  }
  if (status.updatedAt) return { label: 'Updated', timestamp: status.updatedAt };
  if (status.fixtureUpdatedAt) return { label: 'Fixtures updated', timestamp: status.fixtureUpdatedAt };
  return { label: 'Connecting…' };
}
