import { describe, expect, it } from 'vitest';
import {
  RECENT_ACTIVITY_MS,
  advanceLiveEvents,
  createLiveEventTracking,
  projectScoreChanges,
  recentMatchActivity,
  type LiveEventTrackingState,
} from './liveEvents';
import type { Match, ScoreboardEvent } from './types';
import type { MatchSummary } from './useMatchSummary';

const HOME = { id: '1', name: 'Home FC', short: 'HOM' };
const AWAY = { id: '2', name: 'Away FC', short: 'AWY' };

const match = (over: Partial<Match> = {}): Match => ({
  id: 'm1',
  league: 'premierLeague',
  home: HOME,
  away: AWAY,
  homeScore: 0,
  awayScore: 0,
  kickoff: '2026-11-07T15:00:00Z',
  status: 'live',
  detail: "10'",
  competition: 'Premier League',
  period: 1,
  ...over,
});

const sb = (over: Partial<ScoreboardEvent> & Pick<ScoreboardEvent, 'id' | 'kind' | 'teamId'>): ScoreboardEvent => ({
  player: 'Scorer',
  minute: "10'",
  seconds: 600,
  ownGoal: false,
  penalty: false,
  shootout: false,
  ...over,
});

const goalEvent = (id: string, teamId = '1', player = 'Scorer', seconds = 600): ScoreboardEvent =>
  sb({ id, kind: 'goal', teamId, player, seconds, minute: `${Math.round(seconds / 60)}'` });

type SumEvent = MatchSummary['events'][number];
const sumEvent = (over: Partial<SumEvent> & Pick<SumEvent, 'id' | 'kind'>): SumEvent => ({
  minute: "70'",
  period: 2,
  seconds: 4200,
  text: 'Incident',
  teamId: '1',
  ...over,
});
const summary = (events: SumEvent[] = [], scorers: MatchSummary['scorers'] = []): MatchSummary => ({
  matchId: 'm1',
  updatedAt: '2026-11-07T16:00:00Z',
  stale: false,
  error: null,
  venue: null,
  events,
  statistics: [],
  players: [],
  scorers,
});
const withSummary = (data: MatchSummary) => ({ summaries: { m1: data } });

const prime = (matches: Match[], now = 0, options?: Parameters<typeof advanceLiveEvents>[3]): LiveEventTrackingState =>
  advanceLiveEvents(matches, createLiveEventTracking(), now, options);
const kinds = (state: LiveEventTrackingState) => state.transitions.map((t) => t.kind);

