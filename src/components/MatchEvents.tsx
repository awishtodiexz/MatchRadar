import ArrowDown from 'lucide-react/icons/arrow-down';
import ArrowLeftRight from 'lucide-react/icons/arrow-left-right';
import ArrowUp from 'lucide-react/icons/arrow-up';
import Bandage from 'lucide-react/icons/bandage';
import ChevronDown from 'lucide-react/icons/chevron-down';
import CirclePause from 'lucide-react/icons/circle-pause';
import CirclePlay from 'lucide-react/icons/circle-play';
import ClipboardList from 'lucide-react/icons/clipboard-list';
import ClockPlus from 'lucide-react/icons/clock-plus';
import CornerUpRight from 'lucide-react/icons/corner-up-right';
import Crosshair from 'lucide-react/icons/crosshair';
import FlagTriangleRight from 'lucide-react/icons/flag-triangle-right';
import Footprints from 'lucide-react/icons/footprints';
import Hand from 'lucide-react/icons/hand';
import MessageSquare from 'lucide-react/icons/message-square';
import MonitorPlay from 'lucide-react/icons/monitor-play';
import OctagonAlert from 'lucide-react/icons/octagon-alert';
import OctagonX from 'lucide-react/icons/octagon-x';
import Pause from 'lucide-react/icons/pause';
import Play from 'lucide-react/icons/play';

import Shield from 'lucide-react/icons/shield';
import Target from 'lucide-react/icons/target';
import Whistle from 'lucide-react/icons/whistle';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { EventRow } from './WidgetUi';

type Event = MatchSummary['events'][number];
import {
  eventLabel,
  eventIconKey,
  eventTeamId,
  formatVarDetail,
  isGoal,
  isMatchGoal,
  goalAssist,
  isCard,
  isSecondYellowEvent,
  isSubstitution,
  isVarReview,
  varLabel,
  type EventIconKey,
} from './matchEventKinds';
import { formatMinute } from '../presentation';
import { teamCode } from '../teams';
const periodLabel = (period: number) =>
  period === 0
    ? 'Before match'
    : period === 1
      ? 'First half'
      : period === 2
        ? 'Second half'
        : period === 3
          ? 'Extra time · first half'
          : period === 4
            ? 'Extra time · second half'
            : 'Penalties';

// Provider clock values can disagree with the minute it displays. Added-time
// commentary often carries elapsed seconds past the recorded final whistle
// (e.g. 90'+4' = 5632) while the final whistle is capped at 5400. Order by the
// minute the provider shows, then use the numeric clock only as a tie-breaker.
const isFullTimeBoundary = (kind: string) => /^(full-?time|end-regular-time|end-extra-time|end-match)$/i.test(kind);
const isPeriodEndBoundary = (kind: string) => isFullTimeBoundary(kind) || /^half-?time$|^halftime$/i.test(kind);
const isSyntheticFullTime = (event: Event) =>
  event.kind === 'full-time' && (/^ft$/i.test(event.minute.trim()) || /^match ends\b/i.test(event.text.trim()));
