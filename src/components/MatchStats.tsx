import { useState } from 'react';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { teamCode } from '../teams';
import { Badge } from './WidgetUi';

const METRIC_HINTS: Record<string, string> = {
  expectedGoals: 'Expected goals — quality of shots taken',
  expectedGoalsNonPenalty: 'Expected goals excluding penalties',
  expectedGoalsOnTarget: 'Post-shot expected goals based on shot placement',
  expectedAssists: 'Expected goals created from key passes',
  ppda: 'Passes allowed per defensive action — lower means higher press',
  expectedGoalsOnTargetConceded: 'Post-shot expected goals faced by the goalkeeper',
};

type Stat = MatchSummary['statistics'][number];
type Pair = { name: string; home?: Stat; away?: Stat };

const SECTIONS: { title: string; keys: string[] }[] = [
  {
    title: 'Match',
    keys: ['expectedGoals', 'possessionPct', 'totalShots', 'shotsOnTarget', 'bigChanceCreated', 'wonCorners'],
  },
  {
    title: 'Attack',
    keys: [
      'expectedGoalsNonPenalty',
      'expectedGoalsOnTarget',
      'expectedAssists',
      'shotsOffTarget',
      'blockedShots',
      'shotPct',
      'attemptsIbox',
      'attemptsObox',
      'hitWoodwork',
      'bigChanceMissed',
      'touchesInOppBox',
      'finalThirdEntries',
      'penAreaEntries',
      'penaltyKickGoals',
      'penaltyKickShots',
      'totalContest',
      'wonContest',
    ],
  },
  {
    title: 'Passing',
    keys: [
      'totalPasses',
      'accuratePasses',
      'passPct',
      'totalCrosses',
      'accurateCrosses',
      'crossPct',
      'totalLongBalls',
      'accurateLongBalls',
      'longballPct',
      'totalThroughBalls',
      'accurateThroughBalls',
      'totalFinalThirdPasses',
      'successfulFinalThirdPasses',
      'shotAssists',
      'touches',
    ],
  },
  {
    title: 'Defending',
    keys: [
      'duels',
      'duelsWon',
      'duelsLost',
      'errorsLeadingToGoal',
      'errorsLeadingToShot',
      'ownGoals',
      'penaltyKickGoalsAgainst',
      'penaltyKickShotsAgainst',
      'duelWinPct',
      'aerialsWon',
      'aerialsLost',
      'aerialDuelPct',
      'totalTackles',
      'effectiveTackles',
      'tacklePct',
      'interceptions',
      'totalClearance',
      'effectiveClearance',
      'ballRecovery',
      'possWonAtt3rd',
      'possWonMid3rd',
      'possWonDef3rd',
      'ppda',
      'dispossessed',
    ],
  },
  {
    title: 'Goalkeeping',
    keys: [
      'saves',
      'goalsPrevented',
      'expectedGoalsOnTargetConceded',
      'crossesCaught',
      'punches',
      'accurateKeeperSweeper',
    ],
  },
  {
    title: 'Discipline',
    keys: ['foulsCommitted', 'foulsSuffered', 'offsides', 'yellowCards', 'secondYellow', 'redCards'],
  },
];

const LABELS: Record<string, string> = {
  expectedGoals: 'Expected goals (xG)',
  expectedGoalsNonPenalty: 'Non-penalty xG',
  expectedGoalsOnTarget: 'xG on target (xGOT)',
  expectedAssists: 'Expected assists (xA)',
  bigChanceCreated: 'Big chances created',
  bigChanceMissed: 'Big chances missed',
  shotsOffTarget: 'Off target',
  attemptsIbox: 'Shots inside box',
  attemptsObox: 'Shots outside box',
  hitWoodwork: 'Hit woodwork',
  touchesInOppBox: 'Touches in opposition box',
  finalThirdEntries: 'Final-third entries',
  penAreaEntries: 'Penalty-area entries',
  totalContest: 'Dribbles attempted',
  wonContest: 'Dribbles completed',
  totalThroughBalls: 'Through balls',
  accurateThroughBalls: 'Accurate through balls',
  totalFinalThirdPasses: 'Final-third passes',
  successfulFinalThirdPasses: 'Accurate final-third passes',
  shotAssists: 'Chances created',
  touches: 'Touches',
  duels: 'Duels contested',
  duelsWon: 'Duels won',
  duelsLost: 'Duels lost',
  duelWinPct: 'Duels won %',
  aerialsWon: 'Aerial duels won',
  aerialsLost: 'Aerial duels lost',
  aerialDuelPct: 'Aerial duels won %',
  ballRecovery: 'Ball recoveries',
  possWonAtt3rd: 'Possession won · attacking third',
  possWonMid3rd: 'Possession won · middle third',
  possWonDef3rd: 'Possession won · defensive third',
  ppda: 'Passes per defensive action',
  dispossessed: 'Dispossessed',
  goalsPrevented: 'Goals prevented',
  expectedGoalsOnTargetConceded: 'xGOT faced',
  crossesCaught: 'Crosses caught',
  punches: 'Punches',
  accurateKeeperSweeper: 'Sweeper actions',
  foulsSuffered: 'Fouls won',
  secondYellow: 'Second yellow cards',
  possessionPct: 'Possession',
  totalShots: 'Shots',
  shotsOnTarget: 'On target',
  shotPct: 'Shot accuracy',
  blockedShots: 'Blocked shots',
  wonCorners: 'Corners',
  penaltyKickGoals: 'Penalty goals',
  penaltyKickShots: 'Penalty kicks',
  totalPasses: 'Passes',
  accuratePasses: 'Accurate passes',
  passPct: 'Pass completion',
  totalCrosses: 'Crosses',
  accurateCrosses: 'Accurate crosses',
  crossPct: 'Cross completion',
  totalLongBalls: 'Long balls',
  accurateLongBalls: 'Accurate long balls',
  longballPct: 'Long ball completion',
  totalTackles: 'Tackles',
  effectiveTackles: 'Effective tackles',
  tacklePct: 'Tackle success',
  interceptions: 'Interceptions',
  totalClearance: 'Clearances',
  effectiveClearance: 'Effective clearances',
  saves: 'Saves',
  foulsCommitted: 'Fouls',
  offsides: 'Offsides',
  yellowCards: 'Yellow cards',
  redCards: 'Red cards',
};

