import { expect, it } from 'vitest';
import { tickerMatches } from './ticker';
import { mockSnapshot } from './test-fixtures/fixtures';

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
