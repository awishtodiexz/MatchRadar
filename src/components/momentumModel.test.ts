import { describe, expect, it } from 'vitest';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import {
  buildMomentum,
  momentumDominance,
  momentumGuides,
  momentumMoment,
  momentumSegment,
  momentumTicks,
  positionedRedCardMarkers,
  recentMomentumWindow,
  type MomentumAction,
  type MomentumPeriod,
} from './momentumModel';

const match: Match = {
  id: 'momentum-test',
  league: 'premierLeague',
  home: { id: '359', name: 'Arsenal', short: 'ARS' },
  away: { id: '363', name: 'Chelsea', short: 'CHE' },
  kickoff: '2026-11-08T17:00:00Z',
  status: 'live',
  detail: "30'",
  competition: 'Premier League',
};

type SummaryEvent = MatchSummary['events'][number];
type TerritoryMinute = NonNullable<MatchSummary['territory']>['minutes'][number];

const summaryEvent = (overrides: Partial<SummaryEvent> = {}): SummaryEvent => ({
  id: 'corner',
  teamId: match.home.id,
  minute: "10'",
  period: 1,
  seconds: 590,
  kind: 'corner-awarded',
  text: 'Corner.',
  ...overrides,
});

const territoryMinute = (overrides: Partial<TerritoryMinute> = {}): TerritoryMinute => ({
  teamId: match.away.id,
  period: 1,
  minute: 29,
  finalThird: 6,
  inBox: 2,
  ...overrides,
});

