import { useMemo } from 'react';
import { groupFixtures, isInProgress } from './fixtures';
import { ALL_COMPETITIONS, leagueInfo } from './leagues';
import { matchesView, type MatchView } from './matchViews';
import { clubMatchesSearch, queryMatchesText, searchText } from './teams';
import type { Competition, Match, Settings } from './types';

export function leagueMatchesQuery(league: Competition, needle: string) {
  const info = leagueInfo(league);
  return [info.name, info.slug, info.short].some((value) => queryMatchesText(value, needle));
}

export function groupMatchesByLeague(matches: Match[]) {
  const buckets = new Map<Competition, Match[]>();
  for (const match of matches) {
    const league = match.league ?? 'premierLeague';
    const bucket = buckets.get(league);
    if (bucket) bucket.push(match);
    else buckets.set(league, [match]);
  }
  return ALL_COMPETITIONS.flatMap((league) => {
    const rows = buckets.get(league);
    return rows ? [{ league, matches: rows }] : [];
  });
}

export function useFixtureViews(
  source: Match[],
  settings: Settings | undefined,
  query: string,
  view: MatchView,
  day: Date,
  groupByCompetition: boolean,
) {
  const queryNeedle = searchText(query);
  const byView = useMemo(() => {
    const rows = matchesView(source, 'All', settings?.favorites ?? [], settings?.followedOnly);
    const all = queryNeedle
      ? rows.filter(
          (match) =>
            clubMatchesSearch(match.home, queryNeedle) ||
            clubMatchesSearch(match.away, queryNeedle) ||
            queryMatchesText(match.competition, queryNeedle) ||
            leagueMatchesQuery(match.league ?? 'premierLeague', queryNeedle),
        )
      : rows;
    const live: Match[] = [];
    const upcoming: Match[] = [];
    const results: Match[] = [];
    for (const match of all) {
      if (isInProgress(match)) live.push(match);
      else if (match.status === 'scheduled') upcoming.push(match);
      else if (match.status === 'fulltime') results.push(match);
    }
    return { All: all, Live: live, Upcoming: upcoming, Results: results, Table: [] };
  }, [source, settings?.favorites, settings?.followedOnly, queryNeedle]);
  const matches = byView[view];
  const groups = useMemo(() => {
    const byLeague = groupByCompetition && new Set(matches.map((match) => match.league ?? 'premierLeague')).size > 1;
    return groupFixtures(matches, [], day, view === 'Results' ? 'results' : 'fixtures').map((group) => ({
      ...group,
      leagues: byLeague ? groupMatchesByLeague(group.matches) : [],
    }));
  }, [matches, day, view, groupByCompetition]);
  return { byView, matches, groups, queryNeedle };
}
