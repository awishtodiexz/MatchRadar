import { describe, expect, it } from 'vitest';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { buildLiveInsights } from './liveInsights';
import type { MomentumAction, MomentumPeriod } from './momentumModel';

const match: Match = {
  id: 'insights-test',
  league: 'premierLeague',
  home: { id: '359', name: 'Arsenal', short: 'ARS' },
  away: { id: '363', name: 'Chelsea', short: 'CHE' },
  kickoff: '2026-11-08T17:00:00Z',
  status: 'live',
  detail: "65'",
  competition: 'Premier League',
  homeScore: 1,
  awayScore: 0,
};

type SummaryEvent = MatchSummary['events'][number];

const summaryEvent = (overrides: Partial<SummaryEvent> = {}): SummaryEvent => ({
  id: 'e1',
  teamId: match.home.id,
  minute: "10'",
  period: 1,
  seconds: 600,
  kind: 'shot',
  text: 'Shot.',
  ...overrides,
});

const stat = (name: string, teamId: string, value: string) => ({
  teamId,
  name,
  label: name,
  value,
});

const summary = (overrides: Partial<MatchSummary> = {}): MatchSummary => ({
  matchId: match.id,
  updatedAt: '2026-11-08T18:00:00Z',
  stale: false,
  error: null,
  venue: null,
  events: [],
  statistics: [],
  players: [],
  ...overrides,
});

const action = (overrides: Partial<MomentumAction> = {}): MomentumAction => ({
  id: 'a1',
  side: 'home',
  kind: 'shot-on',
  at: 25,
  minute: "25'",
  goal: false,
  ownGoal: false,
  scorer: '',
  ...overrides,
});

/** One period, played to `played`, home-strong in the last 10 minutes by default. */
const period = (overrides: Partial<MomentumPeriod> = {}): MomentumPeriod => {
  const played = overrides.played ?? 30;
  return {
    period: 1,
    start: 0,
    regulation: 45,
    span: 45,
    played,
    actions: [],
    territory: [],
    values: Array.from({ length: played }, (_, minute) => (minute >= played - 10 ? 0.6 : -0.2)),
    ...overrides,
  };
};

const balancedPeriod = (played = 30): MomentumPeriod =>
  period({
    played,
    values: Array.from({ length: played }, (_, minute) => (minute % 2 === 0 ? 0.2 : -0.2)),
  });

const shotEvents = (side: 'home' | 'away', minutes: number[], prefix: string): SummaryEvent[] =>
  minutes.map((minute, index) => {
    const inSecondHalf = minute > 45;
    return summaryEvent({
      id: `${prefix}-${index}`,
      teamId: side === 'home' ? match.home.id : match.away.id,
      minute: `${minute}'`,
      period: inSecondHalf ? 2 : 1,
      seconds: minute * 60,
      kind: 'shot',
      text: 'Shot.',
    });
  });

describe('buildLiveInsights sparsity and honesty', () => {
  it('returns nothing without data, before kick-off, or for balanced sparse data', () => {
    expect(buildLiveInsights(match, null)).toEqual([]);
    expect(buildLiveInsights({ ...match, status: 'scheduled' }, summary())).toEqual([]);
    expect(buildLiveInsights(match, summary(), [balancedPeriod()])).toEqual([]);
    expect(buildLiveInsights(match, summary({ events: [summaryEvent()] }), null)).toEqual([]);
  });

  it('never predicts goals or claims danger without naming the evidence', () => {
    const data = summary({
      events: [
        ...shotEvents('home', [56, 58, 60, 62], 's'),
        summaryEvent({
          id: 'red',
          teamId: match.away.id,
          minute: "52'",
          period: 2,
          seconds: 3120,
          kind: 'red-card',
          text: 'Red card.',
          participants: ['Away Player'],
        }),
      ],
      statistics: [
        stat('expectedGoals', match.home.id, '1.80'),
        stat('expectedGoals', match.away.id, '0.40'),
        stat('possessionPct', match.home.id, '70%'),
        stat('possessionPct', match.away.id, '30%'),
        stat('totalShots', match.home.id, '5'),
        stat('totalShots', match.away.id, '9'),
      ],
    });
    const insights = buildLiveInsights(match, data, [balancedPeriod(65)]);
    for (const insight of insights) {
      expect(insight.text).not.toMatch(/about to score|will score|likely to score|dangerous attack/i);
    }
    expect(insights.length).toBeGreaterThan(0);
    expect(insights.length).toBeLessThanOrEqual(3);
  });
});

