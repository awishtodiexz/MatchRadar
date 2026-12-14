import { describe, expect, it } from 'vitest';
import { selectLiveTickerMatch, TICKER_EVENT_HOLD_MS, tickerMatches } from './ticker';
import type { LiveTransition } from './liveEvents';
import { mockSnapshot } from './test-fixtures/fixtures';

it('does not promote an old final result based on a future confirmation', () => {
  const now = Date.now();
  const final = { ...mockSnapshot.matches[4], kickoff: new Date(now - 240 * 60000).toISOString() };
  expect(tickerMatches([{ ...final, scoreUpdatedAt: new Date(now + 60000).toISOString() }], [], now)).toEqual([]);
  expect(tickerMatches([{ ...final, scoreUpdatedAt: new Date(now).toISOString() }], [], now)).toHaveLength(1);
});

it('prioritizes followed live clubs and then followed upcoming clubs', () => {
  const live = mockSnapshot.matches[0];
  const next = mockSnapshot.matches[2];
  const other = { ...live, id: 'other', home: mockSnapshot.matches[4].home, away: mockSnapshot.matches[4].away };
  const upcoming = { ...next, id: 'upcoming', kickoff: '2099-01-01T12:00:00Z' };
  const options = [other, { ...upcoming, id: 'other-upcoming', home: other.home, away: other.away }, upcoming, live];
  expect(tickerMatches(options, [live.home.id, next.home.id], Date.now()).map((match) => match.id)).toEqual([
    live.id,
    'other',
    'upcoming',
    'other-upcoming',
  ]);
  expect(options[0].id).toBe('other');
});

it('keeps saved games available while excluding completed and past scheduled games', () => {
  const live = mockSnapshot.matches[0];
  const saved = { ...live, id: 'saved', scoreStale: true };
  expect(
    tickerMatches(
      [saved, mockSnapshot.matches[4], { ...mockSnapshot.matches[2], kickoff: '2000-01-01T12:00:00Z' }, live],
      [],
      Date.now(),
    ).map((match) => match.id),
  ).toEqual([live.id, 'saved']);
});

it('keeps an offline ticker populated from saved matches instead of going empty', () => {
  const live = mockSnapshot.matches[0];
  const savedLive = { ...live, id: 'saved-live', scoreStale: true };
  const savedSuspended = { ...mockSnapshot.matches[10], id: 'saved-suspended', scoreStale: true };
  // Connectivity lost: every in-progress match is saved, yet the strip still
  // offers them rather than blanking. Both sit in the saved tier, so the
  // earlier kick-off (the suspended match) leads within that tier.
  expect(tickerMatches([savedSuspended, savedLive], [], Date.now()).map((match) => match.id)).toEqual([
    'saved-suspended',
    'saved-live',
  ]);
});

it('ranks a stale live match below a confirmed one but above finished matches', () => {
  const live = mockSnapshot.matches[0];
  const saved = { ...live, id: 'saved', scoreStale: true };
  const finished = { ...live, id: 'finished', status: 'fulltime' as const, detail: 'Full-time' };
  expect(tickerMatches([finished, saved, live], [], Date.now()).map((match) => match.id)).toEqual([
    live.id,
    'saved',
    'finished',
  ]);
});

it('keeps an in-progress match with an unparseable kickoff, and drops a scheduled one', () => {
  const live = { ...mockSnapshot.matches[0], id: 'broken-kickoff-live', kickoff: 'not-a-date' };
  const scheduled = { ...mockSnapshot.matches[2], id: 'broken-kickoff-scheduled', kickoff: 'not-a-date' };
  expect(tickerMatches([scheduled, live], [], Date.now()).map((match) => match.id)).toEqual(['broken-kickoff-live']);
});

it('shows games being played before suspended games, even if the suspended club is followed', () => {
  const live = mockSnapshot.matches[0];
  const paused = mockSnapshot.matches[10];
  expect(tickerMatches([paused, live], [paused.home.id], Date.now()).map((match) => match.id)).toEqual([
    live.id,
    paused.id,
  ]);
});

