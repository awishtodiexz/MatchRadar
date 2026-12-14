import { useId, useState } from 'react';
import Info from 'lucide-react/icons/info';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { teamCode } from '../teams';
import { Badge } from './WidgetUi';
import { ComparisonBar } from './ComparisonBar';
import { compareStatValues, statPolarity } from '../statComparison';
import { wheelScrollX } from '../wheelScrollX';
import './MatchStats.css';

const METRIC_HINTS: Record<string, string> = {
  expectedGoals:
    'Expected goals estimate the quality of shots a team takes. They measure chance quality, not guaranteed goals.',
  expectedGoalsNonPenalty:
    'Expected goals with penalties removed, so open-play and set-piece chance quality can be compared more clearly.',
  expectedGoalsOnTarget: 'Post-shot expected goals measure shot placement and quality after the attempt is taken.',
  expectedAssists: 'Expected assists measure the likelihood that a completed pass becomes a goal.',
  ppda: 'Passes allowed per defensive action. A lower number indicates a more intense press.',
  expectedGoalsOnTargetConceded: 'Post-shot expected goals faced by the goalkeeper.',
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
      'blockedShots',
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

const KEY_GROUP_STARTS = new Set(['totalPasses', 'foulsCommitted']);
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

const numeric = (value?: string) => {
  if (!value) return null;
  const cleaned = value.trim().replace(/[,\s%]/g, '');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  return Number.parseFloat(cleaned);
};

const isPercentage = (name: string, stat?: Stat) =>
  name.endsWith('Pct') || (typeof stat?.value === 'string' && stat.value.includes('%'));

const statNumber = (name: string, stat?: Stat) => {
  if (!stat || typeof stat.value !== 'string') return null;
  const value = numeric(stat.value);
  if (value === null) return null;
  return name !== 'possessionPct' && name.endsWith('Pct') && !stat.value.includes('%') && value > 0 && value <= 1
    ? value * 100
    : value;
};

const isExpectedGoalsFamily = (name: string) =>
  name.startsWith('expectedGoals') || name.startsWith('expectedAssists') || name === 'goalsPrevented';

export const formatStatisticValue = (name: string, stat?: Stat, peer?: Stat) => {
  if (!stat) return '—';
  const value = statNumber(name, stat);
  // Missing, empty, placeholder ('N/A', '-', '—') and other non-numeric source
  // values are unavailable data, never a genuine 0: show the dash instead of
  // echoing the raw string or inventing a number.
  if (value === null || !Number.isFinite(value)) return '—';
  if (isPercentage(name, stat)) {
    const peerValue = peer && isPercentage(name, peer) ? statNumber(name, peer) : null;
    const hasFractionalTenth =
      Math.round(value * 10) % 10 !== 0 || (peerValue !== null && Math.round(peerValue * 10) % 10 !== 0);
    return hasFractionalTenth ? `${value.toFixed(1)}%` : `${Number(value.toFixed(1))}%`;
  }
  if (isExpectedGoalsFamily(name)) return value.toFixed(2);
  if (name === 'ppda') return value.toFixed(1);
  // Counts keep the source spelling (grouping included) minus a stray '.0'.
  return stat.value.trim().replace(/\.0+$/, '');
};

function statisticPair(name: string, home?: Stat, away?: Stat) {
  const left = statNumber(name, home);
  const right = statNumber(name, away);
  const comparison = compareStatValues(left, right, statPolarity(name));
  return {
    comparison,
    chartable: comparison.comparable && left !== null && right !== null && left >= 0 && right >= 0,
    homeText: formatStatisticValue(name, home, away),
    awayText: formatStatisticValue(name, away, home),
  };
}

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
  const [openHint, setOpenHint] = useState<string | null>(null);
  const statsId = useId();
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

  if (match.status === 'scheduled' || !sections.length)
    return (
      <p className="field-note">
        {match.status === 'scheduled'
          ? 'Statistics will be available once the match starts.'
          : 'No statistics published for this match.'}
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
  const sectionGroups = sections.length > 1 ? sections.map((section) => section.title) : [];
  const validGroups = new Set([...(hasKeySubset ? ['Key'] : []), 'All', ...sectionGroups]);
  const active = validGroups.has(group) ? group : hasKeySubset ? 'Key' : 'All';
  const selectGroup = (next: string) => {
    if (selection) selection.onChange({ group: next });
    else setGroup(next);
  };
  const visibleSections =
    active === 'Key'
      ? [{ title: 'Key statistics', rows: keyRows }]
      : sections.filter((section) => active === 'All' || section.title === active);
  const filterOptions: Array<{ value: string; label: string; count?: number }> = [
    ...(hasKeySubset ? [{ value: 'Key', label: 'Key' }] : []),
    { value: 'All', label: 'All', count: total },
    ...sectionGroups.map((title) => ({ value: title, label: title })),
  ];
  const sectionCounts = new Map(sections.map((section) => [section.title, section.rows.length]));
  const categoryActive = sectionGroups.includes(active);
  return (
    <div className="stats-view">
      {filterOptions.length > 1 && (
        <div ref={wheelScrollX} className="stats-toolbar chip-strip" role="group" aria-label="Statistic category">
          {filterOptions
            .filter((option) => option.value === 'Key' || option.value === 'All')
            .map((option) => (
              <button
                key={option.value}
                type="button"
                className={active === option.value ? 'is-active' : undefined}
                aria-pressed={active === option.value}
                onClick={() => selectGroup(option.value)}
              >
                {option.label}
                {option.count !== undefined && <span className="stats-count"> ({option.count})</span>}
              </button>
            ))}
          {sectionGroups.length > 0 && (
            <label
              className={'stats-category-picker' + (categoryActive ? ' is-active' : '')}
              title="Replaces Key or All with a single statistic category"
            >
              <span className="sr-only">Statistic category</span>
              <select value={categoryActive ? active : ''} onChange={(event) => selectGroup(event.target.value)}>
                <option value="" disabled>
                  By category
                </option>
                {sectionGroups.map((title) => (
                  <option key={title} value={title}>
                    {title} ({sectionCounts.get(title) ?? 0})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="stat-comparison" role="table" aria-label="Team statistics">
        <div className="stat-teams" role="row">
          <strong role="columnheader" className="stat-team-home" aria-label={match.home.name} title={match.home.name}>
            <Badge team={match.home} fallback={false} />
            <span>{teamCode(match.home) || match.home.name}</span>
          </strong>
          <span role="columnheader" className="stat-category">
            <span>{active === 'Key' ? 'Key statistics' : active === 'All' ? 'All statistics' : active}</span>
          </span>
          <strong role="columnheader" className="stat-team-away" aria-label={match.away.name} title={match.away.name}>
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
            {section.rows.map((pair, rowIndex) => {
              const { comparison, chartable, homeText, awayText } = statisticPair(pair.name, pair.home, pair.away);
              const homeLeads = comparison.winner === 'home';
              const awayLeads = comparison.winner === 'away';
              const label = LABELS[pair.name] || pair.home?.label || pair.away?.label || pair.name;
              const hint = METRIC_HINTS[pair.name];
              const groupStart = active === 'Key' && rowIndex > 0 && KEY_GROUP_STARTS.has(pair.name);
              const homeMissing = homeText === '—';
              const awayMissing = awayText === '—';
              return (
                <div
                  className={`stat-row${homeLeads ? ' home-higher' : awayLeads ? ' away-higher' : ''}${groupStart ? ' is-group-start' : ''}`}
                  role="row"
                  key={pair.name}
                >
                  <span
                    role="cell"
                    className={
                      'stat-value stat-value-home' +
                      (homeLeads ? ' is-leading' : '') +
                      (homeMissing ? ' is-missing' : '')
                    }
                  >
                    {homeText}
                    {homeMissing && <span className="sr-only"> not available</span>}
                  </span>
                  <span role="cell" className="stat-label" title={label}>
                    <span className="stat-label-copy">{label}</span>
                    {hint && (
                      <button
                        type="button"
                        className="stat-info"
                        aria-label={`Explain ${label}`}
                        aria-expanded={openHint === pair.name}
                        aria-controls={`${statsId}-${pair.name}-explanation`}
                        onClick={() => setOpenHint((current) => (current === pair.name ? null : pair.name))}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape' && openHint === pair.name) {
                            event.preventDefault();
                            event.stopPropagation();
                            setOpenHint(null);
                          }
                        }}
                      >
                        <Info size={12} aria-hidden="true" />
                      </button>
                    )}
                  </span>
                  <span
                    role="cell"
                    className={
                      'stat-value stat-value-away' +
                      (awayLeads ? ' is-leading' : '') +
                      (awayMissing ? ' is-missing' : '')
                    }
                  >
                    {awayText}
                    {awayMissing && <span className="sr-only"> not available</span>}
                  </span>
                  {chartable && <ComparisonBar comparison={comparison} />}
                  {hint && openHint === pair.name && (
                    <p className="stat-explanation" role="note" id={`${statsId}-${pair.name}-explanation`}>
                      {hint}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