describe('measured insights', () => {
  it('reports a clear xG lead as measured match stats, with live wording', () => {
    const data = summary({
      statistics: [stat('expectedGoals', match.home.id, '1.80'), stat('expectedGoals', match.away.id, '0.40')],
    });
    const insights = buildLiveInsights(match, data, [balancedPeriod()]);

    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({
      category: 'xg',
      provenance: 'measured',
      provenanceLabel: 'Match stats',
      side: 'home',
    });
    expect(insights[0].text).toContain('Arsenal');
    expect(insights[0].text).toContain('1.80 to 0.40 xG');
    expect(insights[0].text).toContain('so far');
  });

  it.each(['live', 'fulltime'] as const)('reports the actual goals when finishing below xG (%s)', (status) => {
    const data = summary({
      statistics: [stat('expectedGoals', match.home.id, '2.10'), stat('expectedGoals', match.away.id, '2.00')],
    });
    const insights = buildLiveInsights({ ...match, status, awayScore: 2 }, data, [balancedPeriod()]);
    expect(insights.find((item) => item.category === 'xg')?.text).toContain('scored 1 goal from 2.10 xG');
  });

  it('skips xG cleanly when either side is missing instead of treating it as zero', () => {
    const data = summary({ statistics: [stat('expectedGoals', match.home.id, '2.50')] });
    expect(buildLiveInsights(match, data, [balancedPeriod()])).toEqual([]);
  });

  it('skips a tiny xG sample and an even xG split with ordinary finishing', () => {
    const tiny = summary({
      statistics: [stat('expectedGoals', match.home.id, '0.30'), stat('expectedGoals', match.away.id, '0.10')],
    });
    expect(buildLiveInsights(match, tiny, [balancedPeriod()])).toEqual([]);

    const even = summary({
      statistics: [stat('expectedGoals', match.home.id, '1.00'), stat('expectedGoals', match.away.id, '0.85')],
    });
    // At 1-1 both sides finished close to their xG, so nothing stands out.
    expect(buildLiveInsights({ ...match, awayScore: 1 }, even, [balancedPeriod()])).toEqual([]);
  });

  it('highlights a side creating more xG while trailing, without predicting', () => {
    const trailing = { ...match, homeScore: 0, awayScore: 2 };
    const data = summary({
      statistics: [stat('expectedGoals', match.home.id, '1.90'), stat('expectedGoals', match.away.id, '0.60')],
    });
    const insights = buildLiveInsights(trailing, data, [balancedPeriod()]);

    expect(insights).toHaveLength(1);
    expect(insights[0].side).toBe('home');
    expect(insights[0].text).toContain('trail by 2 goals');
  });

  it('contrasts heavy possession with fewer shots only as measured stats', () => {
    const data = summary({
      statistics: [
        stat('possessionPct', match.home.id, '68%'),
        stat('possessionPct', match.away.id, '32%'),
        stat('totalShots', match.home.id, '4'),
        stat('totalShots', match.away.id, '9'),
      ],
    });
    const insights = buildLiveInsights(match, data, [balancedPeriod()]);

    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({
      category: 'possession',
      provenance: 'measured',
      provenanceLabel: 'Match stats',
      side: 'home',
    });
    expect(insights[0].text).toContain('68% possession');
    expect(insights[0].text).toContain('fewer shots (4 to 9)');
  });

  it('skips the possession contrast without both shot totals or when leading with more shots', () => {
    const missingShots = summary({
      statistics: [stat('possessionPct', match.home.id, '70%'), stat('possessionPct', match.away.id, '30%')],
    });
    expect(buildLiveInsights(match, missingShots, [balancedPeriod()])).toEqual([]);

    const comfortable = summary({
      statistics: [
        stat('possessionPct', match.home.id, '70%'),
        stat('possessionPct', match.away.id, '30%'),
        stat('totalShots', match.home.id, '12'),
        stat('totalShots', match.away.id, '5'),
      ],
    });
    expect(buildLiveInsights(match, comfortable, [balancedPeriod()])).toEqual([]);
  });
});

