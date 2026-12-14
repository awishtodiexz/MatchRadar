import { expect, it } from 'vitest';
import { mergeResults, matchesView } from './matchViews';
import { mockSnapshot } from './test-fixtures/fixtures';
it('filters existing Premier League data without mutating or inventing fixtures', () => {
  const m = mockSnapshot.matches;
  expect(matchesView(m, 'All', [])).toEqual(m);
  expect(matchesView(m, 'All', [], true)).toEqual([]);
  expect(matchesView(m, 'Live', []).every((m) => ['live', 'halftime', 'suspended'].includes(m.status))).toBe(true);
  expect(matchesView(m, 'Upcoming', []).every((m) => m.status === 'scheduled')).toBe(true);
  expect(matchesView(m, 'Results', []).every((m) => m.status === 'fulltime')).toBe(true);
});
it('selects the exact fixtures for each view and followed club', () => {
  const matches = mockSnapshot.matches.slice(0, 5);
  const ids = (view: Parameters<typeof matchesView>[1], favorites: string[] = [], followedOnly = false) =>
    matchesView(matches, view, favorites, followedOnly).map((m) => m.id);
  expect(ids('Live')).toEqual([matches[0].id, matches[1].id]);
  expect(ids('All', [matches[0].home.id], true)).toEqual([matches[0].id]);
  expect(ids('Upcoming')).toEqual([matches[2].id, matches[3].id]);
  expect(ids('Results')).toEqual([matches[4].id]);
  expect(ids('All')).toEqual(matches.map((m) => m.id));
});

it('lists a suspended game in the Live view, not in Upcoming or Results', () => {
  const suspended = { ...mockSnapshot.matches[0], id: 'suspended', status: 'suspended' as const };
  expect(matchesView([suspended], 'Live', []).map((m) => m.id)).toEqual(['suspended']);
  expect(matchesView([suspended], 'Upcoming', [])).toEqual([]);
  expect(matchesView([suspended], 'Results', [])).toEqual([]);
});

it('rejects future-dated duplicates in either feed, including their conflicting shootout', () => {
  const final = {
    ...mockSnapshot.matches[4],
    homeScore: 2,
    awayScore: 1,
    scoreUpdatedAt: new Date(1000).toISOString(),
  };
  const bad = {
    ...mockSnapshot.matches[0],
    id: final.id,
    homeScore: 1,
    scoreUpdatedAt: '2999-01-01T00:00:00Z',
    shootout: { home: 5, away: 4 },
  };
  expect(mergeResults([final], [bad])).toEqual([final]);
  expect(mergeResults([bad], [final])).toEqual([final]);
});

it('keeps a complete result even when a newer archive row has only one score', () => {
  const fixture = { ...mockSnapshot.matches[4], homeScore: 0, awayScore: 2 };
  const partial = { ...fixture, homeScore: null, awayScore: 3, scoreUpdatedAt: new Date(1000).toISOString() };
  expect(mergeResults([partial], [fixture])).toEqual([fixture]);
  expect(mergeResults([fixture], [partial])).toEqual([fixture]);
});

it('keeps corrected history scores unless the daily fixture was confirmed more recently', () => {
  const fixture = { ...mockSnapshot.matches[4], homeScore: 1, scoreUpdatedAt: '2026-11-08T12:00:00Z' };
  const history = { ...fixture, homeScore: 2, scoreUpdatedAt: '2026-11-08T13:00:00Z' };
  expect(mergeResults([history], [fixture])[0].homeScore).toBe(2);
  expect(mergeResults([history], [{ ...fixture, scoreUpdatedAt: '2026-11-08T14:00:00Z' }])[0].homeScore).toBe(1);
  expect(
    mergeResults([{ ...history, scoreUpdatedAt: null }], [{ ...fixture, scoreUpdatedAt: null }])[0].homeScore,
  ).toBe(2);
});

