import { describe, expect, it } from 'vitest';
import {
  competitionStatus,
  failureDetail,
  failureSummary,
  footerStatus,
  LIVE_SCORE_STALE_MS,
  liveScoreStatus,
  resultsFailureDetail,
  resultsStatus,
  updateStatus,
} from './freshness';
import { mockSnapshot } from './test-fixtures/fixtures';

describe('independent source freshness', () => {
  it('does not label a fixture-only success as a fresh scoreboard', () => {
    expect(
      updateStatus({
        ...mockSnapshot,
        partial: true,
        error: 'Scores failed',
        scoreError: 'HTTP 500',
        updatedAt: 'old scores',
        fixtureUpdatedAt: 'new fixtures',
      }),
    ).toEqual({ label: 'Partial update · showing saved', timestamp: 'old scores' });
    expect(
      updateStatus({
        ...mockSnapshot,
        partial: true,
        error: 'Scores failed',
        scoreError: 'HTTP 500',
        updatedAt: null,
        fixtureUpdatedAt: 'new fixtures',
      }),
    ).toEqual({ label: 'Partial update · showing saved', timestamp: 'new fixtures' });
    expect(
      updateStatus({
        ...mockSnapshot,
        partial: true,
        error: 'Partial month and failed scores',
        updatedAt: null,
        fixtureUpdatedAt: null,
      }),
    ).toEqual({ label: 'Partial update · showing saved', timestamp: null });
  });
  it('shows valid scores with a fixture error, or a complete failure without a false success time', () => {
    expect(
      updateStatus({
        ...mockSnapshot,
        partial: true,
        error: 'Fixtures failed',
        fixtureError: 'HTTP 500',
        updatedAt: 'new scores',
      }),
    ).toEqual({ label: 'Partial update · showing saved', timestamp: 'new scores' });
    expect(
      updateStatus({
        ...mockSnapshot,
        partial: false,
        error: 'Both failed',
        scoreError: 'HTTP 500',
        updatedAt: 'old scores',
      }),
    ).toEqual({ label: 'Scores unavailable · saved', timestamp: 'old scores' });
  });
  it('reports an active ESPN rate limit with its retry time, then reverts when it passes', () => {
    const now = Date.parse('2026-11-12T12:00:00Z');
    const limited = { ...mockSnapshot, updatedAt: 'old scores', rateLimitedUntil: '2026-11-12T12:10:00Z' };
    expect(updateStatus(limited, 'premierLeague', now)).toEqual({
      label: 'Paused until',
      timestamp: '2026-11-12T12:10:00Z',
    });
    expect(updateStatus(limited, 'premierLeague', Date.parse('2026-11-12T12:11:00Z')).label).not.toContain('Paused');
    expect(updateStatus({ ...limited, refreshing: true }, 'premierLeague', now)).toEqual({
      label: 'Updating…',
      timestamp: 'old scores',
    });
  });
  it('keeps ordinary success, loading and empty startup distinguishable', () => {
    expect(updateStatus({ ...mockSnapshot, updatedAt: 'checked' })).toEqual({
      label: 'Updated',
      timestamp: 'checked',
    });
    expect(updateStatus({ ...mockSnapshot, refreshing: true })).toEqual({
      label: 'Updating…',
      timestamp: mockSnapshot.updatedAt,
    });
    expect(updateStatus(null)).toEqual({ label: 'Connecting…' });
  });
  it('reports a failed refresh as saved data instead of a fresh check', () => {
    const saved = { ...mockSnapshot, updatedAt: 'saved scores', fixtureUpdatedAt: 'saved fixtures' };
    expect(updateStatus(saved, 'premierLeague', Date.now(), true)).toEqual({
      label: 'Refresh failed · showing saved',
      timestamp: 'saved scores',
    });
    expect(updateStatus({ ...saved, updatedAt: null }, 'premierLeague', Date.now(), true)).toEqual({
      label: 'Refresh failed · showing saved',
      timestamp: 'saved fixtures',
    });
    expect(
      updateStatus({ ...saved, updatedAt: null, fixtureUpdatedAt: null }, 'premierLeague', Date.now(), true),
    ).toEqual({ label: 'Refresh failed', timestamp: null });
    expect(updateStatus(saved).label).toBe('Updated');
  });
  it('calls a one-competition outage partial and an all-competition outage total', () => {
    const checked = '2026-11-14T10:00:00Z';
    const oneFailed = {
      ...mockSnapshot,
      leagueStatus: {
        'eng.1': { updatedAt: checked, fixtureUpdatedAt: checked },
        'uefa.champions': { updatedAt: null, fixtureUpdatedAt: null, fixtureError: 'HTTP 500', scoreError: 'HTTP 500' },
      },
    };
    expect(competitionStatus(oneFailed, 'both').partial).toBe(true);
    expect(updateStatus(oneFailed, 'both').label).toBe('Partial update · showing saved');
    expect(failureDetail(oneFailed, 'both')).toBe('Champions League fixtures and scores unavailable');
    expect(failureDetail(oneFailed, 'premierLeague')).toBeNull();

    const allFailed = {
      ...mockSnapshot,
      leagueStatus: {
        'eng.1': { updatedAt: checked, fixtureUpdatedAt: checked, fixtureError: 'HTTP 500', scoreError: 'HTTP 500' },
        'uefa.champions': {
          updatedAt: checked,
          fixtureUpdatedAt: checked,
          fixtureError: 'HTTP 500',
          scoreError: 'HTTP 500',
        },
      },
    };
    expect(competitionStatus(allFailed, 'both').partial).toBe(false);
    expect(updateStatus(allFailed, 'both')).toEqual({
      label: 'Scores unavailable · saved',
      timestamp: checked,
    });
    expect(failureDetail(allFailed, 'both')).toBe(
      'Premier League fixtures and scores, Champions League fixtures and scores unavailable',
    );
    const threeFailed = {
      ...mockSnapshot,
      leagueStatus: {
        ...allFailed.leagueStatus,
        'esp.1': { updatedAt: checked, fixtureUpdatedAt: checked, scoreError: 'HTTP 500' },
      },
    };
    expect(failureSummary(threeFailed, 'all')).toBe('3 competitions unavailable');
    expect(failureSummary(oneFailed, 'both')).toBe('Champions League fixtures and scores unavailable');

    const mixedSourceFailures = {
      ...mockSnapshot,
      leagueStatus: {
        'eng.1': { updatedAt: checked, fixtureUpdatedAt: null, fixtureError: 'HTTP 500' },
        'uefa.champions': { updatedAt: null, fixtureUpdatedAt: checked, scoreError: 'HTTP 500' },
      },
    };
    expect(competitionStatus(mixedSourceFailures, 'both').partial).toBe(true);
    expect(updateStatus(mixedSourceFailures, 'both').label).toBe('Partial update · showing saved');
  });
  it('names the competition whose results failed', () => {
    const results = {
      leagues: {
        'eng.1': { updatedAt: '2026-11-14T10:00:00Z' },
        'uefa.champions': { updatedAt: null, error: 'HTTP 500' },
      },
    };
    expect(resultsFailureDetail(results, 'both')).toBe('Champions League results unavailable');
    expect(resultsFailureDetail(results, 'premierLeague')).toBeNull();
    expect(resultsFailureDetail({}, 'both')).toBeNull();
  });
  it('never claims a checked timestamp when only one selected competition reported', () => {
    const snapshot = {
      ...mockSnapshot,
      leagueStatus: { 'eng.1': { updatedAt: '2026-11-06T10:00:00Z', fixtureUpdatedAt: '2026-11-05T10:00:00Z' } },
    };
    const both = competitionStatus(snapshot, 'both');
    expect(both.updatedAt).toBeNull();
    expect(both.fixtureUpdatedAt).toBeNull();
    expect(both.error).toBeNull();
    // The Premier League alone is still reported accurately.
    expect(competitionStatus(snapshot, 'premierLeague').updatedAt).toBe('2026-11-06T10:00:00Z');
    expect(updateStatus(snapshot, 'both').label).toBe('Connecting…');
  });
});