describe('derived insights from the modelled periods', () => {
  it('reports total shots, not just misses, alongside goals', () => {
    const played = period({
      actions: [
        action({ id: 'g1', kind: 'goal', at: 22, goal: true }),
        action({ id: 's1', at: 24 }),
        action({ id: 'g2', kind: 'goal', at: 29, goal: true }),
      ],
    });
    expect(buildLiveInsights(match, summary(), [played])[0].text).toContain('3 shots, 2 goals');
  });

  it('reports a sustained recent pressure spell with exact shot and corner evidence', () => {
    const played = period({
      actions: [
        action({ id: 's1', at: 21.5 }),
        action({ id: 's2', at: 24.5 }),
        action({ id: 's3', at: 28.5 }),
        action({ id: 'c1', kind: 'corner', at: 26.5 }),
        action({ id: 'c2', kind: 'corner', at: 29.5 }),
      ],
    });
    const insights = buildLiveInsights(match, summary(), [played]);

    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({
      category: 'pressure',
      provenance: 'derived',
      provenanceLabel: 'From timed events',
      side: 'home',
    });
    expect(insights[0].text).toBe("Arsenal is on top over the last 10' (3 shots, 2 corners).");
  });

  it('accepts final-third territory as backing when actions are thin', () => {
    const played = period({
      territory: [
        { side: 'home', at: 22.5, weight: 0.6, finalThird: 3, inBox: 0 },
        { side: 'home', at: 27.5, weight: 0.6, finalThird: 4, inBox: 1 },
      ],
    });
    const insights = buildLiveInsights(match, summary(), [played]);

    expect(insights).toHaveLength(1);
    expect(insights[0].category).toBe('pressure');
    expect(insights[0].provenanceLabel).toBe('From recent events & territory');
    expect(insights[0].text).toContain('final-third touches');
  });

  it('does not call a spell when the recent average is under the threshold', () => {
    const weak = period({
      values: Array.from({ length: 30 }, (_, minute) => (minute >= 20 ? 0.3 : -0.1)),
      actions: [action({ at: 25.5 }), action({ id: 's2', at: 27.5 })],
    });
    expect(buildLiveInsights(match, summary(), [weak])).toEqual([]);
  });

  it('reports a genuine momentum flip against the preceding 15 minutes', () => {
    const played = period({
      played: 30,
      values: Array.from({ length: 30 }, (_, minute) => (minute < 15 ? -0.5 : minute < 20 ? -0.5 : 0.6)),
      actions: [
        action({ id: 'old', side: 'away', at: 10.5 }),
        action({ id: 'n1', at: 22.5 }),
        action({ id: 'n2', at: 26.5 }),
        action({ id: 'n3', at: 28.5 }),
      ],
    });
    const insights = buildLiveInsights(match, summary(), [played]);
    const shift = insights.find((insight) => insight.category === 'momentum-shift');

    expect(shift).toMatchObject({ provenance: 'derived', side: 'home' });
    expect(shift?.text).toContain('Momentum shifted toward Arsenal');
  });

  it('does not report a shift when the same side was already on top', () => {
    const played = period({
      values: Array.from({ length: 30 }, () => 0.6),
      actions: [action({ id: 'o1', at: 5.5 }), action({ id: 'n1', at: 25.5 })],
    });
    const insights = buildLiveInsights(match, summary(), [played]);
    expect(insights.some((insight) => insight.category === 'momentum-shift')).toBe(false);
  });

  it('uses past-tense wording at full time', () => {
    const played = period({
      actions: [action({ at: 21.5 }), action({ id: 's2', at: 25.5 })],
    });
    const insights = buildLiveInsights({ ...match, status: 'fulltime' }, summary(), [played]);

    expect(insights[0].text).toContain('were on top');
    expect(insights[0].text).not.toContain('so far');
  });
});

