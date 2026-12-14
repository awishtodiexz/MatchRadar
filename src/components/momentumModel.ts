import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { parseMatchClock, resolveMatchClock, type MatchPhase } from '../matchClock';
import { decidedOnPenalties, formatMinute, isAfterExtraTime } from '../presentation';
import { eventIconKey, isMatchGoal, isSecondYellowEvent, type EventIconKey } from './matchEventKinds';

export type MomentumSide = 'home' | 'away';

export type TerritoryRow = NonNullable<MatchSummary['territory']>['minutes'][number];

export interface MomentumAction {
  id: string;
  side: MomentumSide;
  kind: MomentumPressureKind;
  at: number;
  minute: string;
  goal: boolean;
  ownGoal: boolean;
  scorer: string;
}

interface MomentumTerritory {
  side: MomentumSide;
  at: number;
  weight: number;
  finalThird: number;
  inBox: number;
}
type Push = Pick<MomentumTerritory, 'side' | 'at' | 'weight'>;

export interface MomentumPeriod {
  period: number;
  start: number;
  regulation: number;
  span: number;
  played: number;
  actions: MomentumAction[];
  territory: MomentumTerritory[];
  values: number[];
}

const PRESSURE = {
  goal: { weight: 5, one: 'goal', many: 'goals' },
  'penalty-miss': { weight: 4, one: 'missed penalty', many: 'missed penalties' },
  'shot-on': { weight: 3, one: 'shot on target', many: 'shots on target' },
  woodwork: { weight: 3, one: 'off the woodwork', many: 'off the woodwork' },
  'shot-blocked': { weight: 2, one: 'blocked shot', many: 'blocked shots' },
  'shot-off': { weight: 1.5, one: 'shot off target', many: 'shots off target' },
  corner: { weight: 1, one: 'corner', many: 'corners' },
} as const satisfies Partial<Record<EventIconKey, { weight: number; one: string; many: string }>>;
type MomentumPressureKind = keyof typeof PRESSURE;

const FINAL_THIRD_WEIGHT = 0.15;
const BOX_BONUS = 0.2;
const REGULATION = [45, 45, 15, 15];
const FADE_MINUTES = 3;
const PERIOD_BY_PHASE: Partial<Record<MatchPhase, number>> = {
  'first-half': 1,
  halftime: 1,
  'second-half': 2,
  'extra-time-1': 3,
  'extra-time-ht': 3,
  'extra-time-2': 4,
};

const isPressureKind = (kind: EventIconKey): kind is MomentumPressureKind => Object.hasOwn(PRESSURE, kind);

const MAX_ELAPSED_MINUTE = 240;

function eventElapsed(event: MatchSummary['events'][number]) {
  const parsed = parseMatchClock(event.minute.replaceAll('’', "'"));
  const displayed = parsed && Math.min(MAX_ELAPSED_MINUTE, parsed.minute + (parsed.addedMinutes ?? 0));
  const elapsed = event.seconds / 60;
  if (!Number.isFinite(elapsed)) return displayed != null ? displayed - 0.5 : 0;
  if (displayed != null && (elapsed <= displayed - 1 || elapsed > displayed)) return displayed - 0.5;
  return Math.min(Math.max(elapsed, 0), MAX_ELAPSED_MINUTE);
}

/** Absolute match minute of a timed event (periods run 0-45, 45-90, 90-105, 105-120 in elapsed terms). */
export function eventAbsoluteMinute(event: MatchSummary['events'][number]) {
  return eventElapsed(event);
}

/** True for an on-field dismissal: a straight red or a second yellow, never a bench dismissal. */
export function isOnFieldDismissal(event: MatchSummary['events'][number]) {
  if (event.benchDismissal === true) return false;
  const icon = eventIconKey(event.kind);
  return icon === 'card-red' || icon === 'card-second-yellow' || isSecondYellowEvent(event);
}

function currentPeriod(match: Match, phase: MatchPhase, inferred: number) {
  if (match.status !== 'fulltime') return PERIOD_BY_PHASE[phase] ?? inferred;
  const penaltiesAfterExtraTime = match.league === 'championsLeague' && decidedOnPenalties(match);
  return isAfterExtraTime(match) || penaltiesAfterExtraTime ? REGULATION.length : inferred;
}

const nearMinute = (at: number, minute: number) => Math.abs(at - minute - 0.5) <= FADE_MINUTES - 0.5;

