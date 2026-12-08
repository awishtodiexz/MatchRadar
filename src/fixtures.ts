import { ALL_COMPETITIONS } from './leagues';
import type { Match } from './types';

export const isLive = (match: Match) => match.status === 'live' || match.status === 'halftime';
export const isInProgress = (match: Match) => isLive(match) || match.status === 'suspended';
export type KickoffCluster = { key: string; kickoff: string | null; matches: Match[] };
// A saved kickoff can be structurally valid JSON yet unparseable (damaged disk
// write, legacy format). Keep that fixture visible under its own group instead
// of letting Intl/fixture grouping throw and blank the widget.
const dayKey = (date: Date) =>
  Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const kickoffTime = (kickoff: string) => {
  const value = Date.parse(kickoff);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
};
const competitionRank = (match: Match) => ALL_COMPETITIONS.indexOf(match.league ?? 'premierLeague');
export const compareSimultaneous = (a: Match, b: Match) =>
  competitionRank(a) - competitionRank(b) || a.home.name.localeCompare(b.home.name) || a.id.localeCompare(b.id);
export function groupKickoffClusters(matches: Match[]): KickoffCluster[] {
  const clusters: KickoffCluster[] = [];
  for (const match of matches) {
    const time = match.status === 'scheduled' ? kickoffTime(match.kickoff) : Number.POSITIVE_INFINITY;
    const shared = Number.isFinite(time);
    const key = shared ? `kickoff-${time}` : `match-${match.id}`;
    const last = clusters[clusters.length - 1];
    if (last?.key === key) last.matches.push(match);
    else clusters.push({ key, kickoff: shared ? match.kickoff : null, matches: [match] });
  }
  return clusters;
}
const groupDayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
const relativeDayLabel = (date: Date, word: string) =>
  groupDayLabel
    .formatToParts(date)
    .map((part) => (part.type === 'weekday' ? word : part.value))
    .join('');

export function groupFixtures(
  matches: Match[],
  _favorites: string[] = [],
  now = new Date(),
  sort: 'fixtures' | 'results' = 'fixtures',
) {
  void _favorites;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const todayKey = dayKey(now);
  const yesterdayKey = dayKey(yesterday);
  const fixtureOrder = (match: Match) => {
    if (isInProgress(match)) return 0;
    if (match.status === 'fulltime') return 2;
    return 1;
  };
  const ordered = matches.slice().sort((a, b) => {
    const stateOrder =
      Number(isInProgress(b)) - Number(isInProgress(a)) ||
      // Within the in-progress group, games being played lead paused ones.
      Number(isLive(b)) - Number(isLive(a)) ||
      (sort === 'fixtures' ? fixtureOrder(a) - fixtureOrder(b) : 0);
    if (stateOrder) return stateOrder;
    const aTime = kickoffTime(a.kickoff);
    const bTime = kickoffTime(b.kickoff);
    const kickoffOrder =
      sort === 'results' || (a.status === 'fulltime' && b.status === 'fulltime')
        ? Number(!Number.isFinite(aTime)) - Number(!Number.isFinite(bTime)) || bTime - aTime
        : aTime - bTime;
    return kickoffOrder || compareSimultaneous(a, b);
  });
  const groups = new Map<string, { label: string; matches: Match[] }>();
  for (const match of ordered) {
    const date = new Date(match.kickoff);
    const valid = !Number.isNaN(date.getTime());
    const completed = sort === 'fixtures' && match.status === 'fulltime';
    const progressKey = isLive(match) ? 'live' : match.status === 'suspended' ? 'suspended' : null;
    const key = progressKey ?? (completed ? `completed-${dayKey(date)}` : dayKey(date));
    const dateLabel = isLive(match)
      ? 'LIVE NOW'
      : match.status === 'suspended'
        ? 'SUSPENDED'
        : !valid
          ? 'DATE UNAVAILABLE'
          : dayKey(date) === todayKey
            ? relativeDayLabel(date, 'Today')
            : dayKey(date) === yesterdayKey
              ? relativeDayLabel(date, 'Yesterday')
              : dayKey(date) === dayKey(tomorrow)
                ? relativeDayLabel(date, 'Tomorrow')
                : groupDayLabel.format(date);
    if (!groups.has(key)) groups.set(key, { label: dateLabel, matches: [] });
    groups.get(key)!.matches.push(match);
  }
  return [...groups.entries()].map(([key, group]) => {
    const inProgressLabel = () => {
      if (key === 'suspended')
        return group.matches.every((m) => m.scoreStale) ? 'SUSPENDED · SAVED SCORES' : 'SUSPENDED';
      if (group.matches.some((m) => m.scoreStale))
        return group.matches.every((m) => m.scoreStale) ? 'SAVED LIVE SCORES' : 'LIVE NOW · SOME SAVED';
      return 'LIVE NOW';
    };
    return {
      key,
      ...group,
      kickoffClusters: groupKickoffClusters(group.matches),
      label: key === 'live' || key === 'suspended' ? inProgressLabel() : group.label,
    };
  });
}
