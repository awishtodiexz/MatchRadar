import { ALL_COMPETITIONS } from './leagues';
import type { Match } from './types';

export const isLive = (match: Match) => match.status === 'live' || match.status === 'halftime';
export const isInProgress = (match: Match) => isLive(match) || match.status === 'suspended';
export function scoreStatusLabel(match: Pick<Match, 'scoreStale' | 'status' | 'homeScore' | 'awayScore'>) {
  if (!match.scoreStale) return '';
  return ['live', 'halftime', 'suspended', 'fulltime'].includes(match.status) &&
    (match.homeScore === null || match.awayScore === null)
    ? 'Pending'
    : 'Saved';
}
export const isKickoffDelayed = (match: Match) => match.status === 'scheduled' && /delayed/i.test(match.detail);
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
  const tomorrowKey = dayKey(tomorrow);
  const fixtureOrder = (match: Match) => {
    if (isInProgress(match)) return 0;
    if (match.status === 'fulltime') return 2;
    return 1;
  };
  // Parse each kick-off once; the comparator would otherwise re-parse the
  // same strings O(N log N) times on a 240-match list.
  const kickoffMs = new Map(matches.map((match) => [match, kickoffTime(match.kickoff)]));
  const ordered = matches.slice().sort((a, b) => {
    const stateOrder =
      Number(isInProgress(b)) - Number(isInProgress(a)) ||
      // Within the in-progress group, games being played lead paused ones.
      Number(isLive(b)) - Number(isLive(a)) ||
      (sort === 'fixtures' ? fixtureOrder(a) - fixtureOrder(b) : 0);
    if (stateOrder) return stateOrder;
    const aTime = kickoffMs.get(a)!;
    const bTime = kickoffMs.get(b)!;
    const kickoffOrder =
      sort === 'results' || (a.status === 'fulltime' && b.status === 'fulltime')
        ? Number(!Number.isFinite(aTime)) - Number(!Number.isFinite(bTime)) || bTime - aTime
        : aTime - bTime;
    return kickoffOrder || compareSimultaneous(a, b);
  });
  const groups = new Map<string, { label: string; matches: Match[] }>();
  for (const match of ordered) {
    const parsed = kickoffMs.get(match)!;
    const date = new Date(parsed);
    const valid = Number.isFinite(parsed);
    const completed = sort === 'fixtures' && match.status === 'fulltime';
    const progressKey = isLive(match) ? 'live' : match.status === 'suspended' ? 'suspended' : null;
    const day = dayKey(date);
    const key = progressKey ?? (completed ? `completed-${day}` : day);
    const existing = groups.get(key);
    if (existing) {
      existing.matches.push(match);
      continue;
    }
    const dateLabel = isLive(match)
      ? 'LIVE NOW'
      : match.status === 'suspended'
        ? 'SUSPENDED'
        : !valid
          ? 'DATE UNAVAILABLE'
          : day === todayKey
            ? relativeDayLabel(date, 'Today')
            : day === yesterdayKey
              ? relativeDayLabel(date, 'Yesterday')
              : day === tomorrowKey
                ? relativeDayLabel(date, 'Tomorrow')
                : groupDayLabel.format(date);
    groups.set(key, { label: dateLabel, matches: [match] });
  }
  return [...groups.entries()].map(([key, group]) => {
    const inProgressLabel = () => {
      if (group.matches.some((m) => scoreStatusLabel(m) === 'Pending')) {
        if (key === 'suspended') return 'SUSPENDED';
        return group.matches.every((m) => scoreStatusLabel(m) === 'Pending')
          ? 'LIVE SCORES PENDING'
          : 'LIVE NOW · SOME PENDING';
      }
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
