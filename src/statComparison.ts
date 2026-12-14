export type StatPolarity = 'higher' | 'neutral';
type StatWinner = 'home' | 'away' | 'tie' | 'none';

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
  // Passing accuracy & completion rates
  'passpct',
  'crosspct',
  'longballpct',
  'accuratethroughballs',
  'successfulfinalthirdpasses',
  // Duel, defensive & goalkeeping rates and actions
  'duelwinpct',
  'aerialduelpct',
  'tacklepct',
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
  homePct: number;
  awayPct: number;
}

export function compareStatValues(
  home: number | null,
  away: number | null,
  polarity: StatPolarity = 'neutral',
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

  const total = h + a;
  return {
    comparable: true,
    winner,
    homePct: (h / total) * 100,
    awayPct: (a / total) * 100,
  };
}