function pressureAt(pushes: Push[], minute: number) {
  return pushes.reduce((sum, push) => {
    const closeness = Math.max(0, 1 - Math.abs(minute + 0.5 - push.at) / FADE_MINUTES);
    return sum + (push.side === 'home' ? 1 : -1) * push.weight * closeness;
  }, 0);
}

export function buildMomentum(
  match: Match,
  events: MatchSummary['events'],
  rows: TerritoryRow[] = [],
): MomentumPeriod[] | null {
  const sideOf = (teamId: string | null): MomentumSide | null =>
    teamId === match.home.id ? 'home' : teamId === match.away.id ? 'away' : null;
  const timed = events.filter((event) => event.period >= 1 && event.period <= REGULATION.length);
  const territoryRows = rows.filter(
    (row) =>
      row.period >= 1 &&
      row.period <= REGULATION.length &&
      Number.isFinite(row.minute) &&
      row.minute >= 0 &&
      row.minute <= 240 &&
      Number.isFinite(row.finalThird) &&
      Number.isFinite(row.inBox),
  );
  const finished = match.status === 'fulltime';
  const clock = resolveMatchClock(match);
  const atBreak = clock.phase === 'halftime' || clock.phase === 'extra-time-ht';
  const confirmed = Math.min(MAX_ELAPSED_MINUTE, (clock.confirmedMinute ?? 0) + (clock.addedMinutes ?? 0));
  const inferred = Math.max(1, ...timed.map((event) => event.period), ...territoryRows.map((row) => row.period));
  const current = currentPeriod(match, clock.phase, inferred);
  let start = 0;
  const periods = REGULATION.slice(0, current > 2 ? REGULATION.length : 2).map((regulation, index) => {
    const period = index + 1;
    const own = timed.filter((event) => event.period === period);
    const ownRows = territoryRows.filter((row) => row.period === period);
    const latestEvent = Math.max(0, ...own.map((event) => eventElapsed(event) - start));
    const latestTerritory = Math.max(0, ...ownRows.map((row) => row.minute + 1 - start));
    const latest = Math.max(latestEvent, latestTerritory);
    const now = !finished && period === current ? Math.max(latest, confirmed - start) : latest;
    const span = Math.max(regulation, Math.ceil(now));
    const complete = finished || period < current || (atBreak && period === current);
    const played = complete ? span : period === current ? Math.ceil(now) : 0;
    const actions = (played ? own : []).flatMap((event): MomentumAction[] => {
      const side = sideOf(event.teamId);
      const goal = isMatchGoal(event);
      const kind = eventIconKey(event.kind);
      if (kind === 'goal' && !goal) return [];
      if (!side || !isPressureKind(kind)) return [];
      return [
        {
          id: event.id,
          side,
          kind,
          at: Math.max(0, eventElapsed(event) - start),
          minute: formatMinute(event.minute),
          goal,
          ownGoal: event.kind === 'own-goal',
          scorer: event.participants?.[0] ?? '',
        },
      ];
    });
    const territory = (played ? ownRows : []).flatMap((row) => {
      const side = sideOf(row.teamId);
      if (!side) return [];
      const finalThird = Math.max(0, row.finalThird);
      const inBox = Math.max(0, row.inBox);
      const weight = finalThird * FINAL_THIRD_WEIGHT + inBox * BOX_BONUS;
      return [{ side, at: row.minute + 0.5 - start, weight, finalThird, inBox }];
    });
    const pushes = [
      ...actions.map(({ side, at, kind }) => ({ side, at, weight: PRESSURE[kind].weight })),
      ...territory,
    ];
    const values = Array.from({ length: played }, (_, minute) => pressureAt(pushes, minute));
    const built = { period, start, regulation, span, played, actions, territory, values };
    start += regulation;
    return built;
  });
  if (!periods.some((period) => period.played && (period.actions.length || period.territory.length))) return null;
  const measuredPeak = periods.reduce(
    (peak, period) => period.values.reduce((largest, value) => Math.max(largest, Math.abs(value)), peak),
    0,
  );
  const peak = measuredPeak > 0 ? measuredPeak : 1;
  return periods.map((period) => ({ ...period, values: period.values.map((value) => value / peak) }));
}