describe('initial load and stale protection', () => {
  it('recovers from a future cached score without replaying it or losing the next goal', () => {
    const stamp = (seconds: number) => new Date(seconds * 1000).toISOString();
    let state = prime([match({ homeScore: 3, scoreStale: true, scoreUpdatedAt: stamp(86400) })], 0);
    state = advanceLiveEvents([match({ homeScore: 1, scoreUpdatedAt: stamp(30) })], state, 30_000);
    expect(state.transitions).toEqual([]);
    state = advanceLiveEvents([match({ homeScore: 2, scoreUpdatedAt: stamp(60) })], state, 60_000);
    expect(kinds(state)).toEqual(['goal']);
    expect(state.baselines.m1.homeScore).toBe(2);
  });

  it('keeps a valid baseline through a future-dated poll and accepts the next real goal', () => {
    let state = prime([match({ scoreUpdatedAt: new Date(1000).toISOString() })], 1000);
    state = advanceLiveEvents([match({ homeScore: 4, scoreUpdatedAt: new Date(90000).toISOString() })], state, 2000);
    expect(state.transitions).toEqual([]);
    state = advanceLiveEvents([match({ homeScore: 1, scoreUpdatedAt: new Date(3000).toISOString() })], state, 3000);
    expect(kinds(state)).toEqual(['goal']);
  });

  it('accepts valid confirmations after the system clock moves backwards', () => {
    const poll = (homeScore: number, at: number) => match({ homeScore, scoreUpdatedAt: new Date(at).toISOString() });
    let state = prime([poll(1, 100000)], 100000);
    state = advanceLiveEvents([poll(1, 1000)], state, 1000);
    state = advanceLiveEvents([poll(2, 2000)], state, 2000);
    expect(kinds(state)).toEqual(['goal']);
  });

  it('expires a previous goal cue when the system clock jumps backwards', () => {
    const scored = match({ homeScore: 1 });
    const state = advanceLiveEvents([scored], prime([match()], 90000), 100000);
    expect(kinds(state)).toEqual(['goal']);
    expect(advanceLiveEvents([scored], state, 1000).transitions).toEqual([]);
  });

  it('primes the first snapshot without replaying goals or cards', () => {
    const first = match({
      homeScore: 2,
      awayScore: 1,
      redCards: { home: 1, away: 0 },
      scoreboardEvents: [
        goalEvent('goal:1:10:600'),
        sb({ id: 'red:1:9:3000', kind: 'red-card', teamId: '1', player: 'Sent Off', seconds: 3000, minute: "50'" }),
      ],
    });
    const state = prime([first], 1000);
    expect(state.hydrated).toBe(true);
    expect(state.transitions).toEqual([]);
    const repeated = advanceLiveEvents([first], state, 2000);
    expect(advanceLiveEvents([first], repeated, 3000)).toBe(repeated);
  });

  it('suppresses cached startup goals after the first fresh snapshot', () => {
    const cached = match({ homeScore: 2, awayScore: 0, scoreStale: true, scoreboardEvents: [goalEvent('g1')] });
    let state = prime([cached], 0);
    state = advanceLiveEvents([match({ homeScore: 3, awayScore: 0 })], state, 60_000);
    expect(state.transitions).toEqual([]);
    state = advanceLiveEvents([match({ homeScore: 4, awayScore: 0 })], state, 120_000);
    expect(kinds(state)).toEqual(['goal']);
    expect(state.transitions[0]).toMatchObject({ homeDelta: 1, awayDelta: 0 });
  });

  it('emits a goal after a brief stale gap but resyncs cleanly after a long gap', () => {
    let brief = prime([match({ homeScore: 1 })], 0);
    brief = advanceLiveEvents([match({ homeScore: 1, scoreStale: true })], brief, 60_000);
    expect(brief.transitions).toEqual([]);
    brief = advanceLiveEvents([match({ homeScore: 2 })], brief, 120_000);
    expect(kinds(brief)).toEqual(['goal']);

    let long = prime([match({ homeScore: 1 })], 0);
    long = advanceLiveEvents([match({ homeScore: 1, scoreStale: true })], long, 60_000);
    long = advanceLiveEvents([match({ homeScore: 2 })], long, 10 * 60_000);
    expect(long.transitions).toEqual([]);
    long = advanceLiveEvents([match({ homeScore: 3 })], long, 11 * 60_000);
    expect(kinds(long)).toEqual(['goal']);
  });

  it('seeds a match that appears mid-session without emitting its existing score', () => {
    const state = prime([match({ id: 'a' })], 0);
    const next = advanceLiveEvents([match({ id: 'b', homeScore: 3, awayScore: 2 })], state, 1000);
    expect(next.transitions).toEqual([]);
    expect(Object.keys(next.baselines)).toEqual(['b']);
  });

  it('does not invent goals when a scheduled match arrives as a finished result', () => {
    for (const booked of [
      { homeScore: 0, awayScore: 0 },
      { homeScore: null, awayScore: null },
    ]) {
      let state = prime([match({ status: 'scheduled', detail: 'Scheduled', ...booked })], 0);
      state = advanceLiveEvents(
        [
          match({
            status: 'fulltime',
            detail: 'FT',
            period: 2,
            homeScore: 0,
            awayScore: 5,
            scoreboardEvents: [0, 1, 2, 3, 4].map((i) => goalEvent(`g${i}`, '2', 'Scorer', 2700 + i * 600)),
          }),
        ],
        state,
        1000,
      );
      expect(kinds(state)).toEqual(['fulltime']);
      expect(projectScoreChanges(state, 1000)).toEqual({});
    }
  });

  it('does not invent goals when a match primed from saved state arrives as a finished result', () => {
    let state = prime([match({ homeScore: 0, awayScore: 0 })], 0);
    state = advanceLiveEvents(
      [
        match({
          status: 'fulltime',
          detail: 'FT',
          homeScore: 0,
          awayScore: 5,
          scoreboardEvents: [0, 1, 2, 3, 4].map((i) => goalEvent(`g${i}`, '2', 'Scorer', 2700 + i * 600)),
        }),
      ],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['fulltime']);
    expect(projectScoreChanges(state, 1000)).toEqual({});
  });

  it('still emits a goal scored just before the final whistle', () => {
    let state = prime([match({ homeScore: 0, awayScore: 0 })], 0);
    state = advanceLiveEvents([match({ homeScore: 0, awayScore: 0 })], state, 500);
    state = advanceLiveEvents(
      [
        match({
          status: 'fulltime',
          detail: 'FT',
          homeScore: 0,
          awayScore: 1,
          scoreboardEvents: [goalEvent('late', '2', 'Scorer', 5100)],
        }),
      ],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['goal', 'fulltime']);
    expect(projectScoreChanges(state, 1000).m1).toMatchObject({ away: true, awayDelta: 1 });
  });
});

