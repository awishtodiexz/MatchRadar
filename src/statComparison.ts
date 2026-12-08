export type StatPolarity = 'higher' | 'neutral';
export type StatWinner = 'home' | 'away' | 'tie' | 'none';

/**
 * Explicit allowlist of positive performance metrics where a higher value
 * represents a meaningful on-pitch performance advantage.
 *
 * Contextual, volume, and disciplinary metrics (possession, fouls, offsides,
 * yellow/red cards, raw pass counts, touches, etc.) and any unknown metrics
 * intentionally default to `'neutral'` so values are never highlighted merely
 * for being numerically higher or lower.
 */
const POSITIVE_HIGHER_STATS = new Set([
  // Expected goals & chance quality
  'expectedgoals',
  'expectedgoalsnonpenalty',
  'expectedgoalsontarget',
  'expectedassists',
  // Goals, shots & finishing
  'goals',
  'totalshots',
  'shots',
  'shotsontarget',
  'shots on target',
  'shotpct',
  'attemptsibox',
  'penaltykickgoals',
  // Chance creation & attacking progression
  'bigchancecreated',
  'shotassists',
  'chances',
  'assists',
  'woncorners',
  'touchesinoppbox',
  'finalthirdentries',
  'penareaentries',
  'woncontest',
  // Passing accuracy & completion
  'passpct',
  'accuratepasses',
  'crosspct',
  'accuratecrosses',
  'longballpct',
  'accuratelongballs',
  'accuratethroughballs',
  'successfulfinalthirdpasses',
  // Duels won, defensive actions & goalkeeping
  'duelswon',
  'duelwinpct',
  'aerialswon',
  'aerialduelpct',
  'effectivetackles',
  'tacklepct',
  'tackles',
  'interceptions',
  'effectiveclearance',
  'ballrecovery',
  'posswonatt3rd',
  'posswonmid3rd',
  'posswondef3rd',
  'saves',
  'goalsprevented',
  'crossescaught',
  'accuratekeepersweeper',
]);

export function statPolarity(keyOrLabel: string): StatPolarity {
  const normalized = keyOrLabel.trim().toLowerCase();
  return POSITIVE_HIGHER_STATS.has(normalized) ? 'higher' : 'neutral';
}

export interface StatComparison {
  comparable: boolean;
  winner: StatWinner;
  /** Mirrored bar fill percentage (0..100) for the home half-track on a shared scale. */
  homePct: number;
  /** Mirrored bar fill percentage (0..100) for the away half-track on a shared scale. */
  awayPct: number;
}

/**
 * Computes semantic superiority and mirrored shared-scale bar percentages for two values.
 *
 * - Both halves share the same scale: `max(home, away)` (or `100` when `isPercentage` is true
 *   and both values lie within `0..100`).
 * - Equal values always yield identical bar lengths and `winner: 'tie'` (neutral styling).
 * - Missing or non-finite values yield `comparable: false` and `winner: 'none'`.
 * - Neutral polarity metrics always yield `winner: 'none'` so neither side is falsely highlighted.
 * - Zero values always yield `0` percent fill (no filled bar).
 */
export function compareStatValues(
  home: number | null,
  away: number | null,
  polarity: StatPolarity = 'neutral',
  options?: { isPercentage?: boolean },
): StatComparison {
  const homeValid = home !== null && Number.isFinite(home);
  const awayValid = away !== null && Number.isFinite(away);
  if (!homeValid || !awayValid) {
    return { comparable: false, winner: 'none', homePct: 0, awayPct: 0 };
  }

  let winner: StatWinner = 'tie';
  if (polarity === 'neutral') {
    winner = 'none';
  } else if (home !== away) {
    winner = home > away ? 'home' : 'away';
  }

  const h = home > 0 ? home : 0;
  const a = away > 0 ? away : 0;
  const max = Math.max(h, a);
  if (max === 0) {
    return { comparable: true, winner, homePct: 0, awayPct: 0 };
  }

  const scale = options?.isPercentage && max <= 100 ? 100 : max;
  return {
    comparable: true,
    winner,
    homePct: Math.min(100, (h / scale) * 100),
    awayPct: Math.min(100, (a / scale) * 100),
  };
}
