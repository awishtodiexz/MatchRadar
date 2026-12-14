import type { Match, TemperatureUnit, TimeFormat } from './types';
// Keep non-component helpers separate so component edits retain Vite Fast Refresh.
// Formatters are immutable and locale-bound for the session; rebuilding one per
// label cost ~55µs and happens dozens of times per poll.
const dayMonth = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const systemHour12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
const timeSystem = new Intl.DateTimeFormat(undefined, {
  hour: systemHour12 === false ? '2-digit' : 'numeric',
  minute: '2-digit',
});
const time12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });
const time24 = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
let preferredTimeFormat: TimeFormat = 'system';
export const setPreferredTimeFormat = (format: TimeFormat = 'system') => {
  preferredTimeFormat = format;
};
// Saved state is checked for shape, not semantics. A damaged timestamp string
// must degrade to a readable label instead of throwing during render and
// blanking the whole widget with no recovery path.
const parsed = (date: string) => {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? null : value;
};
export const dateLabel = (date: string) => {
  const value = parsed(date);
  return value ? dayMonth.format(value) : 'Date unavailable';
};
export const timeLabel = (date: string, format: TimeFormat = preferredTimeFormat) => {
  const value = parsed(date);
  if (!value) return 'Time unavailable';
  const formatter = format === '12h' ? time12 : format === '24h' ? time24 : timeSystem;
  return formatter.format(value);
};
export const formatTemperature = (temperatureF: number, unit: TemperatureUnit = 'celsius') => {
  if (!Number.isFinite(temperatureF)) return '–';
  return unit === 'fahrenheit' ? `${Math.round(temperatureF)}°F` : `${Math.round(((temperatureF - 32) * 5) / 9)}°C`;
};
// Rust normalizes these outcomes to fixed details (provider.rs).
const isAbandoned = (match: Match) => match.status === 'cancelled' && match.detail === 'Abandoned';
export const isForfeit = (match: Match) => match.status === 'fulltime' && match.detail === 'Forfeit';
export const isAfterExtraTime = (match: Match) => /\baet\b|after extra time/i.test(match.detail);
export const decidedOnPenalties = (match: Match) =>
  Boolean(match.shootout) || /\bpen(?:alties|alty|s)?\b/i.test(match.detail);
export const resultLabel = (match: Match) => {
  if (isForfeit(match)) return 'FF';
  if (decidedOnPenalties(match)) return 'PEN';
  if (isAfterExtraTime(match)) return 'AET';
  return 'FT';
};
export const shootoutResult = (match: Match) => {
  const tally = match.shootout;
  if (match.status !== 'fulltime' || !tally || tally.home === tally.away) return null;
  const side = tally.home > tally.away ? 'home' : 'away';
  return {
    side,
    tally: `${tally.home}–${tally.away}`,
    outcome: `${match[side].name} won ${Math.max(tally.home, tally.away)}–${Math.min(tally.home, tally.away)} on penalties`,
  };
};
export const resultWinner = (match: Match) => {
  if (match.status !== 'fulltime') return null;
  if (resultLabel(match) === 'PEN') return shootoutResult(match)?.side ?? null;
  const { homeScore, awayScore } = match;
  if (homeScore == null || awayScore == null || homeScore === awayScore) return null;
  return homeScore > awayScore ? 'home' : 'away';
};
export const closedNote = (match: Match) =>
  isAbandoned(match) ? 'This match was abandoned.' : 'This match was cancelled.';
export const matchButtonId = (id: string) => 'match-open-' + encodeURIComponent(id);
// "Today"/"Tomorrow"/"Yesterday" reads faster than a date for nearby kick-offs.
export const relativeDay = (date: string, now = new Date()) => {
  const value = parsed(date);
  if (!value) return 'Date unavailable';
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const diff = day(value) - day(now);
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : dayMonth.format(value);
};
// Split "02:30 PM" so the meridiem can be set smaller than the digits.
export const timeParts = (label: string) => {
  const match = label.match(/^(.*?)(\s*[AaPp]\.?\s?[Mm]\.?)$/);
  return match ? ([match[1], match[2]] as const) : ([label, ''] as const);
};
export const redCardSummary = (match: Match) =>
  (['home', 'away'] as const)
    .flatMap((side) => {
      const count = match.redCards?.[side] ?? 0;
      return count ? [`${match[side].name} ${count} red ${count === 1 ? 'card' : 'cards'}`] : [];
    })
    .join(', ');