describe('goals, disallowed goals and corrections', () => {
  it('enriches a score increase from a new scoreboard event', () => {
    let state = prime([match()], 0);
    state = advanceLiveEvents(
      [match({ homeScore: 1, scoreboardEvents: [goalEvent('goal:1:10:600', '1', 'Striker')] })],
      state,
      1000,
    );
    expect(state.transitions).toHaveLength(1);
    expect(state.transitions[0]).toMatchObject({
      kind: 'goal',
      side: 'home',
      teamId: '1',
      player: 'Striker',
      minute: "10'",
      score: { home: 1, away: 0 },
      homeDelta: 1,
      awayDelta: 0,
      source: 'scoreboard',
    });
    expect(state.transitions[0].id).toContain('goal:1:10:600');
  });

  it('distinguishes own goals and scored penalties', () => {
    let state = prime([match()], 0);
    state = advanceLiveEvents(
      [
        match({
          awayScore: 1,
          scoreboardEvents: [sb({ id: 'og', kind: 'own-goal', teamId: '2', player: 'Defender', ownGoal: true })],
        }),
      ],
      state,
      1000,
    );
    state = advanceLiveEvents(
      [
        match({
          homeScore: 1,
          awayScore: 1,
          scoreboardEvents: [
            sb({ id: 'og', kind: 'own-goal', teamId: '2', player: 'Defender', ownGoal: true }),
            sb({ id: 'pen', kind: 'penalty-scored', teamId: '1', player: 'Spot Kick', penalty: true }),
          ],
        }),
      ],
      state,
      2000,
    );
    expect(kinds(state)).toEqual(['own-goal', 'penalty-scored']);
    expect(state.transitions[1]).toMatchObject({ side: 'home', player: 'Spot Kick' });
  });

  it('handles simultaneous multi-goal batches on both sides', () => {
    let state = prime([match({ homeScore: 1, awayScore: 0 })], 0);
    state = advanceLiveEvents(
      [
        match({
          homeScore: 2,
          awayScore: 1,
          scoreboardEvents: [
            goalEvent('g1'),
            goalEvent('g2', '1', 'Second', 1500),
            goalEvent('g3', '2', 'Away Scorer', 1800),
          ],
        }),
      ],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['goal', 'goal']);
    expect(state.transitions.map((t) => t.side)).toEqual(['home', 'away']);
    expect(projectScoreChanges(state, 1000)).toMatchObject({
      m1: { home: true, away: true, homeDelta: 1, awayDelta: 1 },
    });
  });

  it('summarises a two-goal home batch in the score projection', () => {
    let state = prime([match()], 0);
    state = advanceLiveEvents(
      [
        match({
          homeScore: 2,
          scoreboardEvents: [goalEvent('g1', '1', 'One', 600), goalEvent('g2', '1', 'Two', 1200)],
        }),
      ],
      state,
      1000,
    );
    expect(state.transitions).toHaveLength(2);
    expect(projectScoreChanges(state, 1000).m1).toMatchObject({
      at: 1000,
      home: true,
      away: false,
      homeDelta: 2,
      awayDelta: 0,
    });
    expect([...state.transitions].reverse().find((t) => t.kind === 'goal' && t.side === 'home')?.player).toBe('Two');
  });

  it('enriches from a new summary scorer when the scoreboard row has not arrived', () => {
    const data = summary(
      [],
      [{ teamId: '1', teamName: 'Home FC', name: 'Summary Scorer', minute: "55'", ownGoal: false, penalty: false }],
    );
    let state = prime([match()], 0, withSummary(summary()));
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 1000, withSummary(data));
    expect(state.transitions[0]).toMatchObject({
      kind: 'goal',
      player: 'Summary Scorer',
      minute: "55'",
      source: 'summary',
    });
  });

  it('enriches from a newly appearing summary goal event after priming', () => {
    let state = prime([match()], 0, withSummary(summary()));
    const data = summary([
      sumEvent({ id: 'sg1', kind: 'goal', text: 'Goal! Home FC 1, Away FC 0.', participants: ['Summary Goal'] }),
    ]);
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 1000, withSummary(data));
    expect(state.transitions[0]).toMatchObject({ kind: 'goal', player: 'Summary Goal', source: 'summary' });
  });

  it('does not emit a shootout scoreboard goal as a match goal', () => {
    let state = prime([match({ status: 'live', period: 5, detail: 'PEN', homeScore: 1, awayScore: 1 })], 0);
    state = advanceLiveEvents(
      [
        match({
          period: 5,
          detail: 'PEN',
          homeScore: 1,
          awayScore: 1,
          scoreboardEvents: [
            sb({
              id: 'so1',
              kind: 'goal',
              teamId: '1',
              player: 'Pens Scorer',
              shootout: true,
              minute: 'PEN',
              seconds: 7200,
            }),
          ],
        }),
      ],
      state,
      1000,
    );
    expect(state.transitions).toEqual([]);
  });

  it('classifies a live one-goal rollback with VAR evidence as goal-disallowed', () => {
    let state = prime([match({ homeScore: 2, awayScore: 1 })], 0, withSummary(summary()));
    const data = summary([
      sumEvent({
        id: 'var1',
        kind: 'var---referee-decision-cancelled',
        text: 'VAR Decision: No Goal',
        participants: ['Scorer'],
      }),
    ]);
    state = advanceLiveEvents([match({ homeScore: 1, awayScore: 1 })], state, 1000, withSummary(data));
    expect(kinds(state)).toEqual(['goal-disallowed']);
    expect(state.transitions[0]).toMatchObject({ side: 'home', homeDelta: -1, awayDelta: 0, player: 'Scorer' });
  });

  it('does not invent a disallowance for an unexplained score change', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 0 })], state, 1000);
    expect(kinds(state)).toEqual(['score-correction']);
    expect(state.transitions[0].label).toContain('Score correction');
  });

  it('classifies full-time and multi-goal drops as score corrections', () => {
    let state = prime([match({ homeScore: 3, status: 'fulltime', detail: 'FT' })], 0);
    state = advanceLiveEvents([match({ homeScore: 1, status: 'fulltime', detail: 'FT' })], state, 1000);
    expect(kinds(state)).toEqual(['score-correction', 'score-correction']);
    expect(projectScoreChanges(state, 1000).m1.homeDelta).toBe(-2);
  });

  it('ignores recovery from unavailable scores', () => {
    let state = prime([match({ homeScore: null, awayScore: null })], 0);
    state = advanceLiveEvents([match({ homeScore: 2, awayScore: 0 })], state, 1000);
    expect(state.transitions).toEqual([]);
  });
});

