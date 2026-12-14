import Info from 'lucide-react/icons/info';
import {
  memo,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent,
} from 'react';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { teamCode } from '../teams';
import { FootballIcon } from './MatchEvents';
import { isSecondYellowCard } from './matchEventKinds';
import { Badge } from './WidgetUi';
import { OverviewCard } from './OverviewCard';
import {
  momentumArea,
  momentumClock,
  momentumDominance,
  momentumGuides,
  momentumMoment,
  momentumTicks,
  positionedRedCardMarkers,
  type MomentumAction,
  type MomentumPeriod,
  type MomentumRedCardMarker,
} from './momentumModel';
import './MatchMomentum.css';

const explanation = (withTouches: boolean) =>
  `Attacking pressure minute by minute, from goals, penalties, shots, woodwork and corners${
    withTouches ? ', plus passes and touches in the final third' : '. Pass positions are not available for this match'
  }. Each action fades over three minutes, the team on top rises into its half, and heights are relative to this match’s strongest spell.`;

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

type MomentumGoalStyle = CSSProperties & { '--at': string; '--stack-offset': string };
type MomentumStackVars = CSSProperties & { '--home-stack': string; '--away-stack': string };

const goalStyle = (pct: number, level: number, maxLevel: number): MomentumGoalStyle => ({
  '--at': `${pct}%`,
  '--stack-offset': `${(maxLevel - level) * 12}px`,
});

const GOAL_BALL_PX = 10;
const FALLBACK_PLOT_WIDTH_PX = 120;

interface PlacedGoal {
  goal: MomentumAction;
  pct: number;
  level: number;
}

function placedGoals(period: MomentumPeriod, plotWidth: number): PlacedGoal[] {
  const placed: PlacedGoal[] = [];
  for (const side of ['home', 'away'] as const) {
    const goals = period.actions.filter((action) => action.goal && action.side === side).sort((a, b) => a.at - b.at);
    const lastByLevel: number[] = [];
    for (const goal of goals) {
      const pct = Math.max(0, Math.min(100, (goal.at / period.span) * 100));
      const xPx = (pct / 100) * plotWidth;
      let level = lastByLevel.findIndex((lastX) => xPx - lastX >= GOAL_BALL_PX + 1);
      if (level < 0) level = lastByLevel.length;
      lastByLevel[level] = xPx;
      placed.push({ goal, pct, level });
    }
  }
  return placed;
}

function redCardLabel(marker: MomentumRedCardMarker, match: Match) {
  const teamName = marker.side === 'home' ? match.home.name : match.away.name;
  const who = marker.player ? `${marker.player} (${teamName})` : teamName;
  return `${who} sent off ${isSecondYellowCard(marker.kind) ? 'with second yellow ' : ''}${marker.minute}`;
}

function redCardOffsets(markers: MomentumRedCardMarker[], span: number, plotWidth: number): Map<string, number> {
  const offsets = new Map<string, number>();
  for (const side of ['home', 'away'] as const) {
    const own = markers.filter((marker) => marker.side === side).sort((a, b) => a.at - b.at);
    const xs = own.map((marker) => (marker.at / span) * plotWidth);
    for (let iteration = 0; iteration < 20; iteration++) {
      let changed = false;
      for (let i = 1; i < xs.length; i++) {
        const gap = xs[i] - xs[i - 1];
        if (gap < 5) {
          const push = (5 - gap) / 2;
          xs[i - 1] -= push;
          xs[i] += push;
          changed = true;
        }
      }
      for (let i = 0; i < xs.length; i++) xs[i] = Math.max(1.5, Math.min(plotWidth - 1.5, xs[i]));
      if (!changed) break;
    }
    own.forEach((marker, i) => offsets.set(marker.id, xs[i] - (marker.at / span) * plotWidth));
  }
  return offsets;
}

function chartFacts(periods: MomentumPeriod[]) {
  const minutes = periods.flatMap((period) =>
    Array.from({ length: period.played }, (_, minute) => ({ period, minute })),
  );
  const goals = periods.flatMap((period) => period.actions).filter((action) => action.goal);
  return {
    minutes,
    totalSpan: periods.reduce((sum, period) => sum + period.span, 0),
    latest: periods.reduce((found, period) => (period.played ? period : found), periods[0]),
    unfinished: periods.some((period) => period.played < period.span),
    hasHomeGoals: goals.some((action) => action.side === 'home'),
    hasAwayGoals: goals.some((action) => action.side === 'away'),
  };
}