it('keeps scheduled matches in the ticker through the kickoff confirmation grace period', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const base = mockSnapshot.matches[2];
  const at = (id: string, kickoff: string) => ({ ...base, id, kickoff, status: 'scheduled' as const });
  const twoMinutesPast = at('two-minutes-past', '2026-01-01T11:58:00Z');
  const tenMinutesPast = at('ten-minutes-past', '2026-01-01T11:50:00Z');
  const later = at('later', '2026-01-01T12:30:00Z');
  const fortyFiveMinutesPast = at('forty-five-minutes-past', '2026-01-01T11:15:00Z');
  const ancient = at('ancient', '2000-01-01T12:00:00Z');
  expect(
    tickerMatches([later, fortyFiveMinutesPast, twoMinutesPast, ancient, tenMinutesPast], [], now).map(
      (match) => match.id,
    ),
  ).toEqual(['ten-minutes-past', 'two-minutes-past', 'later']);
});

it('keeps a recently finished match in the ticker and drops an old one', () => {
  const now = Date.parse('2026-01-01T18:00:00Z');
  const base = { ...mockSnapshot.matches[0], status: 'fulltime' as const, detail: 'Full-time' };
  const justFinished = { ...base, id: 'just-finished', kickoff: '2026-01-01T15:30:00Z' };
  const longAgo = { ...base, id: 'long-ago', kickoff: '2026-01-01T10:00:00Z' };
  expect(tickerMatches([longAgo], [], now)).toEqual([]);
  expect(tickerMatches([longAgo, justFinished], [], now).map((match) => match.id)).toEqual(['just-finished']);
});

it('keeps a long match that finished late through its score timestamp', () => {
  const now = Date.parse('2026-01-01T18:00:00Z');
  // Extra time and penalties can push full time past the three-hour kickoff window.
  const marathon = {
    ...mockSnapshot.matches[0],
    id: 'marathon',
    status: 'fulltime' as const,
    detail: 'FT-Pens',
    kickoff: '2026-01-01T14:15:00Z',
    scoreUpdatedAt: '2026-01-01T17:40:00Z',
  };
  expect(tickerMatches([marathon], [], now).map((match) => match.id)).toEqual(['marathon']);
  expect(tickerMatches([{ ...marathon, scoreUpdatedAt: '2026-01-01T16:00:00Z' }], [], now)).toEqual([]);
});

it('offers the next day of kick-offs and followed clubs instead of the whole calendar', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const base = mockSnapshot.matches[2];
  const at = (id: string, kickoff: string, home = base.home) => ({
    ...base,
    id,
    kickoff,
    home,
    status: 'scheduled' as const,
  });
  const followedHome = { ...base.home, id: 'followed' };
  const matches = [
    at('in-three-days', '2026-01-04T15:00:00Z'),
    at('next-day', '2026-01-05T14:00:00Z'),
    at('next-month', '2026-01-30T15:00:00Z'),
    at('followed-next-month', '2026-01-30T15:00:00Z', followedHome),
  ];
  expect(tickerMatches(matches, ['followed'], now).map((match) => match.id)).toEqual([
    'followed-next-month',
    'in-three-days',
    'next-day',
  ]);
});