export function momentumClock({ start, regulation }: MomentumPeriod, minute: number) {
  return minute > regulation ? `${start + regulation}+${minute - regulation}'` : `${start + minute}'`;
}

export interface MomentumTick {
  at: number;
  label: string;
  align: 'start' | 'center' | 'end' | 'break';
}

export function momentumTicks(period: MomentumPeriod): MomentumTick[] {
  const endLabel = momentumClock(period, period.span);
  const end: MomentumTick = { at: period.span, label: endLabel, align: 'end' };
  if (period.period === 1) {
    return [
      { at: 0, label: "0'", align: 'start' },
      { at: 15, label: momentumClock(period, 15), align: 'center' },
      { at: 30, label: momentumClock(period, 30), align: 'center' },
      end,
    ];
  }
  if (period.period === 2) {
    return [
      { at: 0, label: 'HT', align: 'break' },
      { at: 15, label: momentumClock(period, 15), align: 'center' },
      { at: 30, label: momentumClock(period, 30), align: 'center' },
      end,
    ];
  }
  return [end];
}

/** Interior 15-minute guide positions, aligned to the absolute match clock. */
export function momentumGuides(period: MomentumPeriod): number[] {
  const guides: number[] = [];
  for (let absolute = Math.ceil((period.start + 1) / 15) * 15; absolute < period.start + period.span; absolute += 15) {
    guides.push(absolute - period.start);
  }
  return guides;
}

type MomentumIntensity = 'none' | 'slight' | 'moderate' | 'strong';

/** Dominant side at one played minute, from the real modelled value (peak-normalised to the match). */
export function momentumDominance(period: MomentumPeriod, minute: number) {
  const value = period.values[minute] ?? 0;
  const magnitude = Math.abs(value);
  const intensity: MomentumIntensity =
    magnitude >= 0.66 ? 'strong' : magnitude >= 1 / 3 ? 'moderate' : magnitude > 0 ? 'slight' : 'none';
  const side: MomentumSide | null = magnitude === 0 ? null : value > 0 ? 'home' : 'away';
  return { side, intensity, value };
}

export function momentumMoment(period: MomentumPeriod, minute: number) {
  const from = Math.max(1, minute - 1);
  const to = Math.min(period.played, minute + 3);
  const near = period.actions.filter((action) => nearMinute(action.at, minute));
  const ground = period.territory.filter((row) => nearMinute(row.at, minute));
  const sides = (['home', 'away'] as const).flatMap((side) => {
    const own = near.filter((action) => action.side === side);
    const held = ground.filter((row) => row.side === side);
    if (!own.length && !held.length) return [];
    const goals = own
      .filter((action) => action.goal)
      .map(({ id, scorer, ownGoal, minute }) => ({
        id,
        ownGoal,
        text: `${scorer || 'Goal'}${ownGoal ? ' (OG)' : ''} ${minute}`,
      }));
    const others = Object.entries(PRESSURE).flatMap(([kind, label]) => {
      const count = own.filter((action) => !action.goal && action.kind === kind).length;
      return count ? [`${count} ${count === 1 ? label.one : label.many}`] : [];
    });
    const touches = held.reduce((sum, row) => sum + row.finalThird, 0);
    const inBox = held.reduce((sum, row) => sum + row.inBox, 0);
    if (touches) {
      others.push(
        `${touches} final-third ${touches === 1 ? 'touch' : 'touches'}${inBox ? ` (${inBox} in the box)` : ''}`,
      );
    }
    return [{ side, goals, others: others.join(', ') }];
  });
  return { window: `${momentumClock(period, from)}–${momentumClock(period, to)}`, sides };
}

export interface MomentumWindowBreakdown {
  /** Played minutes included in this slice. */
  minutes: number;
  /** Mean modelled value (home positive, away negative), peak-normalised to the match. */
  average: number;
  dominantSide: MomentumSide | null;
  /** Share of minutes favouring the dominant side, 0 when level. */
  positiveShare: number;
  homePositiveShare: number;
  awayPositiveShare: number;
  actionCounts: Record<
    MomentumSide,
    { total: number; shots: number; corners: number; goals: number; onTarget: number }
  >;
  territoryTouches: Record<MomentumSide, number>;
  territoryInBox: Record<MomentumSide, number>;
  territory: Record<MomentumSide, { finalThird: number; inBox: number }>;
  /** Absolute played-minute labels spanning the slice, e.g. "71'" to "80'". */
  startLabel: string | null;
  endLabel: string | null;
}