it('requires every selected league to have a valid source timestamp', () => {
  const checked = '2026-11-14T10:00:00Z';
  for (const missing of [null, undefined, 'invalid']) {
    const snapshot = {
      ...mockSnapshot,
      leagueStatus: {
        'eng.1': { updatedAt: checked, fixtureUpdatedAt: checked },
        'uefa.champions': { updatedAt: missing, fixtureUpdatedAt: missing },
      },
    };
    expect(competitionStatus(snapshot, 'both').updatedAt).toBeNull();
    expect(competitionStatus(snapshot, 'both').fixtureUpdatedAt).toBeNull();
    expect(
      resultsStatus({ leagues: { 'eng.1': { updatedAt: checked }, 'uefa.champions': { updatedAt: missing } } }, 'both')
        .updatedAt,
    ).toBeNull();
  }
  expect(
    resultsStatus(
      { leagues: { 'eng.1': { updatedAt: checked }, 'uefa.champions': { updatedAt: '2026-11-14T09:00:00Z' } } },
      'both',
    ).updatedAt,
  ).toBe('2026-11-14T09:00:00Z');
});

describe('live score freshness', () => {
  const now = Date.parse('2026-12-06T16:25:00Z');
  const live = (id: string, league: 'laLiga' | 'ligue1', scoreUpdatedAt: string) => ({
    ...mockSnapshot.matches[0],
    id,
    league,
    status: 'live' as const,
    scoreStale: false,
    scoreUpdatedAt,
  });
  const spain = live('spain', 'laLiga', '2026-12-06T16:24:23Z');
  const france = live('france', 'ligue1', '2026-12-06T16:24:24Z');
  const idle = '2026-12-06T16:15:18Z';
  const snapshot = {
    ...mockSnapshot,
    matches: [spain, france],
    leagueStatus: {
      'eng.1': { updatedAt: idle, fixtureUpdatedAt: idle },
      'uefa.champions': { updatedAt: idle, fixtureUpdatedAt: idle },
      'esp.1': { updatedAt: spain.scoreUpdatedAt, fixtureUpdatedAt: idle },
      'ger.1': { updatedAt: idle, fixtureUpdatedAt: idle },
      'ita.1': { updatedAt: idle, fixtureUpdatedAt: idle },
      'fra.1': { updatedAt: france.scoreUpdatedAt, fixtureUpdatedAt: idle },
    },
  };
  const status = (state = snapshot) => updateStatus(state, 'all', now, false, liveScoreStatus(state, state.matches));

  it('ignores leagues without a live match', () => {
    expect(competitionStatus(snapshot, 'all').updatedAt).toBe(idle);
    expect(status()).toEqual({ label: 'Live scores updated', timestamp: spain.scoreUpdatedAt });
  });
  it('does not claim all live scores were checked when one has no timestamp', () => {
    const missing = { ...france, id: 'missing', league: 'laLiga' as const, scoreUpdatedAt: null };
    const withoutSpainStatus = {
      ...snapshot,
      leagueStatus: { ...snapshot.leagueStatus, 'esp.1': { updatedAt: null, fixtureUpdatedAt: null } },
    };
    const liveStatus = liveScoreStatus(withoutSpainStatus, [spain, missing]);
    expect(liveStatus?.updatedAt).toBeNull();
    expect(updateStatus(withoutSpainStatus, 'all', now, false, liveStatus).label).toBe('Checking live scores…');
    expect(liveScoreStatus(withoutSpainStatus, [missing])?.updatedAt).toBeNull();
  });
  it('never marks a future score or an old section as fresh', () => {
    const future = new Date(now + 3600000).toISOString();
    const live = { updatedAt: future, error: null, stale: false };
    expect(footerStatus(snapshot, 'all', now, false, live)).toMatchObject({ state: 'stale', ageMs: null });
    expect(footerStatus({ ...mockSnapshot, updatedAt: future }, 'premierLeague', now)).toMatchObject({
      state: 'stale',
      ageMs: null,
    });
    expect(
      footerStatus(snapshot, 'all', now, false, liveScoreStatus(snapshot, [spain]), {
        section: { name: 'Standings', updatedAt: new Date(now - 3600000).toISOString() },
      }).state,
    ).toBe('stale');
  });
  it('reports the oldest live score on screen', () => {
    const lagging = '2026-12-06T16:20:00Z';
    expect(status({ ...snapshot, matches: [spain, { ...france, scoreUpdatedAt: lagging }] }).timestamp).toBe(lagging);
  });
  it('calls scores saved only when a league in play failed', () => {
    const failing = (slug: 'esp.1' | 'ita.1') => ({
      ...snapshot,
      leagueStatus: { ...snapshot.leagueStatus, [slug]: { updatedAt: idle, scoreError: 'HTTP 500' } },
    });
    expect(status(failing('ita.1')).label).toBe('Live scores updated');
    expect(status(failing('esp.1')).label).toBe('Live scores saved · update failed');
    expect(status({ ...snapshot, matches: [{ ...spain, scoreStale: true }] }).label).toBe('Live scores saved');
  });
  it('falls back to the general status when no live match is shown', () => {
    expect(liveScoreStatus(snapshot, [])).toBeNull();
    expect(updateStatus(snapshot, 'all', now).label).toBe('Updated');
  });
  it('stops claiming live scores are updated once the oldest confirmation ages out', () => {
    const aged = {
      ...snapshot,
      matches: [{ ...spain, scoreUpdatedAt: new Date(now - LIVE_SCORE_STALE_MS - 1000).toISOString() }],
    };
    expect(status(aged).label).toBe('Live scores saved');
    expect(status(aged).timestamp).toBe(aged.matches[0].scoreUpdatedAt);
    // A failed refresh on aged live scores says saved, never freshly updated.
    expect(updateStatus(aged, 'all', now, true, liveScoreStatus(aged, aged.matches)).label).toBe('Live scores saved');
  });
});