it('preserves shootout, red-card and aggregate detail the fresher score copy omitted', () => {
  const base = mockSnapshot.matches[4];
  const history = {
    ...base,
    homeScore: 1,
    awayScore: 1,
    scoreUpdatedAt: '2026-11-08T12:00:00Z',
    shootout: { home: 5, away: 4 },
    redCards: { home: 1, away: 0 },
    aggregate: '2–2',
    leg: '2nd leg',
  };
  const fresher = { ...base, homeScore: 2, awayScore: 1, scoreUpdatedAt: '2026-11-08T13:00:00Z' };
  const merged = mergeResults([history], [fresher]);
  expect(merged).toHaveLength(1);
  expect(merged[0]).toMatchObject({
    homeScore: 2,
    shootout: { home: 5, away: 4 },
    redCards: { home: 1, away: 0 },
    aggregate: '2–2',
    leg: '2nd leg',
  });
});

it('enriches an exact-timestamp tie from the fixture without overturning the history score', () => {
  const base = mockSnapshot.matches[4];
  const history = { ...base, homeScore: 2, scoreUpdatedAt: null };
  const fixture = {
    ...base,
    homeScore: 1,
    scoreUpdatedAt: null,
    shootout: { home: 4, away: 3 },
    redCards: { home: 0, away: 2 },
  };
  const merged = mergeResults([history], [fixture]);
  expect(merged).toHaveLength(1);
  expect(merged[0].homeScore).toBe(2);
  expect(merged[0].shootout).toEqual({ home: 4, away: 3 });
  expect(merged[0].redCards).toEqual({ home: 0, away: 2 });
});

it('lets a progressed status win an equal-timestamp tie instead of downgrading a result', () => {
  const base = mockSnapshot.matches[4];
  const scheduled = { ...base, status: 'scheduled' as const, homeScore: null, awayScore: null, scoreUpdatedAt: null };
  const fulltime = { ...base, status: 'fulltime' as const, homeScore: 3, awayScore: 0, scoreUpdatedAt: null };
  expect(mergeResults([scheduled], [fulltime])[0].status).toBe('fulltime');
  expect(mergeResults([fulltime], [scheduled])[0]).toMatchObject({ status: 'fulltime', homeScore: 3 });
  expect(mergeResults([scheduled, scheduled], [fulltime])).toHaveLength(1);
});

it('classifies every outcome status into exactly its home view', () => {
  const base = mockSnapshot.matches[4];
  const mk = (id: string, status: (typeof base)['status'], detail = 'FT', extra = {}) => ({
    ...base,
    id,
    status,
    detail,
    ...extra,
  });
  const matches = [
    mk('ft', 'fulltime'),
    mk('aet', 'fulltime', 'AET'),
    mk('pen', 'fulltime', 'PEN', { shootout: { home: 5, away: 4 } }),
    mk('forfeit', 'fulltime', 'Forfeit'),
    mk('live', 'live'),
    mk('half', 'halftime'),
    mk('suspended', 'suspended'),
    mk('upcoming', 'scheduled'),
    mk('postponed', 'postponed', 'Postponed'),
    mk('cancelled', 'cancelled', 'Cancelled'),
    mk('abandoned', 'cancelled', 'Abandoned'),
    mk('unknown', 'unknown', ''),
  ];
  const ids = (view: Parameters<typeof matchesView>[1]) => matchesView(matches, view, []).map((m) => m.id);
  expect(ids('Results')).toEqual(['ft', 'aet', 'pen', 'forfeit']);
  expect(ids('Live')).toEqual(['live', 'half', 'suspended']);
  expect(ids('Upcoming')).toEqual(['upcoming']);
  expect(ids('All')).toEqual(matches.map((m) => m.id));
  // All = Live + Upcoming + Results + the All-only postponed/cancelled/unknown set.
  expect(ids('All')).toHaveLength(ids('Live').length + ids('Upcoming').length + ids('Results').length + 4);
});