const parseClock = (minute: string): { minute: number; added: number } | 'full-time' | 'before' | null => {
  const trimmed = minute.trim();
  if (/^ft$/i.test(trimmed)) return 'full-time';
  if (/^before$/i.test(trimmed)) return 'before';
  const match = /^(\d+)(?:\s*[′']?\s*\+\s*(\d+))?/.exec(trimmed);
  if (!match) return null;
  const parsedMinute = Number(match[1]);
  const parsedAdded = Number(match[2] ?? 0);
  return Number.isFinite(parsedMinute) && Number.isFinite(parsedAdded)
    ? { minute: parsedMinute, added: parsedAdded }
    : null;
};

const safeSeconds = (event: Event) => (Number.isFinite(event.seconds) ? event.seconds : 0);
export const minuteSeconds = (minute: string) => {
  const clock = parseClock(minute);
  if (clock === 'full-time') return Number.POSITIVE_INFINITY;
  if (clock === 'before') return -1;
  return clock ? clock.minute * 60 + clock.added : null;
};
/**
 * Where a row sits on its period's clock: the minute the provider shows, then
 * how far past that minute it reaches, both in minutes. Added time is stoppage
 * inside its own minute rather than elapsed time, so 45'+10' stays after 45'+2'
 * and before 46' even when a feed stamps the opener into the first-half period.
 * A row the provider only times numerically keeps its seconds inside that
 * minute, so a real 45:30 still lands before 45'+2'.
 */
const clockKey = (event: Event) => {
  const clock = parseClock(event.minute);
  if (clock === 'full-time') return Number.POSITIVE_INFINITY;
  if (clock === 'before') return -1;
  const seconds = safeSeconds(event);
  const { minute, added } = clock ?? {
    minute: Math.floor(seconds / 60),
    added: (seconds % 60) / 60,
  };
  return minute * 3600 + added * 60;
};
const eventClock = (event: Event) => (isSyntheticFullTime(event) ? Number.POSITIVE_INFINITY : clockKey(event));
export const dedupeMatchEndEvents = (events: Event[]) => {
  const corrected = events.map((event) =>
    /^half-?time$/i.test(event.kind) && /^second half ends\b/i.test(event.text.trim())
      ? { ...event, kind: 'end-regular-time' }
      : event,
  );
  const timedEndPeriods = new Set(
    corrected
      .filter((event) => isFullTimeBoundary(event.kind) && !isSyntheticFullTime(event))
      .map((event) => event.period),
  );
  return corrected.filter((event) => !(isSyntheticFullTime(event) && timedEndPeriods.has(event.period)));
};
const incidentPlayerKey = (event: Event) => event.participants?.[0]?.trim().toLocaleLowerCase() || '';

const FOLD_MAP: Record<string, string> = {
  ı: 'i',
  ø: 'o',
  æ: 'a',
  œ: 'o',
  ß: 's',
  đ: 'd',
  ð: 'd',
  ł: 'l',
  þ: 't',
  ħ: 'h',
  ŋ: 'n',
  ƒ: 'f',
  ſ: 's',
};
const foldLetter = (letter: string) => {
  if (letter === 'İ') return 'i';
  const lower = letter.toLocaleLowerCase();
  const mapped = FOLD_MAP[lower];
  if (mapped) return mapped;
  const stripped = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return stripped.charAt(0) || lower;
};
const foldName = (value: string) => Array.from(value.normalize('NFC'), foldLetter).join('');
const nameRichness = (value: string) => Array.from(value).filter((letter) => (letter.codePointAt(0) ?? 0) > 127).length;

/** Merge a bare foul into a card when both describe the exact same player's incident at the same minute. */
export const groupSameIncidentEvents = (events: Event[]): Event[] => {
  const cardIncidents = new Set<string>();
  for (const event of events) {
    if (!isCard(event.kind)) continue;
    const player = incidentPlayerKey(event);
    if (!player) continue;
    cardIncidents.add(`${event.period}|${formatMinute(event.minute)}|${event.teamId ?? ''}|${player}`);
  }
  const fouledPlayers = new Set(
    events
      .filter((event) => eventIconKey(event.kind) === 'foul' && event.participants?.[1])
      .map((event) => `${event.period}|${formatMinute(event.minute)}|${foldName(event.participants![1].trim())}`),
  );
  return events.filter((event) => {
    if (eventIconKey(event.kind) === 'free-kick')
      return !fouledPlayers.has(`${event.period}|${formatMinute(event.minute)}|${foldName(incidentPlayerKey(event))}`);
    if (eventIconKey(event.kind) !== 'foul') return true;
    const player = incidentPlayerKey(event);
    if (!player) return true;
    const key = `${event.period}|${formatMinute(event.minute)}|${event.teamId ?? ''}|${player}`;
    return !cardIncidents.has(key);
  });
};

const chronological = (events: Event[]) =>
  dedupeMatchEndEvents(events).sort(
    (a, b) =>
      a.period - b.period ||
      Number(isPeriodEndBoundary(a.kind)) - Number(isPeriodEndBoundary(b.kind)) ||
      eventClock(a) - eventClock(b) ||
      safeSeconds(a) - safeSeconds(b),
  );

export function FootballIcon({ size = 14, ownGoal = false }: { size?: number; ownGoal?: boolean }) {
  const small = size <= 12;
  const seam = ownGoal ? 'var(--own-goal-seam)' : 'var(--football-seam)';
  return (
    <svg className="football-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle
        cx="12"
        cy="12"
        r="10.5"
        fill={ownGoal ? 'var(--own-goal-fill)' : 'var(--football-fill)'}
        stroke={seam}
        strokeWidth={small ? 1.5 : 1}
      />
      <path
        d="M12 7 16.8 10.5 15 16H9l-1.8-5.5Z M8.5 2.1l1.2 3h4.6l1.2-3 M21.4 7.3l-3.2.5-1.4 4.4 2.5 2.2 3.1-1 M18.8 20.1l-.6-3.2-3.7 2.7-.4 2.7 M5.2 20.1l.6-3.2 3.7 2.7.4 2.7 M2.6 7.3l3.2.5 1.4 4.4-2.5 2.2-3.1-1"
        fill={ownGoal ? 'var(--own-goal-seam)' : 'var(--football-mark)'}
      />
      <path
        d="m12 7 0-2 M16.8 10.5l1.4-2.7 M15 16l-.5 3.6 M9 16l.5 3.6 M7.2 10.5 5.8 7.8"
        fill="none"
        stroke={seam}
        strokeWidth={small ? 1.2 : 0.8}
      />
    </svg>
  );
}

const ICONS: Record<Exclude<EventIconKey, 'goal' | 'card-yellow' | 'card-red' | 'card-second-yellow'>, LucideIcon> = {
  'penalty-miss': OctagonX,
  substitution: ArrowLeftRight,
  var: MonitorPlay,
  kickoff: Play,
  'half-time': Pause,
  'full-time': Whistle,
  delay: CirclePause,
  'play-resumed': CirclePlay,
  'added-time': ClockPlus,
  injury: Bandage,
  corner: CornerUpRight,
  offside: FlagTriangleRight,
  foul: OctagonAlert,
  'free-kick': Footprints,
  save: Hand,
  'shot-blocked': Shield,
  'shot-off': Crosshair,
  'shot-on': Target,
  woodwork: Target,
  'pre-match': ClipboardList,
  commentary: MessageSquare,
};

function EventIcon({ kind, handball = false }: { kind: string; handball?: boolean }) {
  const key = eventIconKey(kind);
  const props = { size: 14, 'aria-hidden': true } as const;
  if (key === 'goal') return <FootballIcon ownGoal={kind === 'own-goal'} />;
  if (key === 'card-yellow') return <i className="match-card-icon card-yellow" aria-hidden="true" />;
  if (key === 'card-red') return <i className="match-card-icon card-red" aria-hidden="true" />;
  if (key === 'card-second-yellow')
    return (
      <span className="card-second-yellow" aria-hidden="true">
        <i className="match-card-icon card-yellow is-pair" />
        <i className="match-card-icon card-red is-pair" />
      </span>
    );
  if (handball) return <Hand {...props} />;
  const Icon = ICONS[key];
  return <Icon {...props} />;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sanitizeCommentaryText = (value: string) =>
  value
    .replace(/\.([A-Z])/g, '. $1')
    .replace(/\b1 minutes\b/g, '1 minute')
    .replace(
      /\bbecause of an injury\s+(?!to\b|in\b|for\b|at\b|on\b)([\p{Lu}][\p{L}'’.-]+)/gu,
      'because of an injury to $1',
    );

const delayDetail = (event: Event, team: Match['home'] | null) => {
  const text = sanitizeCommentaryText(event.text.trim());
  if (/^delay over\.\s*/i.test(text)) {
    const rest = text.replace(/^delay over\.\s*/i, '').trim();
    return rest || null;
  }
  if (/^delay in match\b/i.test(text)) {
    let rest = text.replace(/^delay in match[\s,.]*/i, '');
    if (team) {
      for (const label of [team.name, team.short].filter(Boolean)) {
        rest = rest.replace(new RegExp(`\\s*\\(${escapeRegExp(label)}\\)`, 'gi'), '');
      }
    }
    rest = rest.replace(/^\s*because of\s+/i, '');
    rest = rest.replace(/^\s*an injury to\s+/i, 'Injury to ');
    rest = rest.replace(/[.\s]+$/, '').trim();
    if (!rest) return null;
    return `${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`;
  }
  return text;
};
const withRosterSpelling = (event: Event): Event => {
  let text = event.text.normalize('NFC');
  let participantsChanged = false;
  const participants = event.participants?.map((raw) => {
    const name = raw.trim().normalize('NFC');
    const at = name ? foldName(text).indexOf(foldName(name)) : -1;
    if (at < 0) return raw;
    const found = text.slice(at, at + name.length);
    if (nameRichness(name) > nameRichness(found)) {
      text = text.slice(0, at) + name + text.slice(at + name.length);
      return raw;
    }
    if (nameRichness(found) > nameRichness(name)) {
      participantsChanged = true;
      return found;
    }
    return raw;
  });
  if (text === event.text && !participantsChanged) return event;
  return { ...event, text, ...(participantsChanged ? { participants } : {}) };
};
const isFeedPlaceholder = (text: string) => /^[^.]+\([^)]+\)\s+[a-z -]+\s+at\s+\d+['+\d]*\.?$/i.test(text.trim());
const fouledPlayer = (event: Event) => {
  const listed = event.participants?.[1]?.trim();
  const described = /^(.+?)\s+\([^)]*\)\s+wins a free kick\b/i.exec(event.text.trim())?.[1];
  if (!listed || !described) return listed;
  const surname = (name: string) => foldName(name).split(/\s+/).at(-1);
  return surname(listed) === surname(described) ? listed : undefined;
};
const substitutionFact = (event: Event) => {
  const parsed = /^Substitution,\s*[^.]+\.\s*(.+?)\s+replaces\s+(.+?)(?:\s+because of\s+([^.]+?))?\.\s*$/i.exec(
    event.text.trim(),
  );
  if (!parsed) return null;
  const participants = event.participants ?? [];
  const playerIn = participants[0]?.trim() || parsed[1].trim();
  const playerOut = participants[1]?.trim() || parsed[2].trim();
  return { playerIn, playerOut, reason: parsed[3]?.trim() || event.reason || null };
};
const offsidePlayer = (event: Event) => {
  const matched = /^Offside,\s*[^.]+\.\s*(?:.+?,\s*but\s+)?(.+?)\s+is caught offside\b/i.exec(event.text.trim());
  return matched?.[1]?.trim() || null;
};
const periodBoundaryDetail = (event: Event) => {
  const text = event.text.trim();
  const timedEnd =
    /^(first half ends|second half ends|match ends)(?:,\s*[^,]+?\s+\d+(?:\s*\(\d+\))?,\s*[^,]+?\s+\d+(?:\s*\(\d+\))?)?\.\s*$/i.exec(
      text,
    );
  if (!timedEnd) return /^half-?time$|^halftime$/i.test(event.kind) && /^half-time\.\s*$/i.test(text) ? null : text;
  if (/^half-?time$|^halftime$/i.test(event.kind) || isFullTimeBoundary(event.kind)) return null;
  const boundary = timedEnd[1].toLocaleLowerCase();
  return `${boundary.charAt(0).toLocaleUpperCase()}${boundary.slice(1)}.`;
};
const cornerDetail = (event: Event) => {
  const text = event.text.trim();
  const detail = text.replace(/^Corner,\s*[^.]+\.\s*/i, '');
  return detail === text ? text : detail || null;
};
const cardDetail = (event: Event, player?: string) => {
  const text = event.text.trim();
  if (!player) return text;
  const templates = [
    /^.+?(?:\s*\([^)]*\))?\s+is shown\s+(?:the\s+|an?\s+)?(?:second\s+)?(?:yellow|red)\s+card(?:\s+for\s+(.+?))?\.?\s*$/i,
    /^second\s+yellow\s+card\s+to\s+.+?(?:\s*\([^)]*\))?(?:\s+for\s+(.+?))?\.?\s*$/i,
  ];
  const matched = templates.map((template) => template.exec(text)).find(Boolean);
  if (!matched) return text;
  const reason = (matched[1] ?? event.reason ?? '').trim().replace(/[.\s]+$/, '');
  return reason ? `For ${reason}.` : null;
};
const canonicalFoulDetail = (event: Event, player: string | undefined, fouled?: string) => {
  const text = event.text.trim();
  if (!player) return text;
  const location = /\bwins a free kick\b\s*([^.]*)\.?$/i.exec(text)?.[1].trim();
  if (location !== undefined && fouled) return location ? `Free kick ${location}.` : null;
  const bareActor = /^(?:Foul|Handball) by ([^()]+?) \([^)]+\)\.?$/i.exec(text)?.[1];
  if (
    bareActor &&
    foldName(bareActor)[0] === foldName(player)[0] &&
    nameTokens(player).length > 1 &&
    nameTokens(bareActor).at(-1) === nameTokens(player).at(-1)
  )
    return null;
  const fouledPart = fouled ? `(?:\\s+on\\s+${escapeRegExp(fouled)}(?:\\s*\\([^)]*\\))?)?` : '';
  const template = new RegExp(
    `^(?:Foul|Handball)\\s+by\\s+${escapeRegExp(player)}(?:\\s*\\([^)]*\\))?${fouledPart}\\.?\\s*$`,
    'i',
  );
  return template.test(text) ? null : text;
};
const kickoffDetail = (event: Event) => {
  const text = event.text.trim();
  return /^(?:First|Second)\s+Half\s+begins\.?\s*$/i.test(text) ? null : text;
};
const offsideDetail = (event: Event, player: string | undefined) => {
  const text = event.text.trim();
  if (!player) return text;
  const bare = new RegExp(
    `^Offside,\\s*[^.]+\\.\\s*${escapeRegExp(player)}(?:\\s*\\([^)]*\\))?\\s+is caught offside\\.?\\s*$`,
    'i',
  );
  return bare.test(text) ? null : text;
};
const attemptLike = (event: Event) =>
  isGoal(event.kind) ||
  ['penalty-miss', 'save', 'shot-blocked', 'shot-off', 'shot-on', 'woodwork'].includes(eventIconKey(event.kind));
const restatesGoalType = (text: string) => /^a goal (?:is|was) scored\.?$/i.test(text.trim());
const nameTokens = (value: string) =>
  foldName(value)
    .split(/[\s'’.-]+/)
    .filter((token) => token.length >= 3);
const sameActorPrefix = (prefix: string, player: string) => {
  const foldedPrefix = foldName(prefix).trim();
  const foldedPlayer = foldName(player).trim();
  if (!foldedPrefix || !foldedPlayer) return false;
  if (foldedPrefix === foldedPlayer) return true;
  const playerTokens = new Set(nameTokens(player));
  return nameTokens(prefix).some((token) => playerTokens.has(token));
};
const normalizeAssistAlias = (text: string, assist: string | undefined) => {
  if (!assist || foldName(text).includes(foldName(assist))) return text;
  const assistTokens = nameTokens(assist);
  const assistSurname = assistTokens.at(-1);
  if (!assistSurname) return text;
  return text.replace(
    /\b(Assisted by\s+)([\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,2})/u,
    (full, prefix: string, candidate: string) =>
      nameTokens(candidate).at(-1) === assistSurname ? `${prefix}${assist}` : full,
  );
};
const attemptDetail = (event: Event, player: string | undefined, scoreIsShown: boolean) => {
  const original = event.text.trim();
  let detail = original;
  let recognised = false;
  if (/^goal!\s+/i.test(detail)) {
    recognised = true;
    detail = scoreIsShown ? detail.replace(/^Goal!\s+[^.]+?\.\s*/i, '') : detail.replace(/^Goal!\s+/i, '');
  } else {
    const withoutOutcome = detail.replace(
      /^(?:Attempt\s+(?:missed|saved|blocked)|Penalty\s+(?:missed|saved))(?:\.\s*|\s+(?=by\s))/i,
      '',
    );
    recognised = withoutOutcome !== detail;
    detail = withoutOutcome;
  }
  if (!recognised) return original;
  if (player) {
    const bareByActor = new RegExp(`^by\\s+${escapeRegExp(player)}(?:\\s*\\([^)]*\\))?\\.?\\s*$`, 'i');
    if (bareByActor.test(detail)) return null;
    const actor = new RegExp(`^${escapeRegExp(player)}\\s*\\([^)]*\\)\\s+`, 'i');
    const withoutActor = detail.replace(actor, '');
    if (withoutActor !== detail) {
      detail = withoutActor.replace(/^(?:scores|scored)\.\s*/i, '');
      detail = detail.replace(/^./, (letter) => letter.toUpperCase());
    } else {
      const aliasLead = /^([^(.!,]{2,60}?)\s*\([^)]+\)\s+/.exec(detail);
      if (aliasLead && sameActorPrefix(aliasLead[1], player)) {
        detail = detail.slice(aliasLead[0].length).replace(/^(?:scores|scored)\.\s*/i, '');
        detail = detail.replace(/^./, (letter) => letter.toUpperCase());
      }
    }
  }
  return detail.trim() || null;
};

function CommentaryBody({
  children,
  detail,
  expandable,
}: {
  children: ReactNode;
  detail: string | null;
  expandable: boolean;
}) {
  if (expandable && detail) {
    return (
      <details className="event-body event-row__body">
        <summary className="event-meta">
          {children}
          <ChevronDown className="event-expand" size={14} aria-hidden="true" />
        </summary>
        <p>{detail}</p>
      </details>
    );
  }
  return (
    <div className="event-body event-row__body">
      <div className="event-meta">{children}</div>
      {detail && <p>{detail}</p>}
    </div>
  );
}

export function MatchEvents({
  match,
  events,
  commentary = false,
  groupByPeriod = true,
  newestFirst = true,
  lastPeriod,
  recentEventIds,
}: {
  match: Match;
  events: Event[];
  commentary?: boolean;
  groupByPeriod?: boolean;
  newestFirst?: boolean;
  lastPeriod?: number;
  recentEventIds?: ReadonlySet<string>;
}) {
  const ordered = chronological(events).map(withRosterSpelling);
  const maxPeriod = lastPeriod ?? ordered.reduce((max, event) => Math.max(max, event.period), 0);
  const isAddedTimeNote = (event: Event) =>
    (!event.kind || /^commentary$/i.test(event.kind)) && /\b(?:added|stoppage|injury)\s+time\b/i.test(event.text);
  const displayEventLabel = (event: Event) => {
    if (event.kind === 'end-regular-time' && (maxPeriod > 2 || match.status !== 'fulltime'))
      return 'End of regular time';
    if (event.kind === 'end-extra-time' && (maxPeriod > 4 || match.status !== 'fulltime')) return 'End of extra time';
    if (isSecondYellowEvent(event)) return 'Second yellow card';
    if (isVarReview(event.kind)) return varLabel(event.kind, event.text);
    if (event.kind === 'shot-on-target' && /^attempt saved\b/i.test(event.text)) return 'Shot saved';
    if (event.kind === 'kickoff' && /^second half begins\b/i.test(event.text)) return 'Second-half kick-off';
    if (isAddedTimeNote(event)) return 'Added time';
    return eventLabel(event.kind);
  };
  const goals = ordered.filter(isMatchGoal);
  const complete =
    !match.scoreStale &&
    match.homeScore != null &&
    match.awayScore != null &&
    goals.filter((event) => event.teamId === match.home.id).length === match.homeScore &&
    goals.filter((event) => event.teamId === match.away.id).length === match.awayScore;
  const scores = new Map<string, string>();
  let home = 0,
    away = 0;
  if (complete)
    for (const goal of goals) {
      if (goal.teamId === match.home.id) home++;
      else if (goal.teamId === match.away.id) away++;
      scores.set(goal.id, `${home}–${away}`);
    }
  if (commentary && newestFirst) ordered.reverse();
  const periods = groupByPeriod ? [...new Set(ordered.map((event) => event.period))] : [0];
  const cumulativeScore = (throughPeriod: number) => {
    const scored = goals.filter((event) => event.period <= throughPeriod);
    return `${scored.filter((event) => event.teamId === match.home.id).length}–${scored.filter((event) => event.teamId === match.away.id).length}`;
  };
  const periodScoreLabel = (period: number) => {
    if (period === 1) return 'HT';
    if (period === 2) return match.status === 'fulltime' && maxPeriod <= 2 ? 'FT' : 'Score';
    if (period === 3) return 'After ET1';
    if (period === 4) return match.status === 'fulltime' && maxPeriod <= 4 ? 'FT' : 'After ET2';
    return 'Score';
  };
  return (
    <div className={commentary ? 'commentary' : 'match-events'}>
      {periods.map((period) => (
        <section key={period}>
          {groupByPeriod && (
            <h3 className="timeline-period">
              <span>{periodLabel(period)}</span>
              {!commentary && complete && period > 0 && period < 5 && (
                <small>
                  {periodScoreLabel(period)} · {cumulativeScore(period)}
                </small>
              )}
            </h3>
          )}
          <ol className="event-list">
            {ordered
              .filter((event) => !groupByPeriod || event.period === period)
              .map((event) => {
                const teamId = eventTeamId(event, match.home, match.away);
                const side = teamId === match.home.id ? 'home' : teamId === match.away.id ? 'away' : 'neutral';
                const team = side === 'home' ? match.home : side === 'away' ? match.away : null;
                const iconKey = eventIconKey(event.kind);
                const routineClass =
                  commentary &&
                  [
                    'foul',
                    'corner',
                    'shot-blocked',
                    'shot-off',
                    'offside',
                    'free-kick',
                    'card-yellow',
                    'delay',
                    'play-resumed',
                    'added-time',
                    'injury',
                    'pre-match',
                    'commentary',
                  ].includes(iconKey)
                    ? ' is-routine'
                    : '';
                const boundaryClass = commentary && isPeriodEndBoundary(event.kind) ? ' is-boundary' : '';
                const markerClass =
                  commentary && (isPeriodEndBoundary(event.kind) || iconKey === 'kickoff') ? ' is-marker' : '';
                const secondYellow = isSecondYellowEvent(event);
                const effectiveKind = secondYellow ? 'second-yellow-card' : event.kind;
                const kindClass =
                  (/red|second-yellow/i.test(effectiveKind) && isCard(effectiveKind)
                    ? 'red'
                    : isCard(effectiveKind)
                      ? 'yellow'
                      : event.kind === 'own-goal'
                        ? 'own-goal'
                        : isGoal(event.kind)
                          ? 'goal'
                          : isVarReview(event.kind) || iconKey === 'penalty-miss'
                            ? 'major'
                            : isSubstitution(event.kind)
                              ? 'substitution'
                              : '') +
                  routineClass +
                  boundaryClass +
                  markerClass +
                  (secondYellow ? ' is-second-yellow' : '');
                const names = event.participants ?? [];
                const assist = goalAssist(event);
                const minute =
                  event.period === 0 ? '—' : formatMinute(event.minute) || (event.kind === 'kickoff' ? "0'" : '—');
                const varRow = isVarReview(event.kind);
                const label = varRow
                  ? varLabel(event.kind, event.text)
                  : names[0] ||
                    event.shortText ||
                    (event.kind === 'kickoff'
                      ? 'Kick-off'
                      : event.text.length <= 65
                        ? event.text
                        : eventLabel(event.kind));
                const actionLabel = varRow
                  ? varLabel(event.kind, event.text)
                  : team && event.kind === 'own-goal'
                    ? `Own goal for ${team.name}`
                    : displayEventLabel(event);
                const substitution = isSubstitution(event.kind) ? substitutionFact(event) : null;
                const foul = eventIconKey(event.kind) === 'foul';
                const fouled = foul ? fouledPlayer(event) : undefined;
                const handball = foul && (/^handball\b/i.test(event.text.trim()) || /\bhandball\b/i.test(event.kind));
                const offside = eventIconKey(event.kind) === 'offside';
                const headlinePlayer = (offside ? offsidePlayer(event) : null) ?? names[0];
                const corner = eventIconKey(event.kind) === 'corner';
                const commentaryLabel = substitution
                  ? `Substitution — ${substitution.playerIn} replaces ${substitution.playerOut}`
                  : handball && names[0]
                    ? `Handball — ${names[0]}`
                    : foul && names[0]
                      ? `Foul by ${names[0]}${fouled ? ` on ${fouled}` : ''}`
                      : headlinePlayer && !corner && !isFullTimeBoundary(event.kind)
                        ? `${actionLabel} — ${headlinePlayer}`
                        : actionLabel;
                const headlineDash = commentaryLabel.indexOf(' — ');
                const headlineKind =
                  headlineDash >= 0
                    ? commentaryLabel.slice(0, headlineDash)
                    : commentaryLabel.startsWith('Foul by ')
                      ? 'Foul by'
                      : null;
                const headlineName =
                  headlineDash >= 0
                    ? commentaryLabel.slice(headlineDash + 3)
                    : commentaryLabel.startsWith('Foul by ')
                      ? commentaryLabel.slice('Foul by '.length)
                      : null;
                let detailText: string | null = event.text.trim();
                if (commentary) {
                  if (isFullTimeBoundary(event.kind) || /^half-?time$|^halftime$/i.test(event.kind)) {
                    detailText = periodBoundaryDetail(event);
                  } else if (iconKey === 'kickoff') {
                    detailText = kickoffDetail(event);
                  } else if (substitution) {
                    detailText = substitution.reason
                      ? `Because of ${substitution.reason.replace(/[.\s]+$/, '')}.`
                      : null;
                  } else if (isSubstitution(event.kind)) {
                    detailText = event.text.trim();
                  } else if (corner) {
                    detailText = cornerDetail(event);
                  } else if (offside) {
                    detailText = offsideDetail(event, headlinePlayer);
                  } else if (isCard(event.kind)) {
                    detailText = cardDetail(event, headlinePlayer);
                  } else if (foul) {
                    detailText = canonicalFoulDetail(event, names[0], fouled);
                  } else if (varRow) {
                    detailText = formatVarDetail(event.text);
                  } else if (iconKey === 'delay' || iconKey === 'play-resumed') {
                    detailText = delayDetail(event, team);
                  } else if (attemptLike(event)) {
                    detailText = attemptDetail(event, names[0], scores.has(event.id));
                  }
                  if (isGoal(event.kind) && !names.length && detailText && restatesGoalType(detailText))
                    detailText = null;
                  if (detailText && names[0] && isFeedPlaceholder(detailText)) detailText = null;
                  if (detailText) detailText = normalizeAssistAlias(sanitizeCommentaryText(detailText), assist);
                }
                const normalizedDetail = (detailText ?? '').replace(/[.!]+$/, '').toLowerCase();
                const normalizedAction = actionLabel.replace(/[.!]+$/, '').toLowerCase();
                const normalizedHeadline = commentaryLabel.replace(/[.!]+$/, '').toLowerCase();
                const detailIsRedundant =
                  !detailText ||
                  normalizedDetail === normalizedAction ||
                  normalizedDetail === normalizedHeadline ||
                  (normalizedDetail.length > 3 && normalizedAction.startsWith(normalizedDetail));
                return (
                  <EventRow
                    key={event.id}
                    density={commentary ? 'commentary' : 'summary'}
                    side={side}
                    className={side + ' ' + kindClass + (recentEventIds?.has(event.id) ? ' is-new-event' : '')}
                    title={commentary ? undefined : event.text}
                    aria-label={
                      commentary
                        ? undefined
                        : `${minute} ${team?.name ?? 'Match'}: ${eventLabel(event.kind)}, ${label}${/sub/i.test(event.kind) && names[1] ? `, for ${names[1]}` : ''}${scores.has(event.id) ? `, score now ${scores.get(event.id)}` : ''}${assist ? `, assisted by ${assist}` : ''}${event.benchDismissal ? ', sent off after substitution' : ''}`
                    }
                  >
                    <time className="event-row__minute" data-added-time={minute.includes('+') || undefined}>
                      {minute}
                    </time>
                    {commentary ? (
                      <>
                        {!substitution && (
                          <span className="event-icon event-row__icon" aria-hidden="true">
                            <EventIcon
                              kind={isAddedTimeNote(event) ? 'added-time' : effectiveKind}
                              handball={handball}
                            />
                          </span>
                        )}
                        <CommentaryBody
                          detail={detailIsRedundant ? null : detailText}
                          expandable={Boolean(headlineName && (attemptLike(event) || isMatchGoal(event)))}
                        >
                          <span className="event-kind">
                            {substitution ? (
                              <>
                                <span className="sr-only">Substitution </span>
                                <span className="incident-player">
                                  <span className="player-on">
                                    <ArrowUp aria-hidden="true" size={14} />
                                    {substitution.playerIn}
                                  </span>
                                  <span className="sr-only"> replaces </span>
                                  <span className="player-off">
                                    <ArrowDown aria-hidden="true" size={14} />
                                    {substitution.playerOut}
                                  </span>
                                </span>
                              </>
                            ) : headlineKind && headlineName ? (
                              <>
                                <span className="event-kind-label">
                                  {headlineKind === 'Foul by' ? (
                                    <>
                                      Foul<span className="sr-only"> by</span>
                                    </>
                                  ) : (
                                    headlineKind
                                  )}
                                </span>{' '}
                                <span className="incident-player">{headlineName}</span>
                              </>
                            ) : (
                              commentaryLabel
                            )}
                          </span>
                          {scores.has(event.id) && <strong className="score-chip">{scores.get(event.id)}</strong>}
                          {team && (
                            <span className="event-team" role="img" aria-label={team.name} title={team.name}>
                              <span>{teamCode(team) || team.name}</span>
                            </span>
                          )}
                          {event.benchDismissal && <span className="event-tag bench-tag">After substitution</span>}
                        </CommentaryBody>
                      </>
                    ) : (
                      <>
                        <span className="summary-icon event-row__icon" role="img" aria-label={eventLabel(event.kind)}>
                          <EventIcon kind={effectiveKind} />
                        </span>
                        <div className="summary-names event-row__body">
                          <span className="summary-primary">
                            {isSubstitution(event.kind) && <small className="incident-tag sub-on">On</small>}
                            <span className="incident-player">{label}</span>
                            {event.benchDismissal && (
                              <small className="incident-tag bench-tag">After substitution</small>
                            )}
                            {/penalty.*scored/i.test(event.kind) && <small className="incident-tag">(pen)</small>}
                            {scores.has(event.id) && <b className="score-chip">{scores.get(event.id)}</b>}
                          </span>
                          {event.kind === 'own-goal' && (
                            <small>{team ? `Own goal for ${team.name}` : 'Own goal'}</small>
                          )}
                          {isSubstitution(event.kind) && (
                            <small>
                              <span className="sub-off">Off </span>
                              {names[1] || 'Player not provided'}
                              {event.reason ? ` (${event.reason})` : ''}
                            </small>
                          )}
                          {isCard(event.kind) && (
                            <small>
                              {eventLabel(event.kind)}
                              {event.reason ? ` \u00b7 ${event.reason}` : ''}
                            </small>
                          )}
                          {assist && <small>Assist: {assist}</small>}
                          {varRow && (names.length > 0 || event.text.length <= 90) && (
                            <small>{names.length > 0 ? names.join(', ') : event.text}</small>
                          )}
                        </div>
                      </>
                    )}
                  </EventRow>
                );
              })}
          </ol>
        </section>
      ))}
    </div>
  );
}
