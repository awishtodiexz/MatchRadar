import './ComparisonBar.css';

export function comparisonBarPercentages(
  home: number | null,
  away: number | null,
  options?: { rate?: boolean; minScale?: number },
): { homePct: number; awayPct: number } {
  const h = home !== null && Number.isFinite(home) && home > 0 ? home : 0;
  const a = away !== null && Number.isFinite(away) && away > 0 ? away : 0;
  if (h === 0 && a === 0) return { homePct: 0, awayPct: 0 };
  if (options?.rate) {
    return {
      homePct: Math.min(100, Math.max(0, h)),
      awayPct: Math.min(100, Math.max(0, a)),
    };
  }
  const rawTotal = h + a;
  const denom = Math.max(rawTotal, options?.minScale ?? 0);
  if (denom <= 0) return { homePct: 0, awayPct: 0 };
  return {
    homePct: Math.min(100, (h / denom) * 100),
    awayPct: Math.min(100, (a / denom) * 100),
  };
}

export function ComparisonBar({
  home,
  away,
  rate = false,
  minScale = 0,
  neutral = false,
  className = '',
}: {
  home: number | null;
  away: number | null;
  rate?: boolean;
  minScale?: number;
  neutral?: boolean;
  className?: string;
}) {
  const { homePct, awayPct } = comparisonBarPercentages(home, away, { rate, minScale });
  return (
    <div
      className={'comparison-bar stat-bar' + (neutral ? ' is-neutral' : '') + (className ? ` ${className}` : '')}
      aria-hidden="true"
    >
      <span className="comparison-side is-home">
        <i className="bar-home" style={{ width: homePct > 0 ? `${homePct.toFixed(2)}%` : '0%' }} />
      </span>
      <span className="comparison-side is-away">
        <i className="bar-away" style={{ width: awayPct > 0 ? `${awayPct.toFixed(2)}%` : '0%' }} />
      </span>
    </div>
  );
}
