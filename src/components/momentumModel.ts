import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { decidedOnPenalties, formatMinute, isAfterExtraTime } from '../presentation';
import { eventIconKey, isMatchGoal, type EventIconKey } from './matchEventKinds';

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

export interface MomentumTerritory {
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
export type MomentumPressureKind = keyof typeof PRESSURE;

const FINAL_THIRD_WEIGHT = 0.15;
const BOX_BONUS = 0.2;
const REGULATION = [45, 45, 15, 15];
const FADE_MINUTES = 3;
const CLOCK_TEXT = /^\s*(\d{1,3})\s*([′'’]?)\s*(?:\+\s*(\d{1,2})\s*[′'’]?)?\s*$/;

const isPressureKind = (kind: EventIconKey): kind is MomentumPressureKind => Object.hasOwn(PRESSURE, kind);

function clockReading(text: string) {
  const found = CLOCK_TEXT.exec(text);
  if (!found || (!found[2] && !found[3])) return null;
  const base = Number(found[1]);
  const minute = base + Number(found[3] ?? 0);
  return { minute, period: base <= 45 ? 1 : base <= 90 ? 2 : base <= 105 ? 3 : 4 };
}

function eventElapsed(event: MatchSummary['events'][number]) {
  const elapsed = event.seconds / 60;
  const displayed = clockReading(event.minute)?.minute;
  if (displayed && (elapsed <= displayed - 1 || elapsed > displayed)) return displayed - 0.5;
  return elapsed;
}

function currentPeriod(match: Match, clock: { period: number } | null, inferred: number) {
  if (match.status === 'halftime') return 1;
  if (match.status !== 'fulltime') return clock?.period ?? inferred;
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
  const territoryRows = rows.filter((row) => row.period >= 1 && row.period <= REGULATION.length);
  const finished = match.status === 'fulltime';
  const clock = finished || match.status === 'halftime' ? null : clockReading(match.detail ?? '');
  const inferred = Math.max(1, ...timed.map((event) => event.period), ...territoryRows.map((row) => row.period));
  const current = currentPeriod(match, clock, inferred);
  let start = 0;
  const periods = REGULATION.slice(0, current > 2 ? REGULATION.length : 2).map((regulation, index) => {
    const period = index + 1;
    const own = timed.filter((event) => event.period === period);
    const ownRows = territoryRows.filter((row) => row.period === period);
    const latestEvent = Math.max(0, ...own.map((event) => eventElapsed(event) - start));
    const latestTerritory = Math.max(0, ...ownRows.map((row) => row.minute + 1 - start));
    const latest = Math.max(latestEvent, latestTerritory);
    const now = clock?.period === period ? Math.max(latest, clock.minute - start) : latest;
    const span = Math.max(regulation, Math.ceil(now));
    const complete = finished || period < current || (match.status === 'halftime' && period === 1);
    const played = complete ? span : period === current ? Math.ceil(now) : 0;
    const actions = own.flatMap((event): MomentumAction[] => {
      const side = sideOf(event.teamId);
      const goal = isMatchGoal(event);
      const icon = eventIconKey(event.kind);
      const kind = icon === 'goal' && !goal ? 'shot-on' : icon;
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
    const territory = ownRows.flatMap((row) => {
      const side = sideOf(row.teamId);
      if (!side) return [];
      const weight = row.finalThird * FINAL_THIRD_WEIGHT + row.inBox * BOX_BONUS;
      return [{ side, at: row.minute + 0.5 - start, weight, finalThird: row.finalThird, inBox: row.inBox }];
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
  if (!periods.some((period) => period.actions.length || period.territory.length)) return null;
  const measuredPeak = Math.max(...periods.flatMap((period) => period.values.map(Math.abs)));
  const peak = measuredPeak > 0 ? measuredPeak : 1;
  return periods.map((period) => ({ ...period, values: period.values.map((value) => value / peak) }));
}

export function momentumClock({ start, regulation }: MomentumPeriod, minute: number) {
  return minute > regulation ? `${start + regulation}+${minute - regulation}'` : `${start + minute}'`;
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

export function momentumArea(values: number[], side: MomentumSide) {
  if (!values.length) return '';
  const sign = side === 'home' ? 1 : -1;
  const points = values.map((value, i) => [i + 0.5, 1 - sign * Math.max(0, sign * value)]);
  const curve = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i];
    return `Q${px} ${py} ${(px + x) / 2} ${(py + y) / 2}`;
  });
  const [lastX, lastY] = points[points.length - 1];
  return `M0 1L0.5 ${points[0][1]}${curve.join('')}L${lastX} ${lastY}L${values.length} 1Z`;
}
