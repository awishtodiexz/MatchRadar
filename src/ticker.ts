import { isInProgress, isLive } from './fixtures';
import type { Match } from './types';

const KICKOFF_GRACE_MS = 30 * 60_000;
const RECENT_FT_KICKOFF_MS = 180 * 60_000;
const RECENT_FT_UPDATED_MS = 60 * 60_000;

function isRecentFullTime(match: Match, now: number): boolean {
  if (match.status !== 'fulltime') return false;
  const kickoff = Date.parse(match.kickoff);
  if (!Number.isFinite(kickoff) || kickoff > now) return false;
  if (now - kickoff <= RECENT_FT_KICKOFF_MS) return true;
  const updated = match.scoreUpdatedAt ? Date.parse(match.scoreUpdatedAt) : NaN;
  return Number.isFinite(updated) && now - updated <= RECENT_FT_UPDATED_MS && now - kickoff <= 270 * 60_000;
}

export function tickerMatches(matches: Match[], favorites: string[], now: number): Match[] {
  const followed = (match: Match) => favorites.includes(match.home.id) || favorites.includes(match.away.id);
  const priority = (match: Match) =>
    isInProgress(match) ? (match.scoreStale ? 2 : isLive(match) ? 0 : 1) : match.status === 'fulltime' ? 3 : 4;
  return matches
    .filter(
      (match) =>
        isInProgress(match) ||
        isRecentFullTime(match, now) ||
        (match.status === 'scheduled' && Date.parse(match.kickoff) > now - KICKOFF_GRACE_MS),
    )
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        Number(followed(b)) - Number(followed(a)) ||
        Date.parse(a.kickoff) - Date.parse(b.kickoff) ||
        a.id.localeCompare(b.id),
    );
}