describe('dismissals', () => {
  it('emits scoreboard red and second-yellow cards with players', () => {
    let state = prime([match({ redCards: { home: 0, away: 0 } })], 0);
    state = advanceLiveEvents(
      [
        match({
          redCards: { home: 1, away: 1 },
          scoreboardEvents: [
            sb({ id: 'r1', kind: 'red-card', teamId: '1', player: 'Straight Red', seconds: 3000, minute: "50'" }),
            sb({
              id: 'r2',
              kind: 'second-yellow-card',
              teamId: '2',
              player: 'Booked Twice',
              seconds: 4000,
              minute: "67'",
            }),
          ],
        }),
      ],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['red-card', 'second-yellow-card']);
    expect(state.transitions[0]).toMatchObject({ side: 'home', player: 'Straight Red', source: 'scoreboard' });
    expect(state.transitions[1]).toMatchObject({ side: 'away', player: 'Booked Twice' });
  });

  it('emits a generic red card from a count increase alone', () => {
    let state = prime([match({ redCards: { home: 0, away: 0 } })], 0);
    state = advanceLiveEvents([match({ redCards: { home: 0, away: 1 } })], state, 1000);
    expect(kinds(state)).toEqual(['red-card']);
    expect(state.transitions[0]).toMatchObject({ side: 'away', teamId: '2' });
  });

  it('emits bench dismissals and second yellows only from primed summary events', () => {
    let state = prime([match()], 0, withSummary(summary()));
    const bench = summary([
      sumEvent({
        id: 'b1',
        kind: 'red-card',
        text: 'Red card for the manager',
        participants: ['Manager'],
        benchDismissal: true,
      }),
    ]);
    state = advanceLiveEvents([match()], state, 1000, withSummary(bench));
    expect(kinds(state)).toEqual(['bench-dismissal']);
    expect(state.transitions[0]).toMatchObject({ player: 'Manager', source: 'summary' });

    const second = summary([
      ...bench.events,
      sumEvent({
        id: 'sy1',
        kind: 'red-card',
        teamId: '2',
        text: 'Second yellow card for Away Player',
        participants: ['Away Player'],
      }),
    ]);
    state = advanceLiveEvents([match()], state, 2000, withSummary(second));
    expect(kinds(state)).toEqual(['bench-dismissal', 'second-yellow-card']);
  });

  it('treats an overturned card and its replacement cleanly without replays', () => {
    const red = sb({ id: 'r1', kind: 'red-card', teamId: '1', player: 'First Off', seconds: 3000, minute: "50'" });
    let state = prime([match({ redCards: { home: 1, away: 0 }, scoreboardEvents: [red] })], 0);
    state = advanceLiveEvents([match({ redCards: { home: 0, away: 0 }, scoreboardEvents: [] })], state, 1000);
    expect(state.transitions).toEqual([]);
    const replacement = sb({
      id: 'r2',
      kind: 'red-card',
      teamId: '1',
      player: 'Replacement Off',
      seconds: 5000,
      minute: "84'",
    });
    state = advanceLiveEvents(
      [match({ redCards: { home: 1, away: 0 }, scoreboardEvents: [replacement] })],
      state,
      2000,
    );
    expect(kinds(state)).toEqual(['red-card']);
    expect(state.transitions[0].player).toBe('Replacement Off');
    expect(
      advanceLiveEvents([match({ redCards: { home: 1, away: 0 }, scoreboardEvents: [replacement] })], state, 3000),
    ).toBe(state);
  });

  it('deduplicates a card present in both scoreboard and summary', () => {
    let state = prime([match({ redCards: { home: 0, away: 0 } })], 0, withSummary(summary()));
    const data = summary([
      sumEvent({ id: 'sr1', kind: 'red-card', text: 'Red card', participants: ['Same Player'], minute: "50'" }),
    ]);
    state = advanceLiveEvents(
      [
        match({
          redCards: { home: 1, away: 0 },
          scoreboardEvents: [
            sb({ id: 'br1', kind: 'red-card', teamId: '1', player: 'Same Player', minute: "50'", seconds: 3000 }),
          ],
        }),
      ],
      state,
      1000,
      withSummary(data),
    );
    expect(kinds(state)).toEqual(['red-card']);
  });
});

