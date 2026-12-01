// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { LeagueTable } from './types';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: (...args: unknown[]) => invoke(...args) }));

const { useStandings } = await import('./useStandings');

const table: LeagueTable = {
  league: 'premierLeague',
  name: 'English Premier League',
  updatedAt: '2026-11-30T12:00:00Z',
  stale: false,
  error: null,
  rows: [
    {
      team: { id: '359', name: 'Arsenal', short: 'ARS' },
      rank: 1,
      played: 12,
      wins: 9,
      draws: 2,
      losses: 1,
      goalsFor: 28,
      goalsAgainst: 9,
      goalDifference: 19,
      points: 29,
      note: null,
      zone: 'ucl',
    },
  ],
};
beforeEach(() => invoke.mockReset().mockResolvedValue(table));
afterEach(cleanup);

describe('useStandings', () => {
  it('reports loading on the first active render instead of a false failure', async () => {
    const { result } = renderHook(() => useStandings(true, 'premierLeague'));
    // The first paint must not claim the table is unavailable while the fetch runs.
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.data?.name).toBe('English Premier League'));
    expect(invoke).toHaveBeenCalledWith('get_standings', { league: 'premierLeague', force: false });
  });

  it('stays idle until the table is opened', async () => {
    const { result } = renderHook(() => useStandings(false, 'premierLeague'));
    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('surfaces a rejected fetch as an error', async () => {
    // Tauri rejects with the message string; anything else degrades to copy.
    invoke.mockImplementationOnce(() => Promise.reject('HTTP 503'));
    const first = renderHook(() => useStandings(true, 'premierLeague'));
    await waitFor(() => expect(first.result.current.error).toBe('HTTP 503'));
    first.unmount();
    invoke.mockImplementationOnce(() => Promise.reject(new Error('socket closed')));
    const second = renderHook(() => useStandings(true, 'premierLeague'));
    await waitFor(() => expect(second.result.current.error).toBe('Could not load standings.'));
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.data).toBeNull();
  });

  it('keeps a saved table while reporting its refresh error', async () => {
    invoke.mockResolvedValueOnce({ ...table, stale: true, error: 'Offline' });
    const { result } = renderHook(() => useStandings(true, 'premierLeague'));
    await waitFor(() => expect(result.current.data?.stale).toBe(true));
    expect(result.current.error).toBe('Offline');
  });

  it('forces exactly the retried fetch, then returns to the cached path', async () => {
    const { result, rerender } = renderHook(
      ({ league }: { league: 'premierLeague' | 'championsLeague' }) => useStandings(true, league),
      { initialProps: { league: 'premierLeague' } },
    );
    await waitFor(() => expect(result.current.data).toBeTruthy());
    act(() => result.current.retry());
    await waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'premierLeague', force: true }),
    );
    rerender({ league: 'championsLeague' });
    await waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'championsLeague', force: false }),
    );
  });
});
