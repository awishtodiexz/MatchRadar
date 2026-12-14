import { expect, it } from 'vitest';
import { liveCount, liveEmptyState, nextKickoffSummary, partitionHiddenLive } from './emptyState';
import { timeLabel } from './presentation';
import type { Match } from './types';

const base = { scoreError: false, savedLive: false, live: 0, followedOnly: false, view: 'Live' as const };
it('distinguishes confirmed quiet, filtered, unavailable and unconfirmed live states', () => {
  expect(liveEmptyState(base)?.title).toBe('No live matches');
  expect(liveEmptyState({ ...base, live: 1, followedOnly: true })).toMatchObject({
    title: 'No followed clubs are live',
    canShowAll: true,
  });
  expect(liveEmptyState({ ...base, scoreError: true })?.title).toBe('Live status unavailable');
  expect(liveEmptyState({ ...base, scoreError: true, followedOnly: true, live: 1 })?.title).toBe(
    'Live status unavailable',
  );
  expect(liveEmptyState({ ...base, scoreError: true, savedLive: true })?.title).toBe(
    'Live scores awaiting confirmation',
  );
  expect(liveEmptyState({ ...base, checking: true })?.title).toBe('Checking Premier League live scores');
  expect(liveEmptyState({ ...base, checking: true, both: true, competition: 'live' })?.title).toBe(
    'Checking live scores',
  );
  expect(liveEmptyState({ ...base, view: 'All' })).toBeNull();
});
it('keeps the quiet live message empty; the next kick-off rides its own label', () => {
  expect(liveEmptyState(base)?.message).toBe('');
  const kickoff = plusMinutes(NOW, 135);
  const state = liveEmptyState({ ...base, upcoming: [stub('next', 'scheduled', kickoff)], now: NOW });
  expect(state?.message).toBe('');
  expect(state?.nextKickoffLabel).toBe(`Next kick-off in 2h 15m · ${timeLabel(kickoff)}`);
  expect(
    liveEmptyState({ ...base, checking: true, upcoming: [stub('next', 'scheduled', kickoff)], now: NOW })
      ?.nextKickoffLabel,
  ).toBeNull();
});

const stub = (
  id: string,
  status: Match['status'],
  kickoff: string,
  home = 'Arsenal',
  away = 'Chelsea',
  league: Match['league'] = 'premierLeague',
): Match => ({
  id,
  league,
  home: { id: `${id}-home`, name: home, short: 'HOM' },
  away: { id: `${id}-away`, name: away, short: 'AWY' },
  kickoff,
  status,
  detail: '',
  competition: 'League',
});
const plusMinutes = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000).toISOString();
const NOW = new Date(2026, 11, 9, 17, 30);

it('summarises the next kick-off with relative time and local clock time', () => {
  const kickoff = plusMinutes(NOW, 135);
  expect(nextKickoffSummary([stub('soon', 'scheduled', kickoff)], NOW)).toMatchObject({
    kickoff,
    teams: 'Arsenal v Chelsea',
    label: `Next kick-off in 2h 15m · ${timeLabel(kickoff)}`,
  });
  expect(nextKickoffSummary([stub('soon', 'scheduled', plusMinutes(NOW, 45))], NOW)?.label).toContain(
    'Next kick-off in 45m',
  );
  expect(nextKickoffSummary([stub('soon', 'scheduled', plusMinutes(NOW, 4))], NOW)?.label).toContain(
    'Next kick-off soon',
  );
});

it('labels a tomorrow kick-off with its day instead of hiding it behind hours', () => {
  const morning = new Date(2026, 11, 9, 10, 0);
  const kickoff = new Date(2026, 11, 10, 12, 30).toISOString();
  expect(nextKickoffSummary([stub('tomorrow', 'scheduled', kickoff)], morning)?.label).toBe(
    `Next kick-off in 1d 2h · Tomorrow, ${timeLabel(kickoff)}`,
  );
});

it('picks the earliest scheduled kick-off regardless of input order and breaks ties by team name', () => {
  const early = plusMinutes(NOW, 60);
  const late = plusMinutes(NOW, 180);
  expect(
    nextKickoffSummary(
      [
        stub('late', 'scheduled', late),
        stub('early-b', 'scheduled', early, 'Chelsea', 'Liverpool'),
        stub('early-a', 'scheduled', early, 'Arsenal', 'Everton'),
      ],
      NOW,
    )?.teams,
  ).toBe('Arsenal v Everton');
});

