import { describe, expect, it } from 'vitest';
import { compareStatValues, statPolarity } from './statComparison';

describe('statComparison', () => {
  it('highlights only explicit positive performance indicators and keeps contextual/disciplinary/unknown stats neutral', () => {
    expect(statPolarity('expectedGoals')).toBe('higher');
    expect(statPolarity('totalShots')).toBe('higher');
    expect(statPolarity('shotsOnTarget')).toBe('higher');
    expect(statPolarity('bigChanceCreated')).toBe('higher');
    expect(statPolarity('passPct')).toBe('higher');
    expect(statPolarity('Goals')).toBe('higher');

    expect(statPolarity('possessionPct')).toBe('neutral');
    expect(statPolarity('foulsCommitted')).toBe('neutral');
    expect(statPolarity('offsides')).toBe('neutral');
    expect(statPolarity('Yellow Cards')).toBe('neutral');
    expect(statPolarity('redCards')).toBe('neutral');
    expect(statPolarity('totalPasses')).toBe('neutral');
    expect(statPolarity('touches')).toBe('neutral');
    expect(statPolarity('unknownProviderMetric')).toBe('neutral');
  });

  it('gives equal values identical mirrored widths and tie status', () => {
    const equal = compareStatValues(2, 2, 'higher');
    expect(equal).toEqual({ comparable: true, winner: 'tie', homePct: 100, awayPct: 100 });
  });

  it('keeps disciplinary metrics neutral and produces no filled bar for zero values', () => {
    const fouls = compareStatValues(6, 12, statPolarity('foulsCommitted'));
    expect(fouls).toEqual({ comparable: true, winner: 'none', homePct: 50, awayPct: 100 });

    const cards = compareStatValues(0, 2, statPolarity('yellowCards'));
    expect(cards).toEqual({ comparable: true, winner: 'none', homePct: 0, awayPct: 100 });
  });

  it('scales percentages on 0..100 and never assigns a winner for neutral or missing data', () => {
    const possession = compareStatValues(60.6, 39.4, statPolarity('possessionPct'), { isPercentage: true });
    expect(possession).toEqual({ comparable: true, winner: 'none', homePct: 60.6, awayPct: 39.4 });

    const passAcc = compareStatValues(87.4, 84.9, statPolarity('passPct'), { isPercentage: true });
    expect(passAcc).toEqual({ comparable: true, winner: 'home', homePct: 87.4, awayPct: 84.9 });

    const missing = compareStatValues(5, null, 'higher');
    expect(missing).toEqual({ comparable: false, winner: 'none', homePct: 0, awayPct: 0 });
  });
});