describe('buildMomentum', () => {
  it('does not credit shots on target for an own goal or a ruled-out goal', () => {
    const periods = buildMomentum(match, [
      summaryEvent({ id: 'og', kind: 'own-goal', text: 'Own goal.' }),
      summaryEvent({ id: 'var', kind: 'goal', text: 'Goal disallowed after review.' }),
    ])!;
    expect(momentumSegment(periods, 0, 30).actionCounts.home).toMatchObject({ shots: 0, onTarget: 0, goals: 1 });
  });

  it('uses the confirmed clock between events and preserves extra-time half-time', () => {
    const live = buildMomentum({ ...match, detail: 'Live', period: 2, clockSeconds: 52 * 60 }, [summaryEvent()]);
    expect(live?.map((p) => p.played)).toEqual([45, 7]);
    const pause = buildMomentum({ ...match, status: 'halftime', period: 3, detail: 'ET HT' }, [summaryEvent()]);
    expect(pause?.map((p) => p.played)).toEqual([45, 45, 15, 0]);
  });

  it('counts a goal stamped at 30:00 in the 30th minute, not the 31st', () => {
    const periods = buildMomentum(match, [summaryEvent({ kind: 'goal', minute: "30'", seconds: 1800 })])!;
    expect(momentumSegment(periods, 0, 1).actionCounts.home.goals).toBe(1);
  });

  it('keeps the second half unplayed at half-time when period-two half-time events exist', () => {
    const periods = buildMomentum({ ...match, status: 'halftime', detail: 'Half-time' }, [
      summaryEvent(),
      summaryEvent({
        id: 'half-time-substitution',
        minute: "45'",
        period: 2,
        seconds: 2700,
        kind: 'substitution',
        text: 'Substitution.',
      }),
    ]);

    expect(periods?.map(({ played }) => played)).toEqual([45, 0]);
  });

  it('uses territory minutes as match progress when the event feed is thin', () => {
    const periods = buildMomentum(
      { ...match, status: 'suspended', detail: 'Suspended' },
      [summaryEvent({ id: 'kickoff', minute: "0'", seconds: 0, kind: 'kickoff', text: 'First Half begins.' })],
      [territoryMinute()],
    );

    expect(periods?.[0]?.played).toBe(30);
    expect(periods?.[0]?.values).toHaveLength(30);
  });

  it('places stoppage-time actions from their display minute when seconds stop at regulation', () => {
    const periods = buildMomentum({ ...match, detail: "45+2'" }, [summaryEvent({ minute: "45'+2'", seconds: 2700 })]);

    expect(periods?.[0]?.actions[0]?.at).toBeCloseTo(46.5, 2);
  });

  it('keeps exact stoppage-time seconds when they agree with the display minute', () => {
    const periods = buildMomentum({ ...match, detail: "45+2'" }, [summaryEvent({ minute: "45'+2'", seconds: 2784 })]);

    expect(periods?.[0]?.actions[0]?.at).toBeCloseTo(46.4, 2);
  });

  it('charts both extra-time periods for a match completed after extra time', () => {
    const periods = buildMomentum({ ...match, status: 'fulltime', detail: 'AET' }, [summaryEvent()]);

    expect(periods?.map(({ period }) => period)).toEqual([1, 2, 3, 4]);
    expect(periods?.map(({ played }) => played)).toEqual([45, 45, 15, 15]);
  });

  it('charts both extra-time periods for a match completed on penalties', () => {
    const periods = buildMomentum(
      { ...match, league: 'championsLeague', status: 'fulltime', detail: 'PEN', shootout: { home: 5, away: 4 } },
      [summaryEvent()],
    );

    expect(periods?.map(({ period }) => period)).toEqual([1, 2, 3, 4]);
    expect(periods?.map(({ played }) => played)).toEqual([45, 45, 15, 15]);
  });

  it('stops a partial live first half at the clock without drawing the future', () => {
    const periods = buildMomentum({ ...match, detail: "22'" }, [summaryEvent()]);

    expect(periods?.map(({ period }) => period)).toEqual([1, 2]);
    expect(periods?.[0]?.played).toBe(22);
    expect(periods?.[0]?.span).toBe(45);
    expect(periods?.[0]?.values).toHaveLength(22);
    expect(periods?.[1]?.played).toBe(0);
    expect(periods?.[1]?.span).toBe(45);
    expect(periods?.[1]?.values).toEqual([]);
    expect(momentumTicks(periods![0]).map(({ label }) => label)).toEqual(["0'", "15'", "30'", "45'"]);
    expect(momentumTicks(periods![1]).map(({ label }) => label)).toEqual(['HT', "60'", "75'", "90'"]);
    expect(momentumGuides(periods![0])).toEqual([15, 30]);
    expect(momentumGuides(periods![1])).toEqual([15, 30]);
  });

  it('extends the axis into stoppage time instead of stacking the end tick on regulation', () => {
    const firstHalf = buildMomentum({ ...match, status: 'fulltime', detail: 'Full-time' }, [
      summaryEvent({ minute: "45+2'", seconds: 2700 }),
    ]);

    expect(firstHalf?.[0]?.span).toBe(47);
    expect(firstHalf?.[0]?.played).toBe(47);
    expect(momentumTicks(firstHalf![0]).map(({ label }) => label)).toEqual(["0'", "15'", "30'", "45+2'"]);
    expect(momentumGuides(firstHalf![0])).toEqual([15, 30, 45]);

    const lateGoal = buildMomentum({ ...match, status: 'fulltime', detail: 'Full-time' }, [
      summaryEvent({
        id: 'late-goal',
        minute: "90+2'",
        period: 2,
        seconds: 5400,
        kind: 'goal',
        text: 'Goal!',
        participants: ['Late Scorer'],
      }),
    ]);

    expect(lateGoal?.[1]?.span).toBe(47);
    expect(lateGoal?.[1]?.actions[0]?.at).toBeCloseTo(46.5, 2);
    expect(momentumTicks(lateGoal![1]).map(({ label }) => label)).toEqual(['HT', "60'", "75'", "90+2'"]);
    expect(momentumMoment(lateGoal![1], 46).sides[0]?.goals[0]?.text).toContain("90+2'");
  });

  it('places own goals and scored penalties on the benefiting side as goals', () => {
    const periods = buildMomentum({ ...match, status: 'fulltime', detail: 'Full-time' }, [
      summaryEvent({
        id: 'og',
        teamId: match.away.id,
        minute: "13'",
        seconds: 780,
        kind: 'own-goal',
        text: 'Own goal.',
        participants: ['Own Scorer'],
      }),
      summaryEvent({
        id: 'pen',
        minute: "23'",
        seconds: 1380,
        kind: 'penalty---scored',
        text: 'Penalty scored.',
        participants: ['Pen Scorer'],
      }),
    ]);

    const ownGoal = periods?.[0]?.actions.find((action) => action.id === 'og');
    const penalty = periods?.[0]?.actions.find((action) => action.id === 'pen');
    expect(ownGoal).toMatchObject({ side: 'away', goal: true, ownGoal: true });
    expect(penalty).toMatchObject({ side: 'home', goal: true, ownGoal: false, kind: 'goal' });
  });

  it('charts extra-time actions in periods 3 and 4 at full-time and stops period 3 live', () => {
    const finished = buildMomentum({ ...match, status: 'fulltime', detail: 'AET' }, [
      summaryEvent({
        id: 'et1',
        minute: "100'",
        period: 3,
        seconds: 6000,
        kind: 'goal',
        text: 'Goal!',
        participants: ['ET Scorer'],
      }),
      summaryEvent({
        id: 'et2',
        teamId: match.away.id,
        minute: "115'",
        period: 4,
        seconds: 6900,
        kind: 'shot',
        text: 'Shot.',
      }),
    ]);

    expect(finished?.map(({ played }) => played)).toEqual([45, 45, 15, 15]);
    expect(finished?.[2]?.actions[0]?.at).toBeCloseTo(10, 2);
    expect(finished?.[3]?.actions[0]?.at).toBeCloseTo(10, 2);
    expect(momentumTicks(finished![2])).toEqual([{ at: 15, label: "105'", align: 'end' }]);
    expect(momentumTicks(finished![3])).toEqual([{ at: 15, label: "120'", align: 'end' }]);
    expect(momentumTicks({ ...finished![2], span: 18, played: 18 })).toEqual([
      { at: 18, label: "105+3'", align: 'end' },
    ]);
    expect(momentumGuides(finished![2])).toEqual([]);
    const live = buildMomentum({ ...match, detail: "100'" }, [
      summaryEvent({ id: 'et-corner', minute: "95'", period: 3, seconds: 5700 }),
    ]);

    expect(live?.map(({ period }) => period)).toEqual([1, 2, 3, 4]);
    expect(live?.[2]?.played).toBe(10);
    expect(live?.[2]?.values).toHaveLength(10);
    expect(live?.[3]?.played).toBe(0);
    expect(live?.[3]?.values).toEqual([]);
  });

  it('returns nothing when there is no usable action or territory data', () => {
    expect(buildMomentum(match, [])).toBeNull();
    expect(buildMomentum(match, [], [])).toBeNull();
    expect(buildMomentum(match, [], [territoryMinute({ teamId: 'unknown-team' })])).toBeNull();

    const withCorner = buildMomentum(match, [summaryEvent()]);
    const emptyTerritory = buildMomentum(match, [summaryEvent()], []);
    expect(emptyTerritory?.[0]?.values).toEqual(withCorner?.[0]?.values);
  });

  it('keeps zero-weight territory and quiet stretches at zero without NaN or a peak blow-up', () => {
    const quiet = buildMomentum(match, [], [territoryMinute({ finalThird: 0, inBox: 0 })]);

    expect(quiet).not.toBeNull();
    expect(quiet?.[0]?.values).toHaveLength(30);
    expect(quiet?.[0]?.values.every((value) => value === 0 && Number.isFinite(value))).toBe(true);

    const withCorner = buildMomentum(match, [summaryEvent()]);
    expect(withCorner?.[0]?.values[0]).toBe(0);
    expect(withCorner?.[0]?.values[29]).toBe(0);
    expect(momentumDominance(withCorner![0], 0)).toMatchObject({ side: null, intensity: 'none' });
    expect(momentumDominance(withCorner![0], 9).side).toBe('home');
  });

  it('reports away dominance from final-third territory at that exact minute', () => {
    const periods = buildMomentum(match, [summaryEvent()], [territoryMinute()]);

    expect(momentumDominance(periods![0], 29)).toMatchObject({ side: 'away', value: expect.any(Number) });
    expect(Math.sign(momentumDominance(periods![0], 29).value)).toBe(-1);
  });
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

const handPeriod = (overrides: Partial<MomentumPeriod> = {}): MomentumPeriod => ({
  period: 1,
  start: 0,
  regulation: 45,
  span: 45,
  played: 30,
  actions: [],
  territory: [],
  values: Array.from({ length: 30 }, (_, minute) => (minute < 20 ? -0.5 : 0.6)),
  ...overrides,
});

describe('recentMomentumWindow', () => {
  it('summarises the latest window and the preceding window for a shift', () => {
    const period = handPeriod({
      actions: [action({ id: 's1', at: 25.5 }), action({ id: 'c1', kind: 'corner', at: 27.2 })],
      territory: [{ side: 'home', at: 28.5, weight: 1, finalThird: 5, inBox: 1 }],
    });
    const recent = recentMomentumWindow([period], 10);

    expect(recent.playedMinutes).toBe(30);
    expect(recent.minutes).toBe(10);
    expect(recent.average).toBeCloseTo(0.6, 5);
    expect(recent.dominantSide).toBe('home');
    expect(recent.positiveShare).toBe(1);
    expect(recent.actionCounts.home).toMatchObject({ total: 2, shots: 1, corners: 1 });
    expect(recent.territoryTouches.home).toBe(5);
    expect(recent.territoryInBox.home).toBe(1);
    expect(recent.priorAverage).toBeCloseTo(-0.5, 5);
    expect(recent.shift).toBeCloseTo(1.1, 5);
    expect(recent.shiftSide).toBe('home');
    expect(recent.hasTerritory).toBe(true);
    expect(recent.recent.startLabel).toBe("21'");
    expect(recent.recent.endLabel).toBe("30'");
  });

  it('reads a preceding 15-minute segment for the momentum-shift comparison', () => {
    const segment = momentumSegment([handPeriod()], 10, 15);

    expect(segment.minutes).toBe(15);
    // Minutes 6-20 (indices 5-19): 15 away minutes at -0.5, minute 20 (index 19) still away.
    expect(segment.average).toBeCloseTo(-0.5, 5);
    expect(segment.dominantSide).toBe('away');
  });

  it('stays level and zeroed for empty or balanced input instead of inventing a spell', () => {
    expect(recentMomentumWindow([], 10)).toMatchObject({
      minutes: 0,
      average: 0,
      dominantSide: null,
      positiveShare: 0,
      prior: null,
      shift: 0,
    });

    const balanced = handPeriod({
      values: Array.from({ length: 30 }, (_, minute) => (minute % 2 === 0 ? 0.4 : -0.4)),
    });
    const recent = recentMomentumWindow([balanced], 10);
    expect(Math.abs(recent.average)).toBeLessThan(0.35);
    expect(recent.positiveShare).toBeLessThan(0.6);
  });

  it('crosses the half-time boundary using played minutes only', () => {
    const first = handPeriod({
      played: 45,
      values: Array.from({ length: 45 }, () => -0.4),
    });
    const second = handPeriod({
      period: 2,
      start: 45,
      played: 5,
      values: [0.7, 0.7, 0.7, 0.7, 0.7],
    });
    const recent = recentMomentumWindow([first, second], 10);

    // Last 10 played minutes: 5 away minutes from period 1, then 5 home minutes.
    expect(recent.minutes).toBe(10);
    expect(recent.average).toBeCloseTo(0.15, 5);
    expect(recent.recent.endLabel).toBe("50'");
  });
});

describe('positionedRedCardMarkers', () => {
  it('positions an on-field red along the period axis with player and minute', () => {
    const periods = buildMomentum(match, [summaryEvent()]);
    const events: SummaryEvent[] = [
      summaryEvent({
        id: 'red',
        minute: "23'",
        seconds: 1380,
        kind: 'red-card',
        text: 'Red card.',
        participants: ['Sent Off Player'],
      }),
    ];
    const markers = positionedRedCardMarkers(events, match, periods![0]);

    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      side: 'home',
      minute: "23'",
      player: 'Sent Off Player',
      label: "Sent Off Player (Arsenal) sent off 23'",
    });
    expect(markers[0].at).toBeCloseTo(23, 2);
    expect(markers[0].pct).toBeCloseTo((23 / 45) * 100, 2);
  });

  it('excludes bench dismissals, yellow cards, other periods and unknown teams', () => {
    const periods = buildMomentum(match, [summaryEvent()]);
    const events: SummaryEvent[] = [
      summaryEvent({
        id: 'bench-red',
        minute: "24'",
        seconds: 1440,
        kind: 'red-card',
        text: 'Bench red.',
        benchDismissal: true,
        participants: ['Bench Player'],
      }),
      summaryEvent({ id: 'yellow', minute: "25'", seconds: 1500, kind: 'yellow-card', text: 'Yellow.' }),
      summaryEvent({
        id: 'period-two-red',
        minute: "60'",
        period: 2,
        seconds: 3600,
        kind: 'red-card',
        text: 'Red.',
      }),
      summaryEvent({
        id: 'unknown-red',
        teamId: '999',
        minute: "26'",
        seconds: 1560,
        kind: 'red-card',
        text: 'Red.',
      }),
    ];

    expect(positionedRedCardMarkers(events, match, periods![0])).toEqual([]);
  });

  it('includes a second-yellow dismissal for the sent-off side', () => {
    const periods = buildMomentum(match, [summaryEvent()]);
    const events: SummaryEvent[] = [
      summaryEvent({
        id: 'second-yellow',
        teamId: match.away.id,
        minute: "33'",
        seconds: 1980,
        kind: 'second-yellow-card',
        text: 'Second yellow card.',
        participants: ['Away Player'],
      }),
    ];
    const markers = positionedRedCardMarkers(events, match, periods![0]);

    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ side: 'away', player: 'Away Player', minute: "33'" });
  });

  it('survives non-finite and absurd provider clock seconds without unbounded spans', () => {
    const periods = buildMomentum(match, [
      summaryEvent({ id: 'nan-clock', minute: "20'", seconds: Number.NaN }),
      summaryEvent({ id: 'huge-clock', minute: 'garbage', seconds: 1e12 }),
      summaryEvent({ id: 'infinite-clock', minute: "30'", seconds: Number.POSITIVE_INFINITY }),
    ]);
    expect(periods).not.toBeNull();
    for (const period of periods ?? []) {
      expect(Number.isFinite(period.span)).toBe(true);
      expect(Number.isFinite(period.played)).toBe(true);
      expect(period.span).toBeLessThanOrEqual(240);
      for (const tick of momentumTicks(period)) expect(Number.isFinite(tick.at)).toBe(true);
      for (const action of period.actions) expect(Number.isFinite(action.at)).toBe(true);
    }
  });

  it('ignores territory rows with non-finite or absurd minutes', () => {
    const periods = buildMomentum(
      match,
      [summaryEvent()],
      [
        territoryMinute({ minute: Number.NaN }),
        territoryMinute({ minute: 1e9 }),
        territoryMinute({ minute: 10, finalThird: Number.NaN }),
      ],
    );
    expect(periods).not.toBeNull();
    for (const period of periods ?? []) {
      expect(Number.isFinite(period.span)).toBe(true);
      expect(period.territory.every((row) => Number.isFinite(row.at) && Number.isFinite(row.weight))).toBe(true);
    }
  });
});