it('ignores ineligible, malformed and stale kick-offs when computing the next kick-off', () => {
  expect(nextKickoffSummary([], NOW)).toBeNull();
  expect(
    nextKickoffSummary([{ ...stub('late', 'scheduled', plusMinutes(NOW, 2)), detail: 'Delayed' }], NOW),
  ).toBeNull();
  expect(nextKickoffSummary(null, NOW)).toBeNull();
  expect(nextKickoffSummary([stub('bad-date', 'scheduled', 'not-a-date')], NOW)).toBeNull();
  expect(nextKickoffSummary([stub('past', 'scheduled', plusMinutes(NOW, -10))], NOW)).toBeNull();
  expect(
    nextKickoffSummary(
      [
        stub('postponed', 'postponed', plusMinutes(NOW, 30)),
        stub('cancelled', 'cancelled', plusMinutes(NOW, 40)),
        stub('suspended', 'suspended', plusMinutes(NOW, 50)),
        stub('halftime', 'halftime', plusMinutes(NOW, 60)),
        stub('fulltime', 'fulltime', plusMinutes(NOW, 70)),
      ],
      NOW,
    ),
  ).toBeNull();
  expect(
    nextKickoffSummary(
      [stub('postponed', 'postponed', plusMinutes(NOW, 30)), stub('next', 'scheduled', plusMinutes(NOW, 90))],
      NOW,
    )?.kickoff,
  ).toBe(plusMinutes(NOW, 90));
});

it('reports a quiet live view with no upcoming fixtures at all', () => {
  expect(liveEmptyState({ ...base, upcoming: [], now: NOW })).toMatchObject({
    kind: 'quiet',
    title: 'No live matches',
    message: '',
    hiddenLiveCount: 0,
    recoveryLabel: null,
    nextKickoff: null,
    nextKickoffLabel: null,
  });
  expect(
    liveEmptyState({ ...base, upcoming: [stub('postponed', 'postponed', plusMinutes(NOW, 120))], now: NOW }),
  ).toMatchObject({ kind: 'quiet', nextKickoffLabel: null });
});

it('carries the next kick-off pill on a quiet view without rewriting the legacy message', () => {
  const kickoff = plusMinutes(NOW, 135);
  const state = liveEmptyState({ ...base, upcoming: [stub('next', 'scheduled', kickoff)], now: NOW });
  expect(state).toMatchObject({
    kind: 'quiet',
    title: 'No live matches',
    message: '',
    nextKickoffLabel: `Next kick-off in 2h 15m · ${timeLabel(kickoff)}`,
  });
  expect(state?.nextKickoffLabel).not.toContain('Next:');
  expect(state?.nextKickoff?.teams).toBe('Arsenal v Chelsea');
});

it('counts live, half-time and suspended matches as in progress', () => {
  expect(
    liveCount([
      stub('live', 'live', plusMinutes(NOW, -30)),
      stub('half', 'halftime', plusMinutes(NOW, -30)),
      stub('suspended', 'suspended', plusMinutes(NOW, -30)),
      stub('scheduled', 'scheduled', plusMinutes(NOW, 30)),
      stub('fulltime', 'fulltime', plusMinutes(NOW, -120)),
    ]),
  ).toBe(3);
});

it('partitions hidden live matches by the outermost filter that hides each one', () => {
  const liveInView = stub('live-1', 'live', plusMinutes(NOW, -20));
  const liveOtherLeague = stub(
    'live-2',
    'live',
    plusMinutes(NOW, -20),
    'Real Madrid',
    'Bayern Munich',
    'championsLeague',
  );
  const suspendedUnfollowed = stub('live-3', 'suspended', plusMinutes(NOW, -20));
  const halftimeSearchedOut = stub('live-4', 'halftime', plusMinutes(NOW, -20));
  expect(
    partitionHiddenLive({
      all: [liveInView, liveOtherLeague, suspendedUnfollowed, halftimeSearchedOut],
      inCompetitions: [liveInView, suspendedUnfollowed, halftimeSearchedOut],
      followed: [liveInView, halftimeSearchedOut],
      visible: [liveInView],
    }),
  ).toEqual({ byCompetition: 1, byFollowing: 1, bySearch: 1, total: 3 });
});