export const MatchMomentum = memo(function MatchMomentum({
  match,
  events,
  periods,
  children,
}: {
  match: Match;
  events: MatchSummary['events'];
  periods: MomentumPeriod[] | null;
  children?: ReactNode;
}) {
  const infoId = useId();
  const chartRef = useRef<HTMLDivElement>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [plotWidths, setPlotWidths] = useState<Record<number, number>>({});
  const facts = useMemo(() => (periods ? chartFacts(periods) : null), [periods]);
  const periodViews = useMemo(
    () =>
      periods?.map((period) => ({
        period,
        guides: momentumGuides(period),
        ticks: momentumTicks(period),
        redCards: period.played ? positionedRedCardMarkers(events, match, period) : [],
        homeArea: momentumArea(period.values, 'home'),
        awayArea: momentumArea(period.values, 'away'),
      })),
    [periods, events, match],
  );
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const measure = () => {
      const next: Record<number, number> = {};
      chart.querySelectorAll<HTMLElement>('.momentum-plot').forEach((plot) => {
        const periodNumber = Number(plot.dataset.momentumPeriod);
        const width = plot.getBoundingClientRect().width;
        if (periodNumber > 0 && width > 0) next[periodNumber] = width;
      });
      setPlotWidths((current) => {
        const keys = Object.keys(next);
        const unchanged =
          keys.length === Object.keys(current).length &&
          keys.every((key) => Math.abs((current[Number(key)] ?? 0) - next[Number(key)]) < 0.5);
        return unchanged ? current : next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    chart.querySelectorAll('.momentum-plot').forEach((plot) => observer.observe(plot));
    return () => observer.disconnect();
  }, [periodViews]);
  if (!periods || !facts || !periodViews) return children ?? null;

  const { minutes, totalSpan, latest, unfinished, hasHomeGoals, hasAwayGoals } = facts;
  const position = Math.min(cursor ?? minutes.length - 1, minutes.length - 1);
  const selected = cursor === null ? undefined : minutes[position];
  const moment = selected && momentumMoment(selected.period, selected.minute);
  const dominance = selected && momentumDominance(selected.period, selected.minute);
  const exactMinute = selected && momentumClock(selected.period, selected.minute + 1);
  const dominantTeam =
    dominance?.side === 'home' ? match.home.name : dominance?.side === 'away' ? match.away.name : null;
  const anchor =
    selected &&
    percent(
      periods.slice(0, selected.period.period - 1).reduce((sum, period) => sum + period.span, 0) +
        selected.minute +
        0.5,
      totalSpan,
    );
  const code = { home: teamCode(match.home), away: teamCode(match.away) };
  const dismissals = selected
    ? (periodViews
        .find((view) => view.period === selected.period)
        ?.redCards.filter((marker) => Math.abs(marker.at - selected.minute - 0.5) <= 2.5) ?? [])
    : [];
  const spoken =
    moment &&
    [
      moment.window,
      ...moment.sides.map(({ side, goals, others }) =>
        [code[side], ...goals.map((goal) => `goal ${goal.text}`), others].filter(Boolean).join(', '),
      ),
      ...dismissals.map((marker) => `${code[marker.side]}, ${redCardLabel(marker, match)}`),
      ...(moment.sides.length || dismissals.length ? [] : ['no attacking actions']),
    ].join('; ');

  const goalsByPeriod = new Map<number, PlacedGoal[]>();
  const stackMax = { home: 0, away: 0 };
  for (const view of periodViews) {
    const placed = placedGoals(view.period, plotWidths[view.period.period] ?? FALLBACK_PLOT_WIDTH_PX);
    goalsByPeriod.set(view.period.period, placed);
    for (const { goal, level } of placed) {
      if (level > stackMax[goal.side]) stackMax[goal.side] = level;
    }
  }
  const stackVars: MomentumStackVars = {
    '--home-stack': String(stackMax.home),
    '--away-stack': String(stackMax.away),
  };
  const redOffsetsByPeriod = new Map<number, Map<string, number>>();
  for (const view of periodViews) {
    redOffsetsByPeriod.set(
      view.period.period,
      redCardOffsets(view.redCards, view.period.span, plotWidths[view.period.period] ?? FALLBACK_PLOT_WIDTH_PX),
    );
  }

  const eventIndex = (period: MomentumPeriod, at: number) => {
    const minute = Math.max(0, Math.min(period.played - 1, Math.ceil(at) - 1));
    return minutes.findIndex((entry) => entry.period === period && entry.minute === minute);
  };

  const selectMinute = (period: MomentumPeriod, at: number) => {
    const index = eventIndex(period, at);
    if (index >= 0) setCursor(index);
  };

  const point = (event: PointerEvent<HTMLElement>, period: MomentumPeriod) => {
    const box = event.currentTarget.getBoundingClientRect();
    const minute = Math.floor(((event.clientX - box.left) / box.width) * period.span);
    if (minute >= period.played || minute < 0) {
      setCursor(null);
      return;
    }
    const index = minutes.findIndex((entry) => entry.period === period && entry.minute === minute);
    setCursor(index < 0 ? null : index);
  };
  const press = (event: PointerEvent<HTMLElement>, period: MomentumPeriod) => {
    chartRef.current?.focus({ preventScroll: true });
    point(event, period);
  };

  const step = (event: KeyboardEvent) => {
    const last = minutes.length - 1;
    if (event.key === 'Escape' && cursor !== null) {
      event.preventDefault();
      event.stopPropagation();
      setCursor(null);
      return;
    }
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      const eventIndices = new Set<number>();
      for (const view of periodViews) {
        const ats = [
          ...view.period.actions.filter((action) => action.goal).map((action) => action.at),
          ...view.redCards.map((marker) => marker.at),
        ];
        for (const at of ats) {
          const index = eventIndex(view.period, at);
          if (index >= 0) eventIndices.add(index);
        }
      }
      const sorted = [...eventIndices].sort((a, b) => a - b);
      const target =
        event.key === 'PageDown'
          ? (sorted.find((index) => index > position) ?? position)
          : ([...sorted].reverse().find((index) => index < position) ?? position);
      setCursor(target);
      return;
    }
    const next = {
      ArrowLeft: Math.max(0, position - 1),
      ArrowRight: Math.min(last, position + 1),
      ArrowDown: Math.max(0, position - 1),
      ArrowUp: Math.min(last, position + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setCursor(next);
  };

  const stoppedWord =
    match.status === 'suspended'
      ? 'Suspended'
      : match.status === 'cancelled' && /abandon/i.test(match.detail ?? '')
        ? 'Abandoned'
        : null;
  const homeGradId = `${infoId}-home`;
  const awayGradId = `${infoId}-away`;

  return (
    <OverviewCard
      title="Match momentum"
      label="Match momentum"
      className="momentum-card"

      info={
        <button
          type="button"
          className="stat-info"
          aria-label="Explain Match momentum"
          aria-expanded={infoOpen}
          aria-controls={infoId}
          title="How Match momentum is calculated"
          onClick={() => setInfoOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && infoOpen) {
              event.preventDefault();
              event.stopPropagation();
              setInfoOpen(false);
              event.currentTarget.focus();
            }
          }}
        >
          <Info size={12} aria-hidden="true" />
        </button>
      }
      note={
        stoppedWord ? (
          <span title={`Play stopped; data runs to ${momentumClock(latest, latest.played)}`}>{stoppedWord}</span>
        ) : undefined
      }
    >
      {infoOpen && (
        <p className="momentum-explanation" role="note" id={infoId}>
          {explanation(periods.some((period) => period.territory.length > 0))}
        </p>
      )}

      <div
        className={'momentum-body' + (hasHomeGoals ? ' has-home-goals' : '') + (hasAwayGoals ? ' has-away-goals' : '')}
        style={stackVars}
      >
        <div className="momentum-teams">
          {[match.home, match.away].map((team) => (
            <span key={team.id} role="img" aria-label={team.name}>
              <Badge team={team} />
              <span className="momentum-team-code" aria-hidden="true">
                {teamCode(team)}
              </span>
            </span>
          ))}
        </div>
        <div
          className="momentum-chart"
          ref={chartRef}
          role="slider"
          tabIndex={0}
          aria-label={`Match momentum: ${match.home.name} above, ${match.away.name} below, pressure heights relative to the strongest spell in this match${
            unfinished ? `, up to ${momentumClock(latest, latest.played)}` : ''
          }`}
          aria-valuemin={1}
          aria-valuemax={minutes.length}
          aria-valuenow={position + 1}
          aria-valuetext={spoken ?? 'Use the arrow keys to step through the match'}
          onKeyDown={step}
          onBlur={() => setCursor(null)}
        >
          {periodViews.map(({ period, guides, ticks, redCards, homeArea, awayArea }) => (
            <div className="momentum-period" key={period.period} style={{ flexGrow: period.span }}>
              <div
                className="momentum-plot"
                data-momentum-period={period.period}
                onPointerMove={(event) => point(event, period)}
                onPointerLeave={() => setCursor(null)}
                onPointerDown={(event) => press(event, period)}
              >
                <span className="momentum-track" style={{ width: percent(period.played, period.span) }} />
                {guides.map((at) => (
                  <span key={at} className="momentum-guide" style={{ left: percent(at, period.span) }} />
                ))}
                {period.played < period.span && (
                  <span className="momentum-unplayed" style={{ left: percent(period.played, period.span) }} />
                )}
                {redCards.map((marker) => {
                  const secondYellow = isSecondYellowCard(marker.kind);
                  const offset = redOffsetsByPeriod.get(period.period)?.get(marker.id) ?? 0;
                  return (
                    <span
                      key={marker.id}
                      className={`momentum-red-card is-${marker.side}` + (secondYellow ? ' is-second-yellow' : '')}
                      style={{ left: `calc(${percent(marker.at, period.span)} + ${offset}px)` }}
                      role="img"
                      aria-label={redCardLabel(marker, match)}
                      onPointerMove={(event) => {
                        event.stopPropagation();
                        selectMinute(period, marker.at);
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        selectMinute(period, marker.at);
                      }}
                      onFocus={() => selectMinute(period, marker.at)}
                    />
                  );
                })}
                {(goalsByPeriod.get(period.period) ?? []).map(({ goal, pct, level }) => {
                  const teamName = goal.side === 'home' ? match.home.name : match.away.name;
                  const scorer = goal.scorer?.trim();
                  return (
                    <span
                      key={goal.id}
                      className={`momentum-goal is-${goal.side}`}
                      style={goalStyle(pct, level, stackMax[goal.side])}
                      role="img"
                      tabIndex={0}
                      aria-label={
                        scorer
                          ? `Goal, ${scorer}, ${teamName}, ${goal.minute}${goal.ownGoal ? ' (own goal)' : ''}`
                          : `Goal, ${teamName}, ${goal.minute}${goal.ownGoal ? ' (own goal)' : ''}`
                      }
                      onPointerMove={(event) => {
                        event.stopPropagation();
                        selectMinute(period, goal.at);
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        selectMinute(period, goal.at);
                      }}
                      onFocus={() => selectMinute(period, goal.at)}
                    >
                      <FootballIcon size={GOAL_BALL_PX} ownGoal={goal.ownGoal} />
                    </span>
                  );
                })}
                <svg
                  className="momentum-wave"
                  viewBox={`0 0 ${period.span} 2`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`${homeGradId}-${period.period}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--home)" />
                      <stop offset="100%" stopColor="var(--home)" stopOpacity="0.52" />
                    </linearGradient>
                    <linearGradient id={`${awayGradId}-${period.period}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--away)" stopOpacity="0.52" />
                      <stop offset="100%" stopColor="var(--away)" />
                    </linearGradient>
                  </defs>
                  <path className="is-home" d={homeArea} fill={`url(#${homeGradId}-${period.period})`} />
                  <path className="is-away" d={awayArea} fill={`url(#${awayGradId}-${period.period})`} />
                </svg>
                {((match.status === 'live' && !match.scoreStale) || stoppedWord) && period === latest && (
                  <span
                    className={'momentum-now' + (stoppedWord ? ' is-stopped' : '')}
                    style={{ left: percent(period.played, period.span) }}
                  />
                )}
                {selected?.period === period && (
                  <span className="momentum-cursor" style={{ left: percent(selected.minute + 0.5, period.span) }} />
                )}
              </div>
              <div className="momentum-ticks" aria-hidden="true">
                {ticks.map(({ at, label, align }) => (
                  <span
                    key={`${at}-${label}`}
                    className={
                      [
                        align === 'break'
                          ? 'is-break'
                          : align === 'start'
                            ? 'is-start'
                            : align === 'end'
                              ? 'is-end'
                              : '',
                        at > period.played ? 'is-unplayed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    style={align === 'break' ? undefined : { left: percent(at, period.span) }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        {moment && anchor && (
          <div
            className="momentum-tip"
            style={{ left: anchor, transform: `translate(-${anchor}, -50%)` }}
            aria-hidden="true"
          >
            <strong>{moment.window}</strong>
            {dominance && exactMinute && (
              <span className="momentum-tip-exact">
                {exactMinute}
                {' · '}
                {dominantTeam && dominance.intensity !== 'none'
                  ? `${dominantTeam} on top (${dominance.intensity} pressure)`
                  : 'Even pressure'}
              </span>
            )}
            {moment.sides.map(({ side, goals, others }) => (
              <span className="momentum-tip-row" key={side}>
                <i className={`is-${side}`} />
                <b>{code[side]}</b>
                <span>
                  {goals.map((goal) => (
                    <em key={goal.id}>
                      <FootballIcon size={10} ownGoal={goal.ownGoal} />
                      {goal.text}
                    </em>
                  ))}
                  {others && <span>{others}</span>}
                </span>
              </span>
            ))}
            {dismissals.map((marker) => (
              <span className="momentum-tip-row" key={marker.id}>
                <i className={'is-dismissal' + (isSecondYellowCard(marker.kind) ? ' is-second-yellow' : '')} />
                <b>{code[marker.side]}</b>
                <span>
                  <em>
                    {marker.player || (marker.side === 'home' ? match.home.name : match.away.name)} sent off
                    {isSecondYellowCard(marker.kind) ? ' with second yellow' : ''} {marker.minute}
                  </em>
                </span>
              </span>
            ))}
            {!moment.sides.length && !dismissals.length && <span>No attacking actions</span>}
          </div>
        )}
      </div>
      {children}
    </OverviewCard>
  );
});
