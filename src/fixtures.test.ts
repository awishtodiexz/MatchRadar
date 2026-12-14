import { describe, expect, it } from 'vitest';
import { groupFixtures, groupKickoffClusters, isInProgress, isLive } from './fixtures';
import { mockMatches } from './test-fixtures/fixtures';
import { inZone, withOffsetSpelling } from './test-fixtures/clock';
import type { Match } from './types';

const fixture = (id: string, day: number, hour: number, favorite = false): Match => ({
  ...mockMatches[2],
  id,
  status: 'scheduled',
  home: { id: favorite ? 'followed' : id, name: id, short: id },
  away: { id: 'away', name: 'Away', short: 'AWY' },
  kickoff: new Date(2026, 9, day, hour).toISOString(),
});
describe('local fixture dates', () => {
  it('labels unconfirmed cached live scores explicitly without changing their match status', () => {
    const saved = { ...fixture('live', 28, 12), status: 'live' as const, scoreStale: true };
    expect(groupFixtures([saved], [])[0].label).toBe('SAVED LIVE SCORES');
    expect(groupFixtures([saved, { ...saved, id: 'fresh', scoreStale: false }], [])[0].label).toBe(
      'LIVE NOW · SOME SAVED',
    );
  });
  it('separates suspended games from live ones instead of calling them live', () => {
    const suspended = { ...fixture('suspended', 27, 20), status: 'suspended' as const, detail: 'Suspended' };
    const groups = groupFixtures([fixture('later', 30, 12), suspended], [], new Date(2026, 9, 28));
    expect(groups[0]).toMatchObject({ key: 'suspended', label: 'SUSPENDED' });
    expect(groupFixtures([{ ...suspended, scoreStale: true }], [], new Date(2026, 9, 28))[0].label).toBe(
      'SUSPENDED · SAVED SCORES',
    );
    expect(groups[0].matches.map((m) => m.id)).toEqual(['suspended']);
    // A game being played still leads an earlier-kickoff suspended one, in its own live group.
    const live = { ...fixture('live', 28, 12), status: 'live' as const };
    const mixed = groupFixtures([suspended, live], [], new Date(2026, 9, 28));
    expect(mixed.map((group) => [group.key, group.label, group.matches.map((m) => m.id)])).toEqual([
      ['live', 'LIVE NOW', ['live']],
      ['suspended', 'SUSPENDED', ['suspended']],
    ]);
    expect(isLive(suspended)).toBe(false);
    expect(isInProgress(suspended)).toBe(true);
  });
  it('keeps earlier dates ahead of later followed fixtures and sorts each day', () => {
    const groups = groupFixtures(
      [fixture('later', 31, 14, true), fixture('evening', 30, 20), fixture('morning', 30, 9)],
      ['followed'],
      new Date(2026, 9, 28),
    );
    expect(groups).toHaveLength(2);
    expect(groups[0].matches.map((m) => m.id)).toEqual(['morning', 'evening']);
    expect(groups[1].matches[0].id).toBe('later');
  });
  it('preserves chronological order within the same day and keeps live matches first', () => {
    const live = { ...fixture('live', 28, 12), status: 'live' as const };
    const groups = groupFixtures(
      [fixture('early', 29, 9), fixture('followed', 29, 20, true), live],
      ['followed'],
      new Date(2026, 9, 28),
    );
    expect(groups[0].label).toBe('LIVE NOW');
    expect(groups[1].label).toMatch(/^Tomorrow, /);
    expect(groups[1].matches.map((m) => m.id)).toEqual(['early', 'followed']);
  });
  it('handles local midnight and month boundaries', () => {
    const groups = groupFixtures(
      [fixture('tomorrow', 32, 0), fixture('today', 31, 23)],
      [],
      new Date(2026, 9, 31, 23, 59),
    );
    expect(groups.map((g) => g.label)).toEqual(['Today, Oct 31', 'Tomorrow, Nov 1']);
  });
  it('keeps a fixture with a damaged kickoff visible instead of throwing', () => {
    const broken: Match = { ...fixture('broken', 29, 12), kickoff: 'not-a-date' };
    const groups = groupFixtures([broken, fixture('good', 29, 15)], [], new Date(2026, 9, 28, 12));
    expect(groups.map((g) => g.label)).toEqual(['Tomorrow, Oct 29', 'DATE UNAVAILABLE']);
    expect(groups[1].matches.map((m) => m.id)).toEqual(['broken']);
  });
  it('orders results newest first, including within a day, with unknown dates last', () => {
    const matches = [
      fixture('early', 29, 9, true),
      fixture('old', 28, 20),
      fixture('late', 29, 20),
      { ...fixture('unknown', 29, 12), kickoff: 'invalid' },
    ];
    const groups = groupFixtures(matches, ['followed'], new Date(2026, 9, 30), 'results');
    expect(groups.map((group) => group.matches.map((match) => match.id))).toEqual([
      ['late', 'early'],
      ['old'],
      ['unknown'],
    ]);
  });
  it('keeps later upcoming fixtures ahead of previous results in the combined ledger', () => {
    const completed = { ...fixture('completed', 27, 20), status: 'fulltime' as const };
    const groups = groupFixtures([completed, fixture('future', 30, 18)], [], new Date(2026, 9, 28, 12));
    expect(groups[0].matches.map((match) => match.id)).toEqual(['future']);
    expect(groups[0].key).not.toMatch(/^completed-/);
    expect(groups[1].matches.map((match) => match.id)).toEqual(['completed']);
    expect(groups[1].key).toMatch(/^completed-/);
    expect(groups[1].label).toBe('Yesterday, Oct 27');
  });
  it('clusters identical upcoming kickoffs once and orders them by competition, then home club', () => {
    const first = new Date(2026, 9, 29, 21, 30).toISOString();
    const second = new Date(2026, 9, 29, 22, 15).toISOString();
    const groups = groupFixtures(
      [
        { ...fixture('zz-late-one', 29, 22), kickoff: second },
        { ...fixture('zz-early-one', 29, 21), kickoff: first, league: 'premierLeague' },
        { ...fixture('aa-late-two', 29, 22), kickoff: second },
        { ...fixture('aa-early-two', 29, 21), kickoff: first, league: 'serieA' },
      ],
      [],
      new Date(2026, 9, 29, 9),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].matches.map((match) => match.id)).toEqual([
      'zz-early-one',
      'aa-early-two',
      'aa-late-two',
      'zz-late-one',
    ]);
    expect(groups[0].kickoffClusters.map((cluster) => cluster.matches.map((match) => match.id))).toEqual([
      ['zz-early-one', 'aa-early-two'],
      ['aa-late-two', 'zz-late-one'],
    ]);
    expect(groups[0].kickoffClusters.map((cluster) => cluster.kickoff)).toEqual([first, second]);
  });
  it('treats playing, halftime and suspended matches as in progress', () => {
    for (const status of ['live', 'halftime', 'suspended'] as const) {
      expect(isInProgress({ ...fixture(status, 28, 12), status })).toBe(true);
    }
    expect(isInProgress(fixture('scheduled', 28, 12))).toBe(false);
  });
});

