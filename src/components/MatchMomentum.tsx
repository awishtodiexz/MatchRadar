import Info from 'lucide-react/icons/info';
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { resolveMatchTeamColors } from '../clubColors';
import { teamCode } from '../teams';
import { FootballIcon } from './MatchEvents';
import { Badge } from './WidgetUi';
import {
  buildMomentum,
  momentumArea,
  momentumClock,
  momentumMoment,
  type MomentumAction,
  type MomentumPeriod,
  type TerritoryRow,
} from './momentumModel';
import './MatchMomentum.css';

const explanation = (withTouches: boolean) =>
  `Attacking pressure minute by minute, from goals, penalties, shots, woodwork and corners${
    withTouches ? ', plus passes and touches in the final third' : '. Pass positions are not available for this match'
  }. Each action fades over three minutes, the team on top rises into its half, and heights are relative to this match’s strongest spell.`;

const TICKS: Record<number, Array<[number, string]>> = {
  1: [
    [0, "0'"],
    [15, "15'"],
    [30, "30'"],
  ],
  2: [
    [0, 'HT'],
    [15, "60'"],
    [30, "75'"],
    [45, "90'"],
  ],
  3: [[15, "105'"]],
  4: [[15, "120'"]],
};

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

type MomentumColorVars = CSSProperties & {
  '--momentum-home-dark': string;
  '--momentum-away-dark': string;
  '--momentum-home-light': string;
  '--momentum-away-light': string;
};
type MomentumGoalStyle = CSSProperties & { '--at': string };

function teamColorVars({ home, away }: Match): MomentumColorVars {
  const dark = resolveMatchTeamColors(home, away, 'dark');
  const light = resolveMatchTeamColors(home, away, 'light');
  return {
    '--momentum-home-dark': dark.home,
    '--momentum-away-dark': dark.away,
    '--momentum-home-light': light.home,
    '--momentum-away-light': light.away,
  };
}

const MIN_GOAL_GAP_PCT = 8.2;

function positionedGoals(actions: MomentumAction[], span: number) {
  const placed: Array<{ goal: MomentumAction; pct: number }> = [];
  for (const side of ['home', 'away'] as const) {
    const sideGoals = actions
      .filter((action) => action.goal && action.side === side)
      .sort((a, b) => a.at - b.at)
      .map((goal) => ({ goal, pct: Math.max(3, Math.min(97, (goal.at / span) * 100)) }));
    for (let i = 1; i < sideGoals.length; i++) {
      const gap = sideGoals[i].pct - sideGoals[i - 1].pct;
      if (gap < MIN_GOAL_GAP_PCT) {
        const push = (MIN_GOAL_GAP_PCT - gap) / 2;
        sideGoals[i - 1].pct = Math.max(3, sideGoals[i - 1].pct - push);
        sideGoals[i].pct = Math.min(97, sideGoals[i - 1].pct + MIN_GOAL_GAP_PCT);
      }
    }
    for (let i = sideGoals.length - 2; i >= 0; i--) {
      if (sideGoals[i + 1].pct - sideGoals[i].pct < MIN_GOAL_GAP_PCT) {
        sideGoals[i].pct = Math.max(3, sideGoals[i + 1].pct - MIN_GOAL_GAP_PCT);
      }
    }
    placed.push(...sideGoals);
  }
  return placed;
}

const goalStylePct = (pct: number): MomentumGoalStyle => ({ '--at': `${pct}%` });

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

