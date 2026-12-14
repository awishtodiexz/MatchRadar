import { useScoreTransitionCue } from './ScoreTransition';
import type { ScoreTransitionTone } from './ScoreTransition';
import './ScoreTransition.css';

type DigitMetric = {
  advance: number;
  inkCenter: number;
  inkMass: number;
};

const digitMetrics: Record<string, DigitMetric> = {
  '0': { advance: 0.53227, inkCenter: 0.26388, inkMass: 0.20642 },
  '1': { advance: 0.53227, inkCenter: 0.27502, inkMass: 0.14504 },
  '2': { advance: 0.53227, inkCenter: 0.27483, inkMass: 0.18274 },
  '3': { advance: 0.53227, inkCenter: 0.28581, inkMass: 0.17931 },
  '4': { advance: 0.53227, inkCenter: 0.28186, inkMass: 0.1633 },
  '5': { advance: 0.53227, inkCenter: 0.26344, inkMass: 0.1926 },
  '6': { advance: 0.53227, inkCenter: 0.25899, inkMass: 0.17826 },
  '7': { advance: 0.53227, inkCenter: 0.27265, inkMass: 0.15357 },
  '8': { advance: 0.53227, inkCenter: 0.26385, inkMass: 0.20774 },
  '9': { advance: 0.53227, inkCenter: 0.2688, inkMass: 0.17816 },
};

const separatorWidth = 0.65;
const separatorMass = 0.46 * 0.075;

function measureDigits(value: number) {
  let advance = 0;
  let mass = 0;
  let weightedCenter = 0;

  for (const digit of String(value)) {
    const metric = digitMetrics[digit];
    if (!metric) return null;
    weightedCenter += metric.inkMass * (advance + metric.inkCenter);
    advance += metric.advance;
    mass += metric.inkMass;
  }

  return mass ? { advance, center: weightedCenter / mass, mass } : null;
}

function opticalShift(home: number | null | undefined, away: number | null | undefined) {
  if (home == null || away == null) return 0;
  const homeMetric = measureDigits(home);
  const awayMetric = measureDigits(away);
  if (!homeMetric || !awayMetric) return 0;

  const totalWidth = homeMetric.advance + separatorWidth + awayMetric.advance;
  const geometricCenter = totalWidth / 2;
  const awayOrigin = homeMetric.advance + separatorWidth;
  const separatorCenter = homeMetric.advance + separatorWidth / 2;
  const inkCenter =
    (homeMetric.mass * homeMetric.center +
      awayMetric.mass * (awayOrigin + awayMetric.center) +
      separatorMass * separatorCenter) /
    (homeMetric.mass + awayMetric.mass + separatorMass);

  return Math.round((geometricCenter - inkCenter) * 10000) / 10000;
}

export function ScoreLine({
  home,
  away,
  shootout,
  label,
  className = '',
  changedSide,
  transitionTone,
  transitionSeq,
  reducedMotion,
}: {
  home: number | null | undefined;
  away: number | null | undefined;
  /** Penalty tally shown as “(h–a pens)” and read in the accessible text. */
  shootout?: { home: number; away: number } | null;
  /** Override the screen-reader score text; the visual score is unchanged. */
  label?: string;
  className?: string;
  changedSide?: 'home' | 'away' | 'both' | null;
  transitionTone?: ScoreTransitionTone | null;
  transitionSeq?: number | null;
  reducedMotion?: boolean;
}) {
  const hasScore = home != null && away != null;
  const scoreText =
    label ??
    (home == null && away == null ? 'No score yet' : `${home ?? 'not available'} to ${away ?? 'not available'}`);
  const srText = shootout ? `${scoreText}, ${shootout.home} to ${shootout.away} on penalties` : scoreText;

  const homeSideChanged = changedSide === 'home' || changedSide === 'both';
  const awaySideChanged = changedSide === 'away' || changedSide === 'both';
  const cue = useScoreTransitionCue(
    transitionSeq ?? null,
    homeSideChanged || awaySideChanged ? (transitionTone ?? 'goal') : null,
    { reducedMotion },
  );
  const homeChanged = homeSideChanged && (cue.active || transitionSeq == null);
  const awayChanged = awaySideChanged && (cue.active || transitionSeq == null);
  const toneClass = transitionTone ? ` is-${transitionTone}` : '';

  const numberClass = (changed: boolean, digitActive: boolean) =>
    `score-number${changed ? ` is-changed${toneClass}` : ''}${changed && digitActive ? ' is-digit-active' : ''}`;

  return (
    <span
      className={`score-line${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={srText}
      data-has-score={String(hasScore)}
      {...(changedSide ? { 'data-changed-side': changedSide } : {})}
      {...(transitionTone ? { 'data-transition-tone': transitionTone } : {})}
      style={{ transform: `translateX(${opticalShift(home, away)}em)`, fontVariantNumeric: 'tabular-nums' }}
    >
      <span className={numberClass(homeChanged, cue.digitActive)}>{home ?? '–'}</span>
      <span className="sr-only"> – </span>
      <span className="score-separator" aria-hidden="true" />
      <span className={numberClass(awayChanged, cue.digitActive)}>{away ?? '–'}</span>
      {shootout && (
        <span className="score-shootout" aria-hidden="true">
          ({shootout.home}–{shootout.away} pens)
        </span>
      )}
    </span>
  );
}