describe('kick-off offsets and local midnight', () => {
  it('keeps every offset spelling of one kick-off in a single day group', () => {
    const instant = new Date(2026, 5, 16, 0, 30);
    const now = new Date(2026, 5, 15, 22, 0);
    const spellings = [instant.toISOString(), withOffsetSpelling(instant, 120), withOffsetSpelling(instant, -300)];
    const groups = groupFixtures(
      spellings.map((kickoff, index) => ({ ...fixture(`offset-${index}`, 16, 0), kickoff })),
      [],
      now,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toMatch(/^Tomorrow, /);
    expect(groups[0].kickoffClusters).toHaveLength(1);
    expect(groupKickoffClusters(groups[0].matches)[0].matches).toHaveLength(3);
  });
  it('moves a kick-off from Tomorrow to Today at the first instant of its local day', () => {
    const match = { ...fixture('late', 16, 0), kickoff: new Date(2026, 5, 16, 0, 5).toISOString() };
    const [beforeMidnight] = groupFixtures([match], [], new Date(2026, 5, 15, 23, 59, 59));
    const [afterMidnight] = groupFixtures([match], [], new Date(2026, 5, 16, 0, 0, 1));
    expect(beforeMidnight.label).toMatch(/^Tomorrow, /);
    expect(afterMidnight.label).toMatch(/^Today, /);
    // Only the clock moved: the fixture keeps the day key of its own kick-off.
    expect(afterMidnight.key).toBe(beforeMidnight.key);
  });
  // A fall-back day lasts 25 hours, so a kick-off later that same local day is
  // more than 24 hours away. It still belongs to the "Today" group.
  it('keeps a kick-off on a 25-hour fall-back day under that same local day', async () => {
    await inZone('Europe/Bucharest', async () => {
      const { groupFixtures: group } = await import('./fixtures');
      const { countdownLabel } = await import('./countdown');
      const now = new Date(2026, 9, 25, 0, 10);
      const kickoff = new Date(2026, 9, 25, 23, 45);
      const [today] = group([{ ...fixture('late', 25, 0), kickoff: kickoff.toISOString() }], [], now);
      expect(today.label).toBe('Today, Oct 25');
      expect(kickoff.getTime() - now.getTime()).toBe(24 * 3_600_000 + 35 * 60_000);
      expect(countdownLabel(kickoff.toISOString(), now)).toBe('Starts in 24h 35m');
    });
  });
  it('keeps a kick-off on a 23-hour spring-forward day under that same local day', async () => {
    await inZone('Europe/Bucharest', async () => {
      const { groupFixtures: group } = await import('./fixtures');
      const now = new Date(2026, 2, 29, 0, 10);
      const kickoff = new Date(2026, 2, 29, 23, 45);
      const [today] = group([{ ...fixture('late', 29, 0), kickoff: kickoff.toISOString() }], [], now);
      expect(today.label).toBe('Today, Mar 29');
    });
  });
});
