import type { StatComparison } from '../statComparison';
import './ComparisonBar.css';

const pctWidth = (value: number) => `${Number(value.toFixed(2))}%`;

export function ComparisonBar({ comparison, className = '' }: { comparison: StatComparison; className?: string }) {
  const { homePct, awayPct, winner } = comparison;
  const bothZero = homePct === 0 && awayPct === 0;
  return (
    <div
      className={
        'comparison-bar stat-bar is-split' +
        (bothZero ? ' is-empty' : '') +
        (homePct > 0 && awayPct > 0 ? ' has-both' : '') +
        (className ? ` ${className}` : '')
      }
      data-winner={winner}
      data-scale="share"
      aria-hidden="true"
    >
      <span className="comparison-track">
        <i className={'bar-home' + (winner === 'home' ? ' is-leading' : '')} style={{ width: pctWidth(homePct) }} />
        <i className={'bar-away' + (winner === 'away' ? ' is-leading' : '')} style={{ width: pctWidth(awayPct) }} />
      </span>
    </div>
  );
}