export function MatchMomentum({
  match,
  events,
  territory,
}: {
  match: Match;
  events: MatchSummary['events'];
  territory?: TerritoryRow[];
}) {
  const infoId = useId();
  const chartRef = useRef<HTMLDivElement>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const periods = useMemo(() => buildMomentum(match, events, territory), [match, events, territory]);
  const facts = useMemo(() => (periods ? chartFacts(periods) : null), [periods]);
  const colors = useMemo(() => teamColorVars(match), [match]);

  if (!periods || !facts) {
    return (
      <section className="ov-card momentum-card" aria-label="Match momentum">
        <header className="ov-card-head">
          <h3>Match momentum</h3>
        </header>
        <p className="ov-empty">No momentum events in the available match data.</p>
      </section>
    );
  }

  const { minutes, totalSpan, latest, unfinished, hasHomeGoals, hasAwayGoals } = facts;
  const selected = cursor === null ? undefined : minutes[cursor];
  const moment = selected && momentumMoment(selected.period, selected.minute);
  const anchor =
    selected &&
    percent(
      periods.slice(0, selected.period.period - 1).reduce((sum, period) => sum + period.span, 0) +
        selected.minute +
        0.5,
      totalSpan,
    );
  const code = { home: teamCode(match.home), away: teamCode(match.away) };
  const spoken =
    moment &&
    [
      moment.window,
      ...moment.sides.map(({ side, goals, others }) =>
        [code[side], ...goals.map((goal) => `goal ${goal.text}`), others].filter(Boolean).join(', '),
      ),
      ...(moment.sides.length ? [] : ['no attacking actions']),
    ].join('; ');

  const point = (event: PointerEvent<HTMLElement>, period: MomentumPeriod) => {
    const box = event.currentTarget.getBoundingClientRect();
    const minute = Math.floor(((event.clientX - box.left) / box.width) * period.span);
    const index = minutes.findIndex((entry) => entry.period === period && entry.minute === minute);
    setCursor(index < 0 ? null : index);
  };
  const press = (event: PointerEvent<HTMLElement>, period: MomentumPeriod) => {
    chartRef.current?.focus({ preventScroll: true });
    point(event, period);
  };

  const step = (event: KeyboardEvent) => {
    const last = minutes.length - 1;
    const position = cursor ?? last;
    const next = {
      ArrowLeft: Math.max(0, position - 1),
      ArrowRight: Math.min(last, position + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setCursor(next);
  };

  const homeGradId = `${infoId}-home`;
  const awayGradId = `${infoId}-away`;

  return (
    <section className="ov-card momentum-card" aria-label="Match momentum" style={colors}>
      <header className="ov-card-head">
        <div className="momentum-title">
          <h3>Match momentum</h3>
          <button
            type="button"
            className="stat-info momentum-info-btn"
            aria-label="Explain Match momentum"
            aria-expanded={infoOpen}
            aria-controls={infoId}
            title="How Match momentum is calculated"
            onClick={() => setInfoOpen((open) => !open)}
          >
            <Info size={12} aria-hidden="true" />
          </button>
        </div>
      </header>

      {infoOpen && (
        <p className="momentum-explanation" role="note" id={infoId}>
          {explanation(Boolean(territory?.length))}
        </p>
      )}

      <div
        className={'momentum-body' + (hasHomeGoals ? ' has-home-goals' : '') + (hasAwayGoals ? ' has-away-goals' : '')}
      >
        <div className="momentum-teams">
          {[match.home, match.away].map((team) => (
            <span key={team.id} title={team.name}>
              <Badge team={team} />
            </span>
          ))}
        </div>
        <div
          className="momentum-chart"
          ref={chartRef}
          role="slider"
          tabIndex={0}
          aria-label={`Match momentum: ${match.home.name} above, ${match.away.name} below${
            unfinished ? `, up to ${momentumClock(latest, latest.played)}` : ''
          }`}
          aria-valuemin={1}
          aria-valuemax={minutes.length}
          aria-valuenow={(cursor ?? minutes.length - 1) + 1}
          aria-valuetext={spoken ?? 'Use the arrow keys to step through the match'}
          onKeyDown={step}
          onBlur={() => setCursor(null)}
          onPointerLeave={() => setCursor(null)}
        >
          {periods.map((period) => (
            <div className="momentum-period" key={period.period} style={{ flexGrow: period.span }}>
              <div
                className="momentum-plot"
                onPointerMove={(event) => point(event, period)}
                onPointerDown={(event) => press(event, period)}
              >
                <span className="momentum-track" style={{ width: percent(period.played, period.span) }} />
                {period.played < period.span && (
                  <span className="momentum-unplayed" style={{ left: percent(period.played, period.span) }} />
                )}
                {positionedGoals(period.actions, period.span).map(({ goal, pct }) => (
                  <span key={goal.id} className={`momentum-goal is-${goal.side}`} style={goalStylePct(pct)}>
                    <FootballIcon size={9} ownGoal={goal.ownGoal} />
                  </span>
                ))}
                <svg
                  className="momentum-wave"
                  viewBox={`0 0 ${period.span} 2`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`${homeGradId}-${period.period}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--momentum-home)" stopOpacity="0.92" />
                      <stop offset="100%" stopColor="var(--momentum-home)" stopOpacity="0.52" />
                    </linearGradient>
                    <linearGradient id={`${awayGradId}-${period.period}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--momentum-away)" stopOpacity="0.52" />
                      <stop offset="100%" stopColor="var(--momentum-away)" stopOpacity="0.92" />
                    </linearGradient>
                  </defs>
                  <path
                    className="is-home"
                    d={momentumArea(period.values, 'home')}
                    fill={`url(#${homeGradId}-${period.period})`}
                  />
                  <path
                    className="is-away"
                    d={momentumArea(period.values, 'away')}
                    fill={`url(#${awayGradId}-${period.period})`}
                  />
                </svg>
                {match.status === 'live' && period === latest && (
                  <span className="momentum-now" style={{ left: percent(period.played, period.span) }} />
                )}
                {selected?.period === period && (
                  <span className="momentum-cursor" style={{ left: percent(selected.minute + 0.5, period.span) }} />
                )}
              </div>
              <div className="momentum-ticks" aria-hidden="true">
                {TICKS[period.period].map(([at, label]) => (
                  <span
                    key={label}
                    className={
                      [
                        label === 'HT' ? 'is-break' : at === 0 ? 'is-start' : at === period.span ? 'is-end' : '',
                        at > period.played ? 'is-unplayed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    style={label === 'HT' ? undefined : { left: percent(at, period.span) }}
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
            style={{ left: anchor, transform: `translateX(-${anchor})` }}
            aria-hidden="true"
          >
            <strong>{moment.window}</strong>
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
            {!moment.sides.length && <span>No attacking actions</span>}
          </div>
        )}
      </div>
    </section>
  );
}