// The curated default view; the full list is one toggle away.
const KEY_STATS = [
  'expectedGoals',
  'possessionPct',
  'totalShots',
  'shotsOnTarget',
  'bigChanceCreated',
  'wonCorners',
  'totalPasses',
  'passPct',
  'foulsCommitted',
  'yellowCards',
  'redCards',
  'offsides',
];

const LOWER_IS_BETTER = new Set([
  'aerialsLost',
  'bigChanceMissed',
  'blockedShots',
  'dispossessed',
  'duelsLost',
  'errorsLeadingToGoal',
  'errorsLeadingToShot',
  'ownGoals',
  'penaltyKickGoalsAgainst',
  'penaltyKickShotsAgainst',
  'expectedGoalsOnTargetConceded',
  'foulsCommitted',
  'offsides',
  'ppda',
  'redCards',
  'secondYellow',
  'shotsOffTarget',
  'yellowCards',
]);
const NEUTRAL_STATS = new Set(['duels', 'foulsSuffered', 'penaltyKickShots', 'totalContest', 'touches']);

type StatPolarity = 'higher' | 'lower' | 'neutral';
const polarityFor = (name: string): StatPolarity =>
  NEUTRAL_STATS.has(name) ? 'neutral' : LOWER_IS_BETTER.has(name) ? 'lower' : 'higher';

const numeric = (value?: string) => {
  if (!value) return null;
  const cleaned = value.trim().replace(/[,\s%]/g, '');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  return Number.parseFloat(cleaned);
};

const isPercentage = (name: string, stat?: Stat) => name.endsWith('Pct') || !!stat?.value.includes('%');

const statNumber = (name: string, stat?: Stat) => {
  const value = numeric(stat?.value);
  if (value === null || !stat) return null;
  return name !== 'possessionPct' && name.endsWith('Pct') && !stat.value.includes('%') && value > 0 && value <= 1
    ? value * 100
    : value;
};

const barWidth = (value: number, total: number) =>
  `${total > 0 ? Math.min(100, (value / total) * 100).toFixed(2) : 0}%`;

export const formatStatisticValue = (name: string, stat?: Stat) => {
  if (!stat) return '—';
  if (isPercentage(name, stat)) {
    const value = statNumber(name, stat);
    if (value !== null) {
      return `${Number(value.toFixed(1))}%`;
    }
  }
  return stat.value;
};

