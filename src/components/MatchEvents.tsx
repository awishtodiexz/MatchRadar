import ArrowLeftRight from 'lucide-react/icons/arrow-left-right';
import Bandage from 'lucide-react/icons/bandage';
import ClipboardList from 'lucide-react/icons/clipboard-list';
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
import RectangleVertical from 'lucide-react/icons/rectangle-vertical';
import Shield from 'lucide-react/icons/shield';
import Target from 'lucide-react/icons/target';
import Timer from 'lucide-react/icons/timer';
import Whistle from 'lucide-react/icons/whistle';
import type { LucideIcon } from 'lucide-react';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';

type Event = MatchSummary['events'][number];
import {
  eventLabel,
  eventIconKey,
  eventTeamId,
  isGoal,
  isMatchGoal,
  goalAssist,
  isCard,
  isSubstitution,
  isVarReview,
  varLabel,
  type EventIconKey,
} from './matchEventKinds';
import { formatMinute } from '../presentation';
import { Badge } from './WidgetUi';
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
  return match ? { minute: Number(match[1]), added: Number(match[2] ?? 0) } : null;
};
export const minuteSeconds = (minute: string) => {
  const clock = parseClock(minute);
  if (clock === 'full-time') return Number.POSITIVE_INFINITY;
  if (clock === 'before') return -1;
  return clock ? (clock.minute + clock.added) * 60 : null;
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
  const { minute, added } = clock ?? {
    minute: Math.floor(event.seconds / 60),
    added: (event.seconds % 60) / 60,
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

/** Merge a bare foul into a card when both describe the exact same player's incident at the same minute. */
export const groupSameIncidentEvents = (events: Event[]): Event[] => {
  const cardIncidents = new Set<string>();
  for (const event of events) {
    if (!isCard(event.kind)) continue;
    const player = incidentPlayerKey(event);
    if (!player) continue;
    cardIncidents.add(`${event.period}|${formatMinute(event.minute)}|${event.teamId ?? ''}|${player}`);
  }
  if (!cardIncidents.size) return events;
  return events.filter((event) => {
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
      a.seconds - b.seconds,
  );

export function FootballIcon({ size = 14, ownGoal = false }: { size?: number; ownGoal?: boolean }) {
  const seam = ownGoal ? 'var(--own-goal-seam)' : 'var(--football-seam)';
  return (
    <svg className="football-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle
        cx="12"
        cy="12"
        r="10.5"
        fill={ownGoal ? 'var(--own-goal-fill)' : 'var(--football-fill)'}
        stroke={seam}
        strokeWidth="1"
      />
      <path
        d="M12 7 16.8 10.5 15 16H9l-1.8-5.5Z M8.5 2.1l1.2 3h4.6l1.2-3 M21.4 7.3l-3.2.5-1.4 4.4 2.5 2.2 3.1-1 M18.8 20.1l-.6-3.2-3.7 2.7-.4 2.7 M5.2 20.1l.6-3.2 3.7 2.7.4 2.7 M2.6 7.3l3.2.5 1.4 4.4-2.5 2.2-3.1-1"
        fill={ownGoal ? 'var(--own-goal-seam)' : 'var(--football-mark)'}
      />
      <path
        d="m12 7 0-2 M16.8 10.5l1.4-2.7 M15 16l-.5 3.6 M9 16l.5 3.6 M7.2 10.5 5.8 7.8"
        fill="none"
        stroke={seam}
        strokeWidth=".8"
      />
    </svg>
  );
}

const ICONS: Record<Exclude<EventIconKey, 'goal' | 'card-yellow' | 'card-red'>, LucideIcon> = {
  'penalty-miss': OctagonX,
  substitution: ArrowLeftRight,
  var: MonitorPlay,
  kickoff: Play,
  'half-time': Pause,
  'full-time': Whistle,
  delay: Timer,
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

function EventIcon({ kind }: { kind: string }) {
  const key = eventIconKey(kind);
  const props = { size: 13, 'aria-hidden': true } as const;
  if (key === 'goal') return <FootballIcon ownGoal={kind === 'own-goal'} />;
  if (key === 'card-yellow') return <i className="match-card-icon card-yellow" aria-hidden="true" />;
  if (key === 'card-red') return <RectangleVertical {...props} fill="currentColor" />;
  const Icon = ICONS[key];
  return <Icon {...props} />;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sanitizeCommentaryText = (value: string) => value.replace(/\.([A-Z])/g, '. $1');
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
const cardDetail = (event: Event, player: string | undefined) => {
  const text = event.text.trim();
  if (!player) return text;
  const template = new RegExp(
    `^${escapeRegExp(player)}\\s*\\([^)]*\\)\\s+is shown the\\s+(?:(?:second)\\s+)?(?:yellow|red)\\s+card(?:\\s+for\\s+([^.]+?))?\\.\\s*$`,
    'i',
  );
  const matched = template.exec(text);
  if (!matched) return text;
  return matched[1] ? `For ${matched[1].trim().replace(/[.\s]+$/, '')}.` : null;
};
const canonicalFoulDetail = (event: Event, player: string | undefined) => {
  const text = event.text.trim();
  if (!player) return text;
  const template = new RegExp(`^(?:Foul|Handball) by\\s+${escapeRegExp(player)}\\s*\\([^)]*\\)\\.\\s*$`, 'i');
  return template.test(text) ? null : text;
};
const attemptLike = (event: Event) =>
  isGoal(event.kind) ||
  ['penalty-miss', 'save', 'shot-blocked', 'shot-off', 'shot-on', 'woodwork'].includes(eventIconKey(event.kind));
const restatesGoalType = (text: string) => /^a goal (?:is|was) scored\.?$/i.test(text.trim());
const attemptDetail = (event: Event, player: string | undefined, scoreIsShown: boolean) => {
  const original = event.text.trim();
  let detail = original;
  let recognised = false;
  if (/^goal!\s+/i.test(detail)) {
    recognised = true;
    detail = scoreIsShown ? detail.replace(/^Goal!\s+[^.]+?\.\s*/i, '') : detail.replace(/^Goal!\s+/i, '');
  } else {
    const withoutOutcome = detail.replace(
      /^(?:Attempt\s+(?:missed|saved|blocked)|Penalty\s+(?:missed|saved))\.\s*/i,
      '',
    );
    recognised = withoutOutcome !== detail;
    detail = withoutOutcome;
  }
  if (!recognised) return original;
  if (player) {
    const actor = new RegExp(`^${escapeRegExp(player)}\\s*\\([^)]*\\)\\s+`, 'i');
    const withoutActor = detail.replace(actor, '');
    if (withoutActor !== detail) {
      detail = withoutActor.replace(/^(?:scores|scored)\.\s*/i, '');
      detail = detail.replace(/^./, (letter) => letter.toUpperCase());
    }
  }
  return detail.trim() || null;
};

export function MatchEvents({
  match,
  events,
  commentary = false,
  groupByPeriod = true,
  newestFirst = true,
  lastPeriod,
}: {
  match: Match;
  events: Event[];
  commentary?: boolean;
  groupByPeriod?: boolean;
  newestFirst?: boolean;
  lastPeriod?: number;
}) {
  const ordered = chronological(events);
  const maxPeriod = lastPeriod ?? ordered.reduce((max, event) => Math.max(max, event.period), 0);
  const isAddedTimeNote = (event: Event) =>
    (!event.kind || /^commentary$/i.test(event.kind)) && /\b(?:added|stoppage|injury)\s+time\b/i.test(event.text);
  const displayEventLabel = (event: Event) => {
    if (event.kind === 'end-regular-time' && (maxPeriod > 2 || match.status !== 'fulltime'))
      return 'End of regular time';
    if (event.kind === 'end-extra-time' && (maxPeriod > 4 || match.status !== 'fulltime')) return 'End of extra time';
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
                  ['foul', 'corner', 'shot-blocked', 'shot-off', 'offside', 'free-kick', 'card-yellow'].includes(
                    iconKey,
                  )
                    ? ' is-routine'
                    : '';
                const kindClass =
                  (/red|second-yellow/i.test(event.kind) && isCard(event.kind)
                    ? 'red'
                    : isCard(event.kind)
                      ? 'yellow'
                      : event.kind === 'own-goal'
                        ? 'own-goal'
                        : isGoal(event.kind)
                          ? 'goal'
                          : isVarReview(event.kind) || iconKey === 'penalty-miss'
                            ? 'major'
                            : isSubstitution(event.kind)
                              ? 'substitution'
                              : '') + routineClass;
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
                const handball = foul && (/^handball\b/i.test(event.text.trim()) || /\bhandball\b/i.test(event.kind));
                const offside = eventIconKey(event.kind) === 'offside';
                const headlinePlayer = (offside ? offsidePlayer(event) : null) ?? names[0];
                const corner = eventIconKey(event.kind) === 'corner';
                const commentaryLabel = substitution
                  ? `Substitution — ${substitution.playerIn} replaces ${substitution.playerOut}`
                  : handball && names[0]
                    ? `Handball — ${names[0]}`
                    : foul && names[0]
                      ? `Foul by ${names[0]}${names[1] ? ` on ${names[1]}` : ''}`
                      : headlinePlayer && !corner && !isFullTimeBoundary(event.kind)
                        ? `${actionLabel} — ${headlinePlayer}`
                        : actionLabel;
                let detailText: string | null = event.text.trim();
                if (commentary) {
                  if (isFullTimeBoundary(event.kind) || /^half-?time$|^halftime$/i.test(event.kind)) {
                    detailText = periodBoundaryDetail(event);
                  } else if (substitution) {
                    detailText = substitution.reason
                      ? `Because of ${substitution.reason.replace(/[.\s]+$/, '')}.`
                      : null;
                  } else if (isSubstitution(event.kind)) {
                    detailText = event.text.trim();
                  } else if (corner) {
                    detailText = cornerDetail(event);
                  } else if (isCard(event.kind)) {
                    detailText = cardDetail(event, names[0]);
                  } else if (foul) {
                    detailText = canonicalFoulDetail(event, names[0]);
                  } else if (attemptLike(event)) {
                    detailText = attemptDetail(event, names[0], scores.has(event.id));
                  }
                  if (isGoal(event.kind) && !names.length && detailText && restatesGoalType(detailText))
                    detailText = null;
                  if (detailText) detailText = sanitizeCommentaryText(detailText);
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
                  <li
                    key={event.id}
                    className={'event ' + (commentary ? side : 'unified ' + side) + ' ' + kindClass}
                    title={commentary ? undefined : event.text}
                    aria-label={
                      commentary
                        ? undefined
                        : `${minute} ${team?.name ?? 'Match'}: ${eventLabel(event.kind)}, ${label}${/sub/i.test(event.kind) && names[1] ? `, for ${names[1]}` : ''}${scores.has(event.id) ? `, score now ${scores.get(event.id)}` : ''}${assist ? `, assisted by ${assist}` : ''}`
                    }
                  >
                    <time>{minute}</time>
                    {commentary ? (
                      <>
                        <span className="event-icon" aria-hidden="true">
                          <EventIcon kind={isAddedTimeNote(event) ? 'delay' : event.kind} />
                        </span>
                        <div className="event-body">
                          <div className="event-meta">
                            <span className="event-kind">{commentaryLabel}</span>
                          </div>
                          {!detailIsRedundant && <p>{detailText}</p>}
                        </div>
                        {scores.has(event.id) && <strong className="incident-score">{scores.get(event.id)}</strong>}
                        {team && (
                          <span className="event-team" role="img" aria-label={team.name} title={team.name}>
                            {teamCode(team) || team.name}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="summary-icon" role="img" aria-label={eventLabel(event.kind)}>
                          <EventIcon kind={event.kind} />
                        </span>
                        <div className="summary-names">
                          <span className="summary-primary">
                            {isSubstitution(event.kind) && <small className="incident-tag sub-on">On</small>}
                            <span className="incident-player">{label}</span>
                            {/penalty.*scored/i.test(event.kind) && <small className="incident-tag">(pen)</small>}
                            {scores.has(event.id) && <b className="incident-score">{scores.get(event.id)}</b>}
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
                        {team && (
                          <span className="summary-team" title={team.name}>
                            <Badge team={team} fallback={false} />
                            <span>{teamCode(team)}</span>
                          </span>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
          </ol>
        </section>
      ))}
    </div>
  );
}