export interface RecentMomentumWindow {
  windowMinutes: number;
  playedMinutes: number;
  /** Breakdown of the latest window (mirrored at top level for convenience). */
  recent: MomentumWindowBreakdown;
  prior: MomentumWindowBreakdown | null;
  minutes: number;
  average: number;
  dominantSide: MomentumSide | null;
  positiveShare: number;
  homePositiveShare: number;
  awayPositiveShare: number;
  actionCounts: MomentumWindowBreakdown['actionCounts'];
  territoryTouches: MomentumWindowBreakdown['territoryTouches'];
  territoryInBox: MomentumWindowBreakdown['territoryInBox'];
  territory: MomentumWindowBreakdown['territory'];
  priorAverage: number | null;
  /** Recent average minus prior-window average; positive means the swing favours the home side. */
  shift: number;
  shiftSide: MomentumSide | null;
  hasTerritory: boolean;
}

interface PlayedMinuteEntry {
  period: MomentumPeriod;
  minute: number;
}

function playedEntries(periods: MomentumPeriod[]): PlayedMinuteEntry[] {
  return periods.flatMap((period) =>
    Array.from({ length: Math.max(0, period.played) }, (_, minute) => ({ period, minute })),
  );
}

const SHOT_KINDS: ReadonlySet<EventIconKey> = new Set([
  'goal',
  'penalty-miss',
  'shot-on',
  'woodwork',
  'shot-blocked',
  'shot-off',
]);

export const isShot = (kind: EventIconKey, ownGoal: boolean) => !ownGoal && SHOT_KINDS.has(kind);

function breakdownOf(entries: PlayedMinuteEntry[]): MomentumWindowBreakdown {
  const average = entries.length
    ? entries.reduce((sum, { period, minute }) => sum + (period.values[minute] ?? 0), 0) / entries.length
    : 0;
  const dominantSide: MomentumSide | null = average > 0 ? 'home' : average < 0 ? 'away' : null;
  const homePositive = entries.filter(({ period, minute }) => (period.values[minute] ?? 0) > 0).length;
  const awayPositive = entries.filter(({ period, minute }) => (period.values[minute] ?? 0) < 0).length;
  const actionCounts: MomentumWindowBreakdown['actionCounts'] = {
    home: { total: 0, shots: 0, corners: 0, goals: 0, onTarget: 0 },
    away: { total: 0, shots: 0, corners: 0, goals: 0, onTarget: 0 },
  };
  const territory: MomentumWindowBreakdown['territory'] = {
    home: { finalThird: 0, inBox: 0 },
    away: { finalThird: 0, inBox: 0 },
  };
  for (const { period, minute } of entries) {
    for (const action of period.actions) {
      if (Math.max(0, Math.ceil(action.at) - 1) !== minute) continue;
      const count = actionCounts[action.side];
      count.total += 1;
      if (action.kind === 'corner') count.corners += 1;
      else if (isShot(action.kind, action.ownGoal)) count.shots += 1;
      if (action.goal) count.goals += 1;
      if (action.kind === 'shot-on' || (action.goal && !action.ownGoal)) count.onTarget += 1;
    }
    for (const row of period.territory) {
      if (Math.floor(row.at) !== minute) continue;
      territory[row.side].finalThird += row.finalThird;
      territory[row.side].inBox += row.inBox;
    }
  }
  const label = (entry: PlayedMinuteEntry | undefined) =>
    entry ? momentumClock(entry.period, entry.minute + 1) : null;
  return {
    minutes: entries.length,
    average,
    dominantSide,
    positiveShare:
      entries.length && dominantSide ? (dominantSide === 'home' ? homePositive : awayPositive) / entries.length : 0,
    homePositiveShare: entries.length ? homePositive / entries.length : 0,
    awayPositiveShare: entries.length ? awayPositive / entries.length : 0,
    actionCounts,
    territoryTouches: { home: territory.home.finalThird, away: territory.away.finalThird },
    territoryInBox: { home: territory.home.inBox, away: territory.away.inBox },
    territory,
    startLabel: label(entries[0]),
    endLabel: label(entries[entries.length - 1]),
  };
}