it('exposes followed-club hidden live matches with the legacy recovery action', () => {
  expect(liveEmptyState({ ...base, live: 2, followedOnly: true })).toMatchObject({
    kind: 'filtered',
    title: 'No followed clubs are live',
    message: '2 live matches outside Following.',
    hiddenLiveCount: 2,
    hiddenLiveReason: 'following',
    hiddenLiveMessage: '2 live matches outside Following.',
    recoveryLabel: 'Show all matches',
    recoveryAction: 'show-all',
    canShowAll: true,
  });
  expect(liveEmptyState({ ...base, live: 1, followedOnly: true })?.hiddenLiveMessage).toBe(
    '1 live match outside Following.',
  );
  expect(liveEmptyState({ ...base, hiddenLiveByFollowing: 3 })).toMatchObject({
    title: 'No followed clubs are live',
    hiddenLiveCount: 3,
    canShowAll: true,
  });
});

it('exposes live matches hidden by the competition selection even when none are followed-filtered', () => {
  expect(liveEmptyState({ ...base, hiddenLiveByCompetition: 2 })).toMatchObject({
    kind: 'filtered',
    title: 'No live matches in selected competitions',
    message: '2 live matches in other competitions.',
    hiddenLiveCount: 2,
    hiddenLiveReason: 'competition',
    recoveryLabel: 'Show all competitions',
    recoveryAction: 'show-all-competitions',
    canShowAll: true,
  });
  expect(liveEmptyState({ ...base, hiddenLiveByCompetition: 1 })?.hiddenLiveMessage).toBe(
    '1 live match in other competitions.',
  );
});

it('exposes live matches hidden by the search query with a clear-search recovery', () => {
  expect(liveEmptyState({ ...base, hiddenLiveBySearch: 1, searchQuery: 'Arsenal' })).toMatchObject({
    kind: 'filtered',
    title: 'No live matches for “Arsenal”',
    message: '1 live match outside this search.',
    hiddenLiveCount: 1,
    hiddenLiveReason: 'search',
    recoveryLabel: 'Clear search',
    recoveryAction: 'clear-search',
    canShowAll: false,
  });
  expect(liveEmptyState({ ...base, hiddenLiveBySearch: 2 })?.title).toBe('No live matches for this search');
});

it('keeps checking, saved and unavailable precedence ahead of filtered live matches', () => {
  const hidden = { hiddenLiveByCompetition: 2, hiddenLiveByFollowing: 1, hiddenLiveBySearch: 1 };
  expect(liveEmptyState({ ...base, ...hidden, checking: true })?.kind).toBe('checking');
  expect(liveEmptyState({ ...base, ...hidden, savedLive: true })?.kind).toBe('saved');
  expect(liveEmptyState({ ...base, ...hidden, scoreError: true })?.kind).toBe('unavailable');
  expect(liveEmptyState({ ...base, ...hidden, checking: true })?.nextKickoffLabel).toBeNull();
});

it('prefers search over following over competition when several filters hide live matches', () => {
  expect(
    liveEmptyState({ ...base, hiddenLiveBySearch: 1, hiddenLiveByFollowing: 2, hiddenLiveByCompetition: 3 })
      ?.hiddenLiveReason,
  ).toBe('search');
  expect(liveEmptyState({ ...base, hiddenLiveByFollowing: 2, hiddenLiveByCompetition: 3 })?.hiddenLiveReason).toBe(
    'following',
  );
  expect(liveEmptyState({ ...base, view: 'Upcoming', hiddenLiveBySearch: 1 })).toBeNull();
});

it('keeps the next kick-off pill available alongside a filtered empty state', () => {
  const kickoff = plusMinutes(NOW, 90);
  expect(
    liveEmptyState({
      ...base,
      hiddenLiveByCompetition: 1,
      upcoming: [stub('next', 'scheduled', kickoff)],
      now: NOW,
    }),
  ).toMatchObject({
    kind: 'filtered',
    nextKickoffLabel: `Next kick-off in 1h 30m · ${timeLabel(kickoff)}`,
  });
});