describe('derived insights from timed events', () => {
  it('excludes early shots displaced by first-half stoppage time from the last 15 minutes', () => {
    const events = [
      ...shotEvents('home', [38, 39, 40], 'old'),
      summaryEvent({ kind: 'half-end', minute: "45+4'", seconds: 2940 }),
    ];
    const insights = buildLiveInsights({ ...match, detail: "52'" }, summary({ events }));
    expect(insights.some((item) => item.category === 'recent-shots')).toBe(false);
  });

  it('reports recent shot dominance from timed shots in the last 15 minutes', () => {
    const data = summary({
      events: [
        ...shotEvents('home', [51, 52, 54, 61], 'recent-home'),
        ...shotEvents('away', [57], 'recent-away'),
        ...shotEvents('home', [20, 25], 'old-home'),
      ],
    });
    const insights = buildLiveInsights(match, data);

    const recent = insights.find((insight) => insight.category === 'recent-shots');
    expect(recent).toMatchObject({ provenance: 'derived', side: 'home' });
    expect(recent?.text).toContain('4 shots to 1');
    expect(recent?.text).toContain('last 15 minutes');
  });

  it('does not duplicate recent shots when the pressure spell already covers the side', () => {
    const played = period({
      played: 20,
      span: 45,
      period: 2,
      start: 45,
      values: Array.from({ length: 20 }, (_, minute) => (minute >= 10 ? 0.6 : -0.2)),
      actions: [action({ id: 's1', at: 11.5 }), action({ id: 's2', at: 13.5 }), action({ id: 's3', at: 15.5 })],
    });
    const data = summary({
      events: [...shotEvents('home', [56, 58, 60, 62], 'recent-home'), ...shotEvents('away', [57], 'recent-away')],
    });
    const insights = buildLiveInsights(match, data, [played]);

    expect(insights.some((insight) => insight.category === 'pressure')).toBe(true);
    expect(insights.some((insight) => insight.category === 'recent-shots')).toBe(false);
  });

  it('requires at least five played minutes after a red card before reporting pressure since it', () => {
    const red = summaryEvent({
      id: 'red',
      teamId: match.away.id,
      minute: "52'",
      period: 2,
      seconds: 3120,
      kind: 'red-card',
      text: 'Red card.',
      participants: ['Away Player'],
    });
    const data = summary({ events: [red, ...shotEvents('home', [54, 56, 59], 'after')] });

    // Played to 55' only: three minutes since the dismissal is not enough.
    const early = buildLiveInsights({ ...match, detail: "55'" }, data, [balancedPeriod(55)]);
    expect(early.some((insight) => insight.category === 'post-red-card')).toBe(false);

    const later = buildLiveInsights(match, data, [balancedPeriod(65)]);
    const insight = later.find((entry) => entry.category === 'post-red-card');
    expect(insight).toMatchObject({ provenance: 'derived', side: 'home' });
    expect(insight?.text).toContain("since the 52' red card");
  });

  it('measures shots since an on-field dismissal from timed events', () => {
    const data = summary({
      events: [
        summaryEvent({
          id: 'red',
          teamId: match.away.id,
          minute: "52'",
          period: 2,
          seconds: 3120,
          kind: 'second-yellow-card',
          text: 'Second yellow card.',
          participants: ['Away Player'],
        }),
        ...shotEvents('home', [55, 58, 60, 63], 'home-after'),
        ...shotEvents('away', [61], 'away-after'),
        ...shotEvents('away', [40, 44], 'away-before'),
      ],
    });
    const insights = buildLiveInsights(match, data, [balancedPeriod(65)]);
    const insight = insights.find((entry) => entry.category === 'post-red-card');

    expect(insight?.text).toBe("Arsenal have recorded 4 shots to 1 since the 52' red card.");
    expect(insight?.provenanceLabel).toBe('From timed events');
  });

  it('ignores a bench dismissal for the post-red-card insight', () => {
    const data = summary({
      events: [
        summaryEvent({
          id: 'bench-red',
          teamId: match.away.id,
          minute: "52'",
          period: 2,
          seconds: 3120,
          kind: 'red-card',
          text: 'Bench red card.',
          benchDismissal: true,
          participants: ['Bench Player'],
        }),
        ...shotEvents('home', [55, 58, 60, 63], 'home-after'),
        ...shotEvents('away', [61], 'away-after'),
      ],
    });
    const insights = buildLiveInsights(match, data, [balancedPeriod(65)]);
    expect(insights.some((entry) => entry.category === 'post-red-card')).toBe(false);
  });

  it('builds the model itself when periods are omitted', () => {
    const data = summary({
      events: [
        summaryEvent({
          id: 'red',
          teamId: match.away.id,
          minute: "52'",
          period: 2,
          seconds: 3120,
          kind: 'red-card',
          text: 'Red card.',
          participants: ['Away Player'],
        }),
        ...shotEvents('home', [55, 58, 60, 63], 'home-after'),
        ...shotEvents('away', [61], 'away-after'),
      ],
    });
    const insights = buildLiveInsights({ ...match, detail: "65'" }, data);

    expect(insights.some((entry) => entry.category === 'post-red-card')).toBe(true);
  });
});

describe('ranking', () => {
  it('returns at most three insights, highest priority first', () => {
    const data = summary({
      events: [
        summaryEvent({
          id: 'red',
          teamId: match.away.id,
          minute: "52'",
          period: 2,
          seconds: 3120,
          kind: 'red-card',
          text: 'Red card.',
          participants: ['Away Player'],
        }),
        ...shotEvents('home', [55, 58, 60, 63], 'home-after'),
        ...shotEvents('away', [61], 'away-after'),
      ],
      statistics: [
        stat('expectedGoals', match.home.id, '1.90'),
        stat('expectedGoals', match.away.id, '0.30'),
        stat('possessionPct', match.home.id, '68%'),
        stat('possessionPct', match.away.id, '32%'),
        stat('totalShots', match.home.id, '4'),
        stat('totalShots', match.away.id, '9'),
      ],
    });
    const played = period({
      played: 20,
      span: 45,
      period: 2,
      start: 45,
      values: Array.from({ length: 20 }, (_, minute) => (minute >= 10 ? 0.6 : -0.2)),
      actions: [action({ id: 's1', at: 11.5 }), action({ id: 's2', at: 15.5 })],
    });
    const insights = buildLiveInsights(match, data, [played]);

    expect(insights.length).toBeLessThanOrEqual(3);
    const priorities = insights.map((insight) => insight.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
    expect(insights[0].category).toBe('post-red-card');
  });
});