/** Breakdown of `count` played minutes ending `offsetFromEnd` minutes before the latest played minute. */
export function momentumSegment(
  periods: MomentumPeriod[],
  offsetFromEnd: number,
  count: number,
): MomentumWindowBreakdown {
  const entries = playedEntries(periods);
  const size = Math.max(0, Math.floor(count));
  const offset = Math.max(0, Math.floor(offsetFromEnd));
  const end = Math.max(0, entries.length - offset);
  return breakdownOf(entries.slice(Math.max(0, end - size), end));
}

/**
 * Latest `windowMinutes` played minutes plus the immediately preceding window
 * of the same size, so callers can judge a recent spell and its shift without
 * re-deriving period boundaries. Empty input yields a zeroed, level window.
 */
export function recentMomentumWindow(periods: MomentumPeriod[], windowMinutes = 10): RecentMomentumWindow {
  const size = Number.isFinite(windowMinutes) && windowMinutes >= 1 ? Math.floor(windowMinutes) : 10;
  const recent = momentumSegment(periods, 0, size);
  const priorEntries = momentumSegment(periods, size, size);
  const prior = priorEntries.minutes > 0 ? priorEntries : null;
  const shift = prior ? recent.average - prior.average : 0;
  return {
    windowMinutes: size,
    playedMinutes: periods.reduce((sum, period) => sum + Math.max(0, period.played), 0),
    recent,
    prior,
    minutes: recent.minutes,
    average: recent.average,
    dominantSide: recent.dominantSide,
    positiveShare: recent.positiveShare,
    homePositiveShare: recent.homePositiveShare,
    awayPositiveShare: recent.awayPositiveShare,
    actionCounts: recent.actionCounts,
    territoryTouches: recent.territoryTouches,
    territoryInBox: recent.territoryInBox,
    territory: recent.territory,
    priorAverage: prior?.average ?? null,
    shift,
    shiftSide: prior ? (shift > 0 ? 'home' : shift < 0 ? 'away' : null) : null,
    hasTerritory:
      recent.territoryTouches.home + recent.territoryTouches.away > 0 ||
      (prior?.territoryTouches.home ?? 0) + (prior?.territoryTouches.away ?? 0) > 0,
  };
}

export interface MomentumRedCardMarker {
  id: string;
  eventId: string;
  side: MomentumSide;
  kind: string;
  /** Period-relative minute along the axis, matching `MomentumAction.at`. */
  at: number;
  pct: number;
  minute: string;
  player: string;
  label: string;
}

/** On-field dismissals in one period, positioned along that period's axis. Bench dismissals never appear. */
export function positionedRedCardMarkers(
  events: MatchSummary['events'],
  match: Match,
  period: MomentumPeriod,
): MomentumRedCardMarker[] {
  if (period.span <= 0) return [];
  const sideOf = (teamId: string | null): MomentumSide | null =>
    teamId === match.home.id ? 'home' : teamId === match.away.id ? 'away' : null;
  return events
    .filter((event) => event.period === period.period && isOnFieldDismissal(event))
    .flatMap((event): MomentumRedCardMarker[] => {
      const side = sideOf(event.teamId);
      if (!side) return [];
      const at = Math.min(period.span, Math.max(0, eventAbsoluteMinute(event) - period.start));
      const player = event.participants?.[0] ?? '';
      const minute = formatMinute(event.minute);
      const teamName = side === 'home' ? match.home.name : match.away.name;
      return [
        {
          id: event.id,
          eventId: event.id,
          side,
          kind: event.kind,
          at,
          pct: (at / period.span) * 100,
          minute,
          player,
          label: `${player ? `${player} (${teamName})` : teamName} sent off ${minute}`,
        },
      ];
    })
    .sort((a, b) => a.at - b.at);
}

export function momentumArea(values: number[], side: MomentumSide) {
  const sign = side === 'home' ? 1 : -1;
  let path = '';
  for (let i = 0; i < values.length; i++) {
    if (sign * values[i] <= 0) continue;
    const y = 1 - values[i];
    const next = values[i + 1] ?? 0;
    // Open subpaths fill back to the axis without stroking the quiet minutes.
    if (i === 0 || sign * values[i - 1] <= 0) path += `M${i} 1`;
    if (sign * next > 0) path += `Q${i + 0.5} ${y} ${i + 1} ${1 - (values[i] + next) / 2}`;
    else path += `L${i + 0.5} ${y}L${i + 1} 1`;
  }
  return path;
}
