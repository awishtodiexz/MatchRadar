import { describe, expect, it } from 'vitest';
import {
  competitionStatus,
  failureDetail,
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
    expect(updateStatus({ ...limited, refreshing: true }, 'premierLeague', now)).toEqual({ label: 'Updating…' });
  });
  it('keeps ordinary success, loading and empty startup distinguishable', () => {
    expect(updateStatus({ ...mockSnapshot, updatedAt: 'checked' })).toEqual({
      label: 'Updated',
      timestamp: 'checked',
    });
    expect(updateStatus({ ...mockSnapshot, refreshing: true })).toEqual({ label: 'Updating…' });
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
    expect(status(failing('esp.1')).label).toBe('Live scores saved');
    expect(status({ ...snapshot, matches: [{ ...spain, scoreStale: true }] }).label).toBe('Live scores saved');
  });
  it('falls back to the general status when no live match is shown', () => {
    expect(liveScoreStatus(snapshot, [])).toBeNull();
    expect(updateStatus(snapshot, 'all', now).label).toBe('Updated');
  });
});