describe('VAR, penalties and phases', () => {
  it('distinguishes the extra-time break and restart from regulation', () => {
    let state = prime([match({ period: 3, detail: "105'" })], 0);
    state = advanceLiveEvents([match({ period: 3, status: 'halftime', detail: 'ET HT' })], state, 1000);
    state = advanceLiveEvents([match({ period: 4, detail: "106'" })], state, 2000);
    expect(state.transitions.map((event) => event.label)).toEqual(['Extra-time interval', 'Second half of extra time']);
  });

  it('emits VAR and penalty events only from newly appearing summary events', () => {
    let state = prime([match()], 0, withSummary(summary()));
    state = advanceLiveEvents([match()], state, 1000, withSummary(summary()));
    expect(state.transitions).toEqual([]);
    const data = summary([
      sumEvent({ id: 'v1', kind: 'var---check', text: 'VAR check complete' }),
      sumEvent({
        id: 'p1',
        kind: 'penalty---missed',
        text: 'Penalty missed',
        participants: ['Taken Wide'],
        teamId: '2',
      }),
    ]);
    state = advanceLiveEvents([match()], state, 2000, withSummary(data));
    expect(kinds(state)).toEqual(['var-decision', 'penalty-event']);
    expect(state.transitions[1]).toMatchObject({ side: 'away', player: 'Taken Wide', source: 'summary' });
  });

  it('primes a first-seen summary instead of replaying its history', () => {
    let state = prime([match()], 0);
    const historical = summary([sumEvent({ id: 'v-old', kind: 'var---check', text: 'Old VAR' })]);
    state = advanceLiveEvents([match()], state, 1000, withSummary(historical));
    expect(state.transitions).toEqual([]);
    const next = summary([
      sumEvent({ id: 'v-old', kind: 'var---check', text: 'Old VAR' }),
      sumEvent({ id: 'v-new', kind: 'var---check', text: 'New VAR' }),
    ]);
    state = advanceLiveEvents([match()], state, 2000, withSummary(next));
    expect(kinds(state)).toEqual(['var-decision']);
  });

  it('does not invent extra time when regulation goes straight to penalties', () => {
    const state = prime([match({ period: 2, detail: "90'" })], 0);
    const next = advanceLiveEvents([match({ period: 5, detail: 'PEN' })], state, 1000);
    expect(kinds(next)).toEqual(['shootout']);
  });

  it('emits every phase transition in order', () => {
    let state = prime(
      [match({ status: 'scheduled', detail: 'Scheduled', homeScore: null, awayScore: null, period: null })],
      0,
    );
    const steps: [Match, number][] = [
      [match({ status: 'live', period: 1 }), 1000],
      [match({ status: 'halftime', period: 2, detail: 'Half-time' }), 2000],
      [match({ status: 'live', period: 2, detail: "46'" }), 3000],
      [match({ status: 'live', period: 3, detail: "91'" }), 4000],
      [match({ status: 'live', period: 5, detail: 'PEN' }), 5000],
      [match({ status: 'fulltime', period: 5, detail: 'PEN' }), 6000],
    ];
    for (const [nextMatch, at] of steps) state = advanceLiveEvents([nextMatch], state, at);
    expect(kinds(state)).toEqual(['kickoff', 'halftime', 'second-half', 'extra-time', 'shootout', 'fulltime']);
    expect(state.transitions.map((t) => t.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('emits suspended and abandoned, but never fulltime for a forfeit', () => {
    let suspended = prime([match()], 0);
    suspended = advanceLiveEvents([match({ status: 'suspended', detail: 'Play suspended' })], suspended, 1000);
    expect(kinds(suspended)).toEqual(['suspended']);

    let abandoned = prime([match()], 0);
    abandoned = advanceLiveEvents(
      [match({ status: 'cancelled', detail: 'Abandoned', homeScore: null, awayScore: null })],
      abandoned,
      1000,
    );
    expect(kinds(abandoned)).toEqual(['abandoned']);

    let forfeit = prime([match()], 0);
    forfeit = advanceLiveEvents(
      [match({ status: 'fulltime', detail: 'Forfeit', homeScore: 3, awayScore: 0 })],
      forfeit,
      1000,
    );
    expect(forfeit.transitions.filter((t) => t.kind === 'fulltime')).toEqual([]);
  });
});

describe('recent activity and projection', () => {
  it('prefers a live transition, then falls back to scoreboard and summary history', () => {
    let state = prime([match()], 0);
    const scored = match({ homeScore: 1, scoreboardEvents: [goalEvent('g1', '1', 'Striker', 3599)] });
    state = advanceLiveEvents([scored], state, 1000);
    const recent = recentMatchActivity(
      scored,
      state,
      2000,
      summary([sumEvent({ id: 'v1', kind: 'var---check', text: 'VAR' })]),
    );
    expect(recent).toMatchObject({ kind: 'goal', player: 'Striker', isRecentTransition: true, tone: 'goal' });

    const expiredRecent = recentMatchActivity(scored, state, 1000 + RECENT_ACTIVITY_MS);
    expect(expiredRecent).toMatchObject({ kind: 'goal', player: 'Striker', isRecentTransition: false, id: 'g1' });

    const summaryOnly = recentMatchActivity(
      match(),
      createLiveEventTracking(),
      5000,
      summary([
        sumEvent({ id: 'sg', kind: 'goal---header', text: 'Goal from a header', participants: ['Header Scorer'] }),
      ]),
    );
    expect(summaryOnly).toMatchObject({ kind: 'goal', player: 'Header Scorer', isRecentTransition: false });
    expect(recentMatchActivity(match(), createLiveEventTracking(), 5000)).toBeUndefined();
  });

  it('expires transitions and active goal projections after the recent window', () => {
    let state = prime([match()], 0);
    const scored = match({ homeScore: 1, scoreboardEvents: [goalEvent('g1')] });
    state = advanceLiveEvents([scored], state, 1000);
    expect(advanceLiveEvents([scored], state, 2000)).toBe(state);
    const expired = advanceLiveEvents([scored], state, 1000 + RECENT_ACTIVITY_MS);
    expect(expired).not.toBe(state);
    expect(expired.transitions).toEqual([]);
    expect(projectScoreChanges(expired, 1000 + RECENT_ACTIVITY_MS)).toEqual({});
  });

  it('keeps repeated polls deduplicated and referentially stable', () => {
    let state = prime([match()], 0);
    const scored = match({ homeScore: 1, scoreboardEvents: [goalEvent('g1')] });
    state = advanceLiveEvents([scored], state, 1000);
    const again = advanceLiveEvents([scored], state, 2000);
    expect(again).toBe(state);
    expect(again.transitions).toHaveLength(1);
  });
});

describe('live events after gaps and score corrections', () => {
  it('suppresses an unobserved wall-clock gap even without a stale flag, then resumes', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 2 })], state, 10 * 60_000);
    expect(state.transitions).toEqual([]);
    state = advanceLiveEvents([match({ homeScore: 3 })], state, 11 * 60_000);
    expect(kinds(state)).toEqual(['goal']);
  });

  it('suppresses a long score-confirmation gap', () => {
    const now = Date.parse('2026-11-07T15:10:00Z');
    let state = prime([match({ homeScore: 1, scoreUpdatedAt: '2026-11-07T15:00:00Z' })], now - 1000);
    state = advanceLiveEvents([match({ homeScore: 2, scoreUpdatedAt: '2026-11-07T15:10:00Z' })], state, now);
    expect(state.transitions).toEqual([]);
    expect(state.baselines.m1.scoreUpdatedAt).toBe(Date.parse('2026-11-07T15:10:00Z'));
  });

  it('emits only a genuinely fresh goal across a long gap, and drops one confirmed too late', () => {
    const start = Date.parse('2026-11-07T15:00:00Z');
    const freshGoal = match({
      homeScore: 2,
      scoreUpdatedAt: '2026-11-07T15:10:00Z',
      clockSeconds: 3660,
      scoreboardEvents: [goalEvent('g-fresh', '1', 'Fresh Scorer', 3600)],
    });
    let state = prime([match({ homeScore: 1, scoreUpdatedAt: '2026-11-07T15:00:00Z' })], start);
    state = advanceLiveEvents([freshGoal], state, start + 10 * 60_000);
    expect(kinds(state)).toEqual(['goal']);
    expect(state.transitions[0]).toMatchObject({ player: 'Fresh Scorer', side: 'home' });

    const lateGoal = match({
      homeScore: 2,
      scoreUpdatedAt: '2026-11-07T15:10:00Z',
      clockSeconds: 4000,
      scoreboardEvents: [goalEvent('g-late', '1', 'Late Scorer', 3600)],
    });
    let lateState = prime([match({ homeScore: 1, scoreUpdatedAt: '2026-11-07T15:00:00Z' })], start);
    lateState = advanceLiveEvents([lateGoal], lateState, start + 10 * 60_000);
    expect(lateState.transitions).toEqual([]);
  });

  it('does not celebrate a historical goal on a short stale recovery', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 1, scoreStale: true })], state, 60_000);
    state = advanceLiveEvents(
      [
        match({
          homeScore: 2,
          clockSeconds: 3900,
          scoreboardEvents: [goalEvent('g-old', '1', 'Old Scorer', 3600)],
        }),
      ],
      state,
      120_000,
    );
    expect(state.transitions).toEqual([]);
  });

  it('rebases lastFreshAt after a backward clock jump', () => {
    let state = prime([match({ homeScore: 1 })], 10_000);
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 5_000);
    expect(state.baselines.m1.lastFreshAt).toBe(5_000);
    state = advanceLiveEvents([match({ homeScore: 2 })], state, 6_000);
    expect(kinds(state)).toEqual(['goal']);
  });

  it('advances lastFreshAt when scoreUpdatedAt advances but keeps identity when it does not', () => {
    let state = prime([match({ homeScore: 1, scoreUpdatedAt: new Date(0).toISOString() })], 0);
    state = advanceLiveEvents([match({ homeScore: 1, scoreUpdatedAt: new Date(60000).toISOString() })], state, 60_000);
    expect(state.baselines.m1.lastFreshAt).toBe(60_000);
    expect(state.transitions).toEqual([]);
    expect(
      advanceLiveEvents([match({ homeScore: 1, scoreUpdatedAt: new Date(60000).toISOString() })], state, 120_000),
    ).toBe(state);
  });

  it('announces a new confirmed goal after a correction, but not a repeated poll', () => {
    const poll = (homeScore: number, minute: number) =>
      match({ homeScore, scoreUpdatedAt: new Date(30_000 * minute).toISOString() });
    let state = prime([poll(0, 1)], 30_000);
    state = advanceLiveEvents([poll(1, 2)], state, 60_000);
    state = advanceLiveEvents([poll(0, 3)], state, 90_000);
    state = advanceLiveEvents([poll(1, 4)], state, 120_000);
    state = advanceLiveEvents([poll(1, 5)], state, 150_000);
    expect(kinds(state)).toEqual(['goal', 'score-correction', 'goal']);
  });

  it('dedupes identical oscillation replays without a new observation time', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 0 })], state, 1000);
    expect(state.transitions[0].id).toBe('m1:score-correction:home:1-0->0-0:0');
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 2000);
    state = advanceLiveEvents([match({ homeScore: 0 })], state, 3000);
    expect(kinds(state)).toEqual(['score-correction', 'goal']);
  });

  it('classifies a side flip drop as a score correction, not a disallowed goal', () => {
    let state = prime([match({ homeScore: 1, awayScore: 0 })], 0);
    state = advanceLiveEvents([match({ homeScore: 0, awayScore: 1 })], state, 1000);
    // No goal evidence accompanies the rise, so the flip announces as two
    // corrections rather than a correction plus a phantom goal.
    expect(kinds(state)).toEqual(['score-correction', 'score-correction']);
    expect(state.transitions[0]).toMatchObject({ side: 'home', homeDelta: -1, awayDelta: 0 });
  });

  it('does not attach a stale VAR summary to a later rollback', () => {
    const oldVar = sumEvent({
      id: 'v-old',
      kind: 'var---referee-decision-cancelled',
      text: 'VAR Decision: No Goal',
      participants: ['Old Scorer'],
    });
    let state = prime([match({ homeScore: 2, awayScore: 1 })], 0, withSummary(summary([oldVar])));
    state = advanceLiveEvents([match({ homeScore: 1, awayScore: 1 })], state, 1000, withSummary(summary([oldVar])));
    expect(kinds(state)).toEqual(['score-correction']);
    expect(state.transitions[0].player).toBeUndefined();
  });

  it('classifies a named scoreboard red card with no count increase as a bench dismissal', () => {
    let state = prime([match({ redCards: { home: 0, away: 0 } })], 0);
    state = advanceLiveEvents(
      [
        match({
          redCards: { home: 0, away: 0 },
          scoreboardEvents: [
            sb({ id: 'bench1', kind: 'red-card', teamId: '1', player: 'Coach Sent Off', seconds: 3000, minute: "50'" }),
          ],
        }),
      ],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['bench-dismissal']);
    expect(state.transitions[0]).toMatchObject({ side: 'home', player: 'Coach Sent Off' });
  });

  it('ignores overturned second yellows in the summary classifier', () => {
    let state = prime([match()], 0, withSummary(summary()));
    const data = summary([
      sumEvent({
        id: 'sy-over',
        kind: 'red-card',
        text: 'Second yellow card overturned for Player',
        participants: ['Player'],
      }),
      sumEvent({
        id: 'sy-over-2',
        kind: 'second-yellow-card',
        text: 'Second yellow card rescinded',
        participants: ['Other Player'],
      }),
    ]);
    state = advanceLiveEvents([match()], state, 1000, withSummary(data));
    expect(state.transitions).toEqual([]);
  });

  it('preserves same-player identity for a legitimate re-dismissal after an overturn', () => {
    const red = sb({
      id: 'r1',
      kind: 'red-card',
      teamId: '1',
      player: 'Repeat Offender',
      seconds: 3000,
      minute: "50'",
    });
    let state = prime([match({ redCards: { home: 1, away: 0 }, scoreboardEvents: [red] })], 0);
    state = advanceLiveEvents([match({ redCards: { home: 0, away: 0 }, scoreboardEvents: [] })], state, 1000);
    expect(state.transitions).toEqual([]);
    const again = sb({
      id: 'r2',
      kind: 'red-card',
      teamId: '1',
      player: 'Repeat Offender',
      seconds: 5000,
      minute: "84'",
    });
    state = advanceLiveEvents([match({ redCards: { home: 1, away: 0 }, scoreboardEvents: [again] })], state, 2000);
    expect(kinds(state)).toEqual(['red-card']);
    expect(state.transitions[0].player).toBe('Repeat Offender');
  });

  it('emits halftime, not kickoff, for a direct scheduled to halftime jump', () => {
    let state = prime(
      [match({ status: 'scheduled', detail: 'Scheduled', homeScore: null, awayScore: null, period: null })],
      0,
    );
    state = advanceLiveEvents(
      [match({ status: 'halftime', detail: 'Half-time', homeScore: 0, awayScore: 0, period: 2 })],
      state,
      1000,
    );
    expect(kinds(state)).toEqual(['halftime']);
  });

  it('orders simultaneous goals chronologically across sides', () => {
    let state = prime([match()], 0);
    state = advanceLiveEvents(
      [
        match({
          homeScore: 1,
          awayScore: 1,
          scoreboardEvents: [
            goalEvent('g-home-late', '1', 'Late Home', 1200),
            goalEvent('g-away-early', '2', 'Early Away', 600),
          ],
        }),
      ],
      state,
      1000,
    );
    expect(state.transitions.map((t) => t.side)).toEqual(['away', 'home']);
    expect(state.transitions.map((t) => t.player)).toEqual(['Early Away', 'Late Home']);
  });

  it('emits the first live goal from scheduled null scores but not a 0-0 kickoff goal', () => {
    let state = prime(
      [match({ status: 'scheduled', detail: 'Scheduled', homeScore: null, awayScore: null, period: null })],
      0,
    );
    state = advanceLiveEvents([match({ status: 'live', period: 1, homeScore: 0, awayScore: 0 })], state, 1000);
    expect(kinds(state)).toEqual(['kickoff']);
    state = advanceLiveEvents([match({ status: 'live', period: 1, homeScore: 1, awayScore: 0 })], state, 2000);
    expect(kinds(state)).toEqual(['kickoff', 'goal']);
    expect(state.transitions[1]).toMatchObject({ side: 'home', homeDelta: 1 });
  });

  it('does not credit the previous scorer while the second goal is missing from the event feed', () => {
    const first = match({ homeScore: 1, scoreboardEvents: [goalEvent('first', '1', 'First scorer')] });
    const second = { ...first, homeScore: 2 };
    const state = advanceLiveEvents([second], prime([first]), 1000);
    const recent = recentMatchActivity(second, state, 2000);
    expect(recent?.kind).toBe('goal');
    expect(recent?.player).toBeUndefined();
    const updated = { ...second, scoreboardEvents: [goalEvent('first'), goalEvent('second', '1', 'Second', 2400)] };
    expect(recentMatchActivity(updated, state, 3000)?.player).toBe('Second');
  });

  it('does not present a shootout kick as a normal goal in recent activity', () => {
    const shootout = match({ scoreboardEvents: [{ ...goalEvent('kick'), shootout: true }] });
    expect(recentMatchActivity(shootout, prime([shootout]), 1000)?.kind).not.toBe('goal');
  });

  it('enriches a score-only recent transition from the late scoreboard scorer', () => {
    let state = prime([match()], 0);
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 1000);
    expect(state.transitions[0].player).toBeUndefined();
    const scored = match({
      homeScore: 1,
      scoreboardEvents: [goalEvent('g-late-arrival', '1', 'Late Scorer', 4200)],
    });
    const recent = recentMatchActivity(scored, state, 2000);
    expect(recent).toMatchObject({
      kind: 'goal',
      player: 'Late Scorer',
      minute: "70'",
      label: "Goal — Late Scorer 70'",
      isRecentTransition: true,
    });
  });

  it('corrects scorer attribution in place without a second goal or a new cue', () => {
    const scored = match({ homeScore: 1, scoreboardEvents: [goalEvent('same', '1', 'Original')] });
    const state = advanceLiveEvents([scored], prime([match()]), 1000);
    const corrected = { ...scored, scoreboardEvents: [goalEvent('same', '1', 'Corrected')] };
    const update = advanceLiveEvents([corrected], state, 4000);
    expect(update.transitions).toEqual([expect.objectContaining({ player: 'Corrected', seq: 1, at: 1000 })]);
    expect(recentMatchActivity(corrected, update, 4000)?.label).toContain('Corrected');
  });
});

