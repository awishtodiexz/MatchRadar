import type { Match } from './types';

export const isLive = (match: Match) => match.status === 'live' || match.status === 'halftime';
export const isInProgress = (match: Match) => isLive(match) || match.status === 'suspended';
// A saved kickoff can be structurally valid JSON yet unparseable (damaged disk
// write, legacy format). Keep that fixture visible under its own group instead
// of letting Intl/fixture grouping throw and blank the widget.
const dayKey = (date: Date) =>
  Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const kickoffTime = (kickoff: string) => {
  const value = Date.parse(kickoff);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
};
const groupDayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

export function groupFixtures(
  matches: Match[],
  _favorites: string[] = [],
  now = new Date(),
  sort: 'fixtures' | 'results' = 'fixtures',
) {
  void _favorites;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const todayKey = dayKey(now);
  const fixtureOrder = (match: Match) => {
    if (isInProgress(match)) return 0;
    if (match.status === 'fulltime') return 2;
    return dayKey(new Date(match.kickoff)) === todayKey ? 1 : 3;
  };
  const ordered = matches.slice().sort(
    (a, b) =>
      Number(isInProgress(b)) - Number(isInProgress(a)) ||
      // Within the in-progress group, games being played lead paused ones.
      Number(isLive(b)) - Number(isLive(a)) ||
      (sort === 'fixtures' ? fixtureOrder(a) - fixtureOrder(b) : 0) ||
      (sort === 'results' || (a.status === 'fulltime' && b.status === 'fulltime')
        ? Number(!Number.isFinite(kickoffTime(a.kickoff))) - Number(!Number.isFinite(kickoffTime(b.kickoff))) ||
          kickoffTime(b.kickoff) - kickoffTime(a.kickoff)
        : kickoffTime(a.kickoff) - kickoffTime(b.kickoff)) ||
      a.id.localeCompare(b.id),
  );
  const groups = new Map<string, { label: string; matches: Match[] }>();
  for (const match of ordered) {
    const date = new Date(match.kickoff);
    const valid = !Number.isNaN(date.getTime());
    const completed = sort === 'fixtures' && match.status === 'fulltime';
    const key = isInProgress(match) ? 'live' : completed ? `completed-${dayKey(date)}` : dayKey(date);
    const dateLabel = isInProgress(match)
      ? 'LIVE NOW'
      : !valid
        ? 'DATE UNAVAILABLE'
        : dayKey(date) === todayKey
          ? `Today · ${groupDayLabel.format(date)}`
          : dayKey(date) === dayKey(tomorrow)
            ? `Tomorrow · ${groupDayLabel.format(date)}`
            : groupDayLabel.format(date);
    const label = completed ? `Results · ${dateLabel}` : dateLabel;
    if (!groups.has(key)) groups.set(key, { label, matches: [] });
    groups.get(key)!.matches.push(match);
  }
  return [...groups.entries()].map(([key, group]) => ({
    key,
    ...group,
    label:
      key === 'live' && group.matches.some((m) => m.scoreStale)
        ? group.matches.every((m) => m.scoreStale)
          ? 'SAVED LIVE SCORES'
          : 'LIVE NOW · SOME SAVED'
        : group.label,
  }));
}
