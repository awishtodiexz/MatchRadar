import { describe, expect, it } from 'vitest';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { buildMomentum } from './momentumModel';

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
});
