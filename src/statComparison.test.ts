import { describe, expect, it } from 'vitest';
import { compareStatValues, statPolarity } from './statComparison';

describe('statComparison', () => {
  it('highlights only explicit positive performance indicators and keeps contextual/disciplinary/unknown stats neutral', () => {
    expect(statPolarity('expectedGoals')).toBe('higher');
    expect(statPolarity('totalShots')).toBe('higher');
    expect(statPolarity('shotsOnTarget')).toBe('higher');
    expect(statPolarity('bigChanceCreated')).toBe('higher');
    expect(statPolarity('passPct')).toBe('higher');
    expect(statPolarity('duelWinPct')).toBe('higher');
    expect(statPolarity('tacklePct')).toBe('higher');
    expect(statPolarity('Goals')).toBe('higher');

    expect(statPolarity('accuratePasses')).toBe('neutral');
    expect(statPolarity('accurateCrosses')).toBe('neutral');
    expect(statPolarity('accurateLongBalls')).toBe('neutral');
    expect(statPolarity('duelsWon')).toBe('neutral');
    expect(statPolarity('aerialsWon')).toBe('neutral');
    expect(statPolarity('effectiveTackles')).toBe('neutral');
    expect(statPolarity('totalTackles')).toBe('neutral');
    expect(statPolarity('tackles')).toBe('neutral');
    expect(statPolarity('possessionPct')).toBe('neutral');
    expect(statPolarity('foulsCommitted')).toBe('neutral');
    expect(statPolarity('offsides')).toBe('neutral');
    expect(statPolarity('Yellow Cards')).toBe('neutral');
    expect(statPolarity('redCards')).toBe('neutral');
    expect(statPolarity('totalPasses')).toBe('neutral');
    expect(statPolarity('touches')).toBe('neutral');
    expect(statPolarity('unknownProviderMetric')).toBe('neutral');
  });

  it('never treats a higher negative-polarity value as better', () => {
    const negative = [
      'foulsCommitted',
      'foulsSuffered',
      'offsides',
      'yellowCards',
      'secondYellow',
      'redCards',
      'errorsLeadingToGoal',
      'errorsLeadingToShot',
      'ownGoals',
      'dispossessed',
      'bigChanceMissed',
      'expectedGoalsOnTargetConceded',
      'penaltyKickGoalsAgainst',
      'duelsLost',
      'aerialsLost',
      'Goals conceded',
    ];
    for (const key of negative) {
      expect(statPolarity(key), key).toBe('neutral');
      expect(compareStatValues(4, 1, statPolarity(key)).winner, key).toBe('none');
      expect(compareStatValues(1, 4, statPolarity(key)).winner, key).toBe('none');
    }
    // Possession and raw pass volume stay neutral: more is not automatically better.
    expect(statPolarity('possessionPct')).toBe('neutral');
    expect(statPolarity('totalPasses')).toBe('neutral');
  });

  it('gives equal values a balanced 50/50 share and tie status, not two full bars', () => {
    expect(compareStatValues(2, 2, 'higher')).toEqual({ comparable: true, winner: 'tie', homePct: 50, awayPct: 50 });
    expect(compareStatValues(1, 1, statPolarity('redCards'))).toEqual({
      comparable: true,
      winner: 'none',
      homePct: 50,
      awayPct: 50,
    });
    expect(compareStatValues(5, 5, statPolarity('wonCorners'))).toEqual({
      comparable: true,
      winner: 'tie',
      homePct: 50,
      awayPct: 50,
    });
    expect(compareStatValues(0, 0, 'higher')).toEqual({ comparable: true, winner: 'tie', homePct: 0, awayPct: 0 });
    expect(compareStatValues(0, 0, 'neutral')).toEqual({ comparable: true, winner: 'none', homePct: 0, awayPct: 0 });
  });

  it('uses proportional share for unequal counts so equal small values no longer shout 100%', () => {
    const shots = compareStatValues(21, 13, 'higher');
    expect(shots.winner).toBe('home');
    expect(shots.homePct).toBeCloseTo(61.7647, 4);
    expect(shots.awayPct).toBeCloseTo(38.2353, 4);
    expect(shots.homePct + shots.awayPct).toBeCloseTo(100);

    const oneSided = compareStatValues(1, 0, 'neutral');
    expect(oneSided).toEqual({ comparable: true, winner: 'none', homePct: 100, awayPct: 0 });

    const xg = compareStatValues(2.2, 0.8, statPolarity('expectedGoals'));
    expect(xg.winner).toBe('home');
    expect(xg.homePct).toBeCloseTo(73.3333, 4);
    expect(xg.awayPct).toBeCloseTo(26.6667, 4);
  });

  it('keeps disciplinary metrics neutral and produces no filled bar for zero values', () => {
    const fouls = compareStatValues(6, 12, statPolarity('foulsCommitted'));
    expect(fouls.comparable).toBe(true);
    expect(fouls.winner).toBe('none');
    expect(fouls.homePct).toBeCloseTo(33.3333, 4);
    expect(fouls.awayPct).toBeCloseTo(66.6667, 4);

    const cards = compareStatValues(0, 2, statPolarity('yellowCards'));
    expect(cards).toEqual({ comparable: true, winner: 'none', homePct: 0, awayPct: 100 });
  });

  it('splits the full track for independent rates without highlighting neutral or missing values', () => {
    const possession = compareStatValues(60.6, 39.4, statPolarity('possessionPct'));
    expect(possession.winner).toBe('none');
    expect(possession.homePct).toBeCloseTo(60.6);
    const completion = compareStatValues(81.8, 84, statPolarity('passPct'));
    expect(completion.winner).toBe('away');
    expect(completion.homePct).toBeCloseTo(49.34);
    expect(completion.homePct + completion.awayPct).toBeCloseTo(100);
    expect(compareStatValues(5, null, 'higher')).toEqual({ comparable: false, winner: 'none', homePct: 0, awayPct: 0 });
  });

  it('treats non-finite values as missing and clamps negative bar fills to zero', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(compareStatValues(bad, 2, 'higher')).toEqual({
        comparable: false,
        winner: 'none',
        homePct: 0,
        awayPct: 0,
      });
      expect(compareStatValues(2, bad, 'higher')).toEqual({
        comparable: false,
        winner: 'none',
        homePct: 0,
        awayPct: 0,
      });
    }
    expect(compareStatValues(-1, 2, 'higher')).toEqual({
      comparable: true,
      winner: 'away',
      homePct: 0,
      awayPct: 100,
    });
  });
});