export function MatchStats({
  match,
  statistics,
  selection,
}: {
  match: Match;
  statistics: MatchSummary['statistics'];
  selection?: { group: string; onChange: (value: { group: string }) => void };
}) {
  const [localGroup, setGroup] = useState('Key');
  const group = selection?.group ?? localGroup;
  const byName = new Map<string, Pair>();
  for (const stat of statistics) {
    if (stat.teamId !== match.home.id && stat.teamId !== match.away.id) continue;
    const pair = byName.get(stat.name) ?? { name: stat.name };
    if (stat.teamId === match.home.id) pair.home = stat;
    else pair.away = stat;
    byName.set(stat.name, pair);
  }
  const listed = new Set(SECTIONS.flatMap((section) => section.keys));
  const sections = SECTIONS.map((section) => ({
    title: section.title,
    rows: section.keys.map((key) => byName.get(key)).filter((pair): pair is Pair => Boolean(pair)),
  })).filter((section) => section.rows.length > 0);
  const extras = [...byName.values()].filter((pair) => !listed.has(pair.name));
  if (extras.length) sections.push({ title: 'Other', rows: extras });

  if (!sections.length)
    return (
      <p className="field-note">
        {match.status === 'scheduled'
          ? 'Statistics will be available once the match starts.'
          : 'Statistics are not available for this match.'}
      </p>
    );

  const total = byName.size;
  const keyRows = KEY_STATS.map((key) => byName.get(key))
    .filter((pair): pair is Pair => Boolean(pair))
    .filter(
      (pair) =>
        pair.name !== 'redCards' ||
        (statNumber(pair.name, pair.home) ?? 0) > 0 ||
        (statNumber(pair.name, pair.away) ?? 0) > 0,
    );
  const hasKeySubset = keyRows.length > 0 && keyRows.length < total;
  const validGroups = new Set([...(hasKeySubset ? ['Key'] : []), 'All', ...sections.map((section) => section.title)]);
  const active = validGroups.has(group) ? group : hasKeySubset ? 'Key' : 'All';
  const selectGroup = (next: string) => {
    if (selection) selection.onChange({ group: next });
    else setGroup(next);
  };
  const visibleSections =
    active === 'Key'
      ? [{ title: 'Key statistics', rows: keyRows }]
      : sections.filter((section) => active === 'All' || section.title === active);
  const filterOptions: Array<{ value: string; label: string }> = [
    ...(hasKeySubset ? [{ value: 'Key', label: 'Key' }] : []),
    { value: 'All', label: `All (${total})` },
    ...sections.map((section) => ({ value: section.title, label: section.title })),
  ];
  return (
    <>
      <div className="stats-toolbar" role="group" aria-label="Statistic category">
        {filterOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            className={active === option.value ? 'is-active' : undefined}
            aria-pressed={active === option.value}
            onClick={() => selectGroup(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="stat-comparison" role="table" aria-label="Team statistics">
        <div className="stat-teams" role="row">
          <strong role="columnheader" aria-label={match.home.name} title={match.home.name}>
            <Badge team={match.home} fallback={false} />
            <span>{teamCode(match.home) || match.home.name}</span>
          </strong>
          <span role="columnheader" className="stat-category">
            {active === 'All' ? 'All statistics' : active}
          </span>
          <strong role="columnheader" aria-label={match.away.name} title={match.away.name}>
            <span>{teamCode(match.away) || match.away.name}</span>
            <Badge team={match.away} fallback={false} />
          </strong>
        </div>
        {visibleSections.map((section) => (
          <div className="stat-section" role="rowgroup" key={section.title}>
            {active === 'All' && (
              <div className="stat-section-title" role="row">
                <span role="columnheader" aria-colspan={3}>
                  {section.title}
                </span>
              </div>
            )}
            {section.rows.map((pair) => {
              const leftValue = statNumber(pair.name, pair.home);
              const rightValue = statNumber(pair.name, pair.away);
              const comparable = leftValue !== null && rightValue !== null;
              const chartable = comparable && leftValue >= 0 && rightValue >= 0;
              // Counts share a combined total. Rates are already a 0–100 share
              // of their own scale, so splitting them between the two teams
              // makes 84.8% and 83.4% render as a near tie.
              const rateMetric = isPercentage(pair.name, pair.home ?? pair.away);
              const totalValue = chartable ? (rateMetric ? 100 : leftValue + rightValue) : 0;
              const homeHigher = comparable && leftValue > rightValue;
              const awayHigher = comparable && rightValue > leftValue;
              const polarity = polarityFor(pair.name);
              const homeLeads = polarity === 'higher' && homeHigher;
              const awayLeads = polarity === 'higher' && awayHigher;
              const homeWorse = polarity === 'lower' && homeHigher;
              const awayWorse = polarity === 'lower' && awayHigher;
              const label = LABELS[pair.name] || pair.home?.label || pair.away?.label || pair.name;
              const hint = METRIC_HINTS[pair.name];
              return (
                <div
                  className={`stat-row${homeLeads ? ' home-higher' : awayLeads ? ' away-higher' : ''}${homeWorse ? ' home-worse' : awayWorse ? ' away-worse' : ''}`}
                  role="row"
                  key={pair.name}
                >
                  <span role="cell">{formatStatisticValue(pair.name, pair.home)}</span>
                  <span role="cell" className="stat-label" title={label}>
                    {hint ? (
                      <abbr className="stat-abbr" title={hint}>
                        {label}
                      </abbr>
                    ) : (
                      label
                    )}
                  </span>
                  <span role="cell">{formatStatisticValue(pair.name, pair.away)}</span>
                  {chartable && (
                    <div className={'stat-bar' + (polarity === 'lower' ? ' is-neutral' : '')} aria-hidden="true">
                      <span>
                        <i className="bar-home" style={{ width: barWidth(leftValue, totalValue) }} />
                      </span>
                      <span>
                        <i className="bar-away" style={{ width: barWidth(rightValue, totalValue) }} />
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