describe('footerStatus (structured helper for App.tsx)', () => {
  const now = Date.parse('2026-12-06T16:25:00Z');
  const at = (msAgo: number) => new Date(now - msAgo).toISOString();

  it('distinguishes initial loading from a dead feed', () => {
    expect(footerStatus(null, 'premierLeague', now, false, null, { loading: true })).toMatchObject({
      state: 'loading',
      tone: 'neutral',
      label: 'Connecting…',
      timestamp: null,
    });
    expect(footerStatus(null, 'premierLeague', now, false, null, { feedUnavailable: true })).toMatchObject({
      state: 'offline',
      tone: 'error',
      label: 'Matches unavailable',
      detail: 'Feed unavailable',
      timestamp: null,
    });
  });

  it('preserves the last successful timestamp while refreshing, and never while paused', () => {
    const saved = { ...mockSnapshot, updatedAt: at(60_000) };
    expect(footerStatus({ ...saved, refreshing: true }, 'premierLeague', now)).toMatchObject({
      state: 'refreshing',
      tone: 'neutral',
      label: 'Updating…',
      timestamp: saved.updatedAt,
    });
    const limited = footerStatus(
      { ...saved, rateLimitedUntil: new Date(now + 10 * 60_000).toISOString() },
      'premierLeague',
      now,
    );
    expect(limited).toMatchObject({
      state: 'error',
      tone: 'stale',
      label: 'Paused until',
      detail: 'Feed paused',
      timestamp: saved.updatedAt,
      retryInMs: 10 * 60_000,
    });
    expect(limited.retryAfter).toBe(new Date(now + 10 * 60_000).toISOString());
  });

  it('never claims just-now on a failed refresh: the old timestamp and failure state win', () => {
    const saved = { ...mockSnapshot, updatedAt: at(2 * 60_000), fixtureUpdatedAt: at(2 * 60_000) };
    expect(footerStatus(saved, 'premierLeague', now, true)).toMatchObject({
      state: 'error',
      tone: 'stale',
      label: 'Refresh failed · showing saved',
      timestamp: saved.updatedAt,
    });
    expect(
      footerStatus({ ...saved, updatedAt: null, fixtureUpdatedAt: null }, 'premierLeague', now, true),
    ).toMatchObject({
      state: 'error',
      tone: 'error',
      label: 'Refresh failed',
      timestamp: null,
    });
    // And updateStatus agrees: a failed refresh cannot produce "Updated".
    expect(updateStatus(saved, 'premierLeague', now, true).label).not.toBe('Updated');
  });

  it('classifies success by age: fresh, then stale past the window', () => {
    const fresh = footerStatus({ ...mockSnapshot, updatedAt: at(60_000) }, 'premierLeague', now);
    expect(fresh).toMatchObject({ state: 'fresh', tone: 'fresh', label: 'Updated', detail: 'Up to date' });
    expect(fresh.ageMs).toBe(60_000);
    expect(footerStatus({ ...mockSnapshot, updatedAt: at(10 * 60_000) }, 'premierLeague', now)).toMatchObject({
      state: 'fresh',
      detail: 'Cached data',
    });
    expect(footerStatus({ ...mockSnapshot, updatedAt: at(2 * 60 * 60_000) }, 'premierLeague', now)).toMatchObject({
      state: 'stale',
      tone: 'stale',
      label: 'Updated',
      detail: 'Saved data',
    });
    // A wider section window (e.g. fixtures at six hours) keeps the same data fresh.
    expect(
      footerStatus({ ...mockSnapshot, updatedAt: at(2 * 60 * 60_000) }, 'premierLeague', now, false, null, {
        freshWindowMs: 6 * 60 * 60_000,
      }),
    ).toMatchObject({ state: 'fresh', tone: 'fresh' });
    expect(
      footerStatus({ ...mockSnapshot, updatedAt: null, fixtureUpdatedAt: at(60_000) }, 'premierLeague', now),
    ).toMatchObject({ state: 'fresh', label: 'Fixtures updated' });
  });

  it('separates confirmed live, saved live and offline cached scores', () => {
    const liveMatch = { ...mockSnapshot.matches[0], status: 'live' as const, league: 'premierLeague' as const };
    const withLive = (over: Partial<typeof liveMatch>, liveOver: object, snapOver: object = {}) => {
      const snap = { ...mockSnapshot, matches: [{ ...liveMatch, ...over }], ...snapOver };
      return footerStatus(snap, 'premierLeague', now, false, {
        updatedAt: at(30_000),
        error: null,
        stale: false,
        ...liveOver,
      });
    };
    expect(withLive({}, {})).toMatchObject({ state: 'live', tone: 'live', label: 'Live scores updated' });
    expect(withLive({ scoreStale: true }, { stale: true })).toMatchObject({
      state: 'stale',
      tone: 'stale',
      label: 'Live scores saved',
    });
    expect(withLive({}, { error: 'HTTP 500' })).toMatchObject({
      state: 'offline',
      tone: 'stale',
      label: 'Live scores saved · update failed',
    });
    expect(withLive({}, { updatedAt: at(LIVE_SCORE_STALE_MS + 1000) })).toMatchObject({
      state: 'stale',
      label: 'Live scores saved',
    });
  });

  it('reports partial and total feed failures without inventing a fresh time', () => {
    const checked = at(60_000);
    const partial = footerStatus(
      {
        ...mockSnapshot,
        leagueStatus: {
          'eng.1': { updatedAt: checked, fixtureUpdatedAt: checked },
          'uefa.champions': {
            updatedAt: null,
            fixtureUpdatedAt: null,
            fixtureError: 'HTTP 500',
            scoreError: 'HTTP 500',
          },
        },
      },
      'both',
      now,
    );
    expect(partial).toMatchObject({
      state: 'stale',
      tone: 'stale',
      label: 'Partial update · showing saved',
      partial: true,
    });
    const total = footerStatus(
      { ...mockSnapshot, scoreError: 'HTTP 500', error: 'HTTP 500', updatedAt: checked },
      'premierLeague',
      now,
    );
    expect(total).toMatchObject({
      state: 'offline',
      tone: 'stale',
      label: 'Scores unavailable · saved',
      timestamp: checked,
    });
    const empty = footerStatus(
      {
        ...mockSnapshot,
        scoreError: 'HTTP 500',
        error: 'HTTP 500',
        updatedAt: null,
        fixtureUpdatedAt: null,
        matches: [],
      },
      'premierLeague',
      now,
    );
    expect(empty).toMatchObject({ state: 'error', tone: 'error', label: 'Scores unavailable', timestamp: null });
  });

  it('mirrors the section labels App renders for results and fixtures', () => {
    const opts = { freshWindowMs: 6 * 60 * 60_000 };
    expect(
      footerStatus(mockSnapshot, 'premierLeague', now, false, null, {
        ...opts,
        section: { name: 'Fixtures', updatedAt: at(60 * 60_000), tracksFeedRefresh: true },
      }),
    ).toMatchObject({ state: 'fresh', tone: 'fresh', label: 'Fixtures updated', timestamp: at(60 * 60_000) });
    expect(
      footerStatus(mockSnapshot, 'premierLeague', now, true, null, {
        ...opts,
        section: { name: 'Fixtures', updatedAt: at(60_000), tracksFeedRefresh: true },
      }),
    ).toMatchObject({ state: 'error', label: 'Refresh failed · saved fixtures', timestamp: at(60_000) });
    expect(
      footerStatus(mockSnapshot, 'premierLeague', now, false, null, {
        ...opts,
        section: { name: 'Results', error: 'HTTP 500', updatedAt: at(2 * 60 * 60_000) },
      }),
    ).toMatchObject({ state: 'offline', tone: 'stale', label: 'Saved results' });
    expect(
      footerStatus(mockSnapshot, 'premierLeague', now, false, null, {
        ...opts,
        section: { name: 'Results', error: 'HTTP 500', updatedAt: null },
      }),
    ).toMatchObject({ state: 'error', tone: 'error', label: 'Results unavailable' });
    expect(
      footerStatus(mockSnapshot, 'premierLeague', now, false, null, {
        section: { name: 'Standings', loading: true },
      }),
    ).toMatchObject({ state: 'refreshing', tone: 'neutral', label: 'Updating standings…' });
  });
});