// "Updated 2m ago" reads faster than a wall-clock time for freshness labels.
// Older than a day falls back to the date so stale data never looks current.
export const relativeAge = (date: string, now = Date.now()) => {
  const value = parsed(date);
  if (!value || value.getTime() > now) return 'time unavailable';
  const seconds = Math.round((now - value.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return dayMonth.format(value);
};
// Providers write added time as "90'+7'"; football convention is "90+7'".
export const formatMinute = (minute: string) => {
  const added = /^\s*(\d+)\s*[′']?\s*\+\s*(\d+)\s*[′']?\s*$/.exec(minute);
  if (added) return `${added[1]}+${added[2]}'`;
  const plain = /^\s*(\d+)\s*[′']?\s*$/.exec(minute);
  return plain ? `${plain[1]}'` : minute;
};
const EAST_ASIAN_SURNAMES =
  /^(?:kim|lee|yi|park|pak|choi|jung|jeong|chung|kang|cho|jo|yoon|yun|jang|chang|lim|im|han|oh|seo|suh|shin|kwon|hwang|ahn|an|song|ryu|yoo|yu|hong|ko|koh|moon|mun|yang|son|bae|baek|paik|heo|huh|nam|sim|shim|noh|roh|ha|jeon|jun|kwak|seong|sung|cha|joo|ju|woo|koo|gu|min|na|eom|um|seol|byun|byeon|ki|koo|ji)$/i;

/**
 * Detects family-name-first East Asian names in provider feeds (e.g. "Lee Kang-In",
 * "Kim Min-Jae", "Son Heung-Min", "Lee Kang In") so we never abbreviate the surname
 * to "L. Kang-In".
 */
export const isEastAsianSurnameFirst = (name: string): boolean => {
  const words = name.trim().split(/\s+/);
  if (words.length === 2 && EAST_ASIAN_SURNAMES.test(words[0])) {
    return /^[A-Z][a-z]{1,5}-[A-Za-z][a-z]{1,5}$/.test(words[1]);
  }
  if (words.length === 3 && EAST_ASIAN_SURNAMES.test(words[0])) {
    return /^[A-Z][a-z]{1,5}$/.test(words[1]) && /^[A-Z][a-z]{1,5}$/.test(words[2]);
  }
  return false;
};

// Abbreviate "Brandon Thomas-Asante" → "B. Thomas-Asante", preserving compound surnames
// and family-name-first East Asian names ("Lee Kang-In" → "Lee Kang-In").
export const shortPlayerName = (name: string) => {
  const trimmed = name.trim();
  const words = trimmed.split(/\s+/);
  if (words.length < 2) return trimmed;
  if (isEastAsianSurnameFirst(trimmed)) return trimmed;
  let surnameStart = words.length - 1;
  while (
    surnameStart > 1 &&
    /^(mac|mc|o['’]|st\.|san|de|del|da|das|do|dos|di|van|von|der|den|la|le|el|al|bin|ben)$/i.test(
      words[surnameStart - 1],
    )
  )
    surnameStart--;
  // Index by code point, not UTF-16 unit: names starting with an astral
  // character (e.g. CJK extension ideographs) would otherwise abbreviate to
  // a lone surrogate half that renders as a replacement glyph.
  return `${Array.from(words[0])[0] ?? words[0]}. ${words.slice(surnameStart).join(' ')}`;
};
export const aggregateLabel = (aggregate: string | null | undefined, style: 'short' | 'long' = 'short') => {
  const cleaned = aggregate
    ?.trim()
    .replace(/^\s*agg(?:regate)?\.?:?\s*/i, '')
    .replace(/\s*agg(?:regate)?\.?\s*$/i, '')
    .trim();
  if (!cleaned) return '';
  return `${style === 'long' ? 'Aggregate' : 'Agg'} ${cleaned}`;
};
export const shortTieLeg = (leg: string | null | undefined) => {
  const trimmed = leg?.trim() ?? '';
  if (!trimmed) return '';
  return trimmed
    .replace(/\bQuarter-finals?\b/gi, 'QF')
    .replace(/\bSemi-finals?\b/gi, 'SF')
    .replace(/\bRound of 16\b/gi, 'R16')
    .replace(/\bKnockout round play-offs?\b/gi, 'Play-offs');
};
export const unannouncedLineupNote = (kickoff: string, nowMs = Date.now()) => {
  const kickoffMs = Date.parse(kickoff);
  const remaining = Number.isFinite(kickoffMs) ? kickoffMs - nowMs : Number.NaN;
  if (Number.isFinite(remaining) && remaining >= 0 && remaining <= 60 * 60_000) {
    return 'Lineups have not been published yet.';
  }
  return 'Lineups usually appear about an hour before kick-off.';
};
