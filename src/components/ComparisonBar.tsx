import { compareStatValues, type StatWinner } from '../statComparison';
import './ComparisonBar.css';

function comparisonBarPercentages(
  home: number | null,
  away: number | null,
  isPercentage = false,
): { homePct: number; awayPct: number } {
  const { homePct, awayPct } = compareStatValues(home, away, 'neutral', { isPercentage });
  return { homePct, awayPct };
}

const pctWidth = (value: number) => (value > 0 ? `${Number(value.toFixed(2))}%` : '0%');

export function ComparisonBar({
  home,
  away,
  winner = 'none',
  isPercentage = false,
  className = '',
}: {
  home: number | null;
  away: number | null;
  winner?: StatWinner;
  isPercentage?: boolean;
  className?: string;
}) {
  const { homePct, awayPct } = comparisonBarPercentages(home, away, isPercentage);
  const bothZero = homePct === 0 && awayPct === 0;
  return (
    <div
      className={
        'comparison-bar stat-bar is-mirrored' + (bothZero ? ' is-empty' : '') + (className ? ` ${className}` : '')
      }
      data-winner={winner}
      aria-hidden="true"
    >
      <span className="comparison-track comparison-track-home">
        <i className={'bar-home' + (winner === 'home' ? ' is-leading' : '')} style={{ width: pctWidth(homePct) }} />
      </span>
      <span className="comparison-track comparison-track-away">
        <i className={'bar-away' + (winner === 'away' ? ' is-leading' : '')} style={{ width: pctWidth(awayPct) }} />
      </span>
    </div>
  );
}