describe('swarm-hardened invariants (duplicates, stale feeds, side flips)', () => {
  it('ignores duplicate ids within one snapshot instead of manufacturing goals', () => {
    const primed = prime([match({ homeScore: 1 })], 0);
    const state = advanceLiveEvents([match({ homeScore: 2 }), match({ homeScore: 3 })], primed, 1000);
    expect(kinds(state)).toEqual(['goal']);
    expect(projectScoreChanges(state, 1000).m1.homeDelta).toBe(1);
    expect(state.baselines.m1.homeScore).toBe(2);
  });

  it('ignores a snapshot whose score stamp is older than the baseline', () => {
    const t0 = Date.parse('2026-11-07T16:00:00Z');
    const primed = prime([match({ homeScore: 2, scoreUpdatedAt: new Date(t0).toISOString() })], t0);
    const state = advanceLiveEvents(
      [match({ homeScore: 1, scoreUpdatedAt: new Date(t0 - 100_000).toISOString() })],
      primed,
      t0 + 30_000,
    );
    expect(state.transitions).toEqual([]);
    expect(state.baselines.m1.homeScore).toBe(2);
  });

  it('classifies a swapped-score step as corrections, never a goal', () => {
    const primed = prime([match({ homeScore: 2, awayScore: 1 })], 0);
    const state = advanceLiveEvents([match({ homeScore: 1, awayScore: 2 })], primed, 1000);
    expect(kinds(state)).toEqual(['score-correction', 'score-correction']);
  });

  it('drops net-zero projections instead of letting them classify as goals', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 2 })], state, 1000);
    state = advanceLiveEvents([match({ homeScore: 1 })], state, 2000);
    expect(projectScoreChanges(state, 2000)).toEqual({});
  });

  it('keeps a real net change projected with net side flags', () => {
    let state = prime([match({ homeScore: 1 })], 0);
    state = advanceLiveEvents([match({ homeScore: 2 })], state, 1000);
    expect(projectScoreChanges(state, 1000).m1).toMatchObject({
      home: true,
      away: false,
      homeDelta: 1,
      awayDelta: 0,
    });
  });
});