describe('selectLiveTickerMatch', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const base = mockSnapshot.matches[0];
  const otherBase = mockSnapshot.matches[4];
  const ordered = [
    { ...base, id: 'a' },
    { ...otherBase, id: 'b', home: { ...otherBase.home, id: 'b-home' }, away: { ...otherBase.away, id: 'b-away' } },
    { ...base, id: 'c', home: { ...base.home, id: 'c-home' }, away: { ...base.away, id: 'c-away' } },
  ];
  const transition = (overrides: Partial<LiveTransition>): LiveTransition => ({
    id: 't1',
    seq: 1,
    matchId: 'b',
    kind: 'goal',
    at: now - 1_000,
    label: 'Goal',
    source: 'scoreboard',
    ...overrides,
  });
  const select = (overrides: Parameters<typeof selectLiveTickerMatch>[0] extends infer P ? Partial<P> : never) =>
    selectLiveTickerMatch({
      ordered,
      currentId: 'a',
      pinnedId: null,
      transitions: [],
      favorites: [],
      now,
      ...overrides,
    });

  it('exports a ten second event hold', () => {
    expect(TICKER_EVENT_HOLD_MS).toBe(10_000);
  });

  it('keeps a pin above manual navigation and fresh events', () => {
    expect(
      select({ pinnedId: 'c', currentId: 'a', manualLockUntil: now + 5_000, transitions: [transition({})] }),
    ).toEqual({ matchId: 'c', reason: 'pinned', activeTransition: null });
  });

  it('falls through a pin that is no longer in the ordered list', () => {
    expect(select({ pinnedId: 'gone', transitions: [transition({})] }).matchId).toBe('b');
  });

  it('never fights manual navigation during the lock', () => {
    const result = select({ currentId: 'a', manualLockUntil: now + 5_000, transitions: [transition({})] });
    expect(result).toEqual({ matchId: 'a', reason: 'manual', activeTransition: null });
  });

  it('holds a fresh goal on screen', () => {
    const goal = transition({ kind: 'goal' });
    expect(select({ transitions: [goal] })).toEqual({
      matchId: 'b',
      reason: 'event-hold',
      activeTransition: goal,
    });
  });

  it('holds a fresh red card on screen', () => {
    const red = transition({ kind: 'red-card', side: 'away' });
    expect(select({ transitions: [red] })).toMatchObject({ matchId: 'b', reason: 'event-hold' });
  });

  it.each(['own-goal', 'penalty-scored', 'goal-disallowed', 'second-yellow-card', 'shootout'] as const)(
    'holds a fresh %s on screen',
    (kind) => {
      expect(select({ transitions: [transition({ kind })] })).toMatchObject({
        matchId: 'b',
        reason: 'event-hold',
      });
    },
  );

  it('prefers a followed club event over a newer non-followed event', () => {
    const followedGoal = transition({ id: 'followed', seq: 1, matchId: 'a' });
    const newerOther = transition({ id: 'newer', seq: 9, matchId: 'b' });
    const result = select({
      favorites: [ordered[0].home.id],
      transitions: [newerOther, followedGoal],
    });
    expect(result).toMatchObject({ matchId: 'a', reason: 'event-hold' });
    expect(result.activeTransition?.id).toBe('followed');
  });

  it('prefers the newest event within the same followed tier', () => {
    const older = transition({ id: 'older', seq: 2, matchId: 'b' });
    const newer = transition({ id: 'newer', seq: 5, matchId: 'c' });
    expect(select({ transitions: [older, newer] }).activeTransition?.id).toBe('newer');
  });

  it('stops holding after the hold window expires and preserves the current match', () => {
    const stale = transition({ at: now - TICKER_EVENT_HOLD_MS - 1 });
    expect(select({ transitions: [stale] })).toEqual({
      matchId: 'a',
      reason: 'default',
      activeTransition: null,
    });
  });

  it('ignores low-impact, out-of-order, future and off-strip transitions', () => {
    const result = select({
      transitions: [
        transition({ id: 'var', kind: 'var-decision' }),
        transition({ id: 'off-strip', matchId: 'gone', seq: 8 }),
        transition({ id: 'future', at: now + 1_000, seq: 9 }),
      ],
    });
    expect(result).toEqual({ matchId: 'a', reason: 'default', activeTransition: null });
  });

  it('falls back to the first ordered match when the current match is gone', () => {
    expect(select({ currentId: 'gone' })).toEqual({ matchId: 'a', reason: 'default', activeTransition: null });
    expect(select({ currentId: null, favorites: [ordered[0].home.id] })).toMatchObject({
      matchId: 'a',
      reason: 'followed-live',
    });
  });

  it('returns no match for an empty strip', () => {
    expect(select({ ordered: [], currentId: null })).toEqual({
      matchId: null,
      reason: 'default',
      activeTransition: null,
    });
  });
});

it('never throws on a malformed transition side', () => {
  const live = mockSnapshot.matches[0];
  const bad = {
    id: 'bad-1',
    seq: 1,
    matchId: live.id,
    kind: 'goal',
    side: 'middle',
    teamId: live.home.id,
    label: 'Goal',
    at: Date.now(),
    source: 'scoreboard',
  } as unknown as LiveTransition;
  const also = { ...bad, id: 'bad-2', seq: 2, side: 'home' } as LiveTransition;
  expect(() =>
    selectLiveTickerMatch({
      ordered: [live],
      currentId: null,
      pinnedId: null,
      transitions: [bad, also],
      favorites: [],
      now: Date.now(),
    }),
  ).not.toThrow();
});

it('tickerMatches collapses duplicate ids to one row', () => {
  const live = mockSnapshot.matches[0];
  const dup = { ...live };
  const out = tickerMatches([live, dup], [], Date.now());
  expect(out.filter((m) => m.id === live.id)).toHaveLength(1);
});
