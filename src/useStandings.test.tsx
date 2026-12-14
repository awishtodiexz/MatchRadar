// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { LeagueTable } from './types';
import { setNativeVisible } from './windowVisibility';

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
beforeEach(() => {
  invoke.mockReset().mockResolvedValue(table);
});
afterEach(cleanup);

describe('useStandings', () => {
  it('finishes the pending table after reopening and reconnecting', async () => {
    let finish!: (value: LeagueTable) => void;
    invoke.mockReturnValueOnce(new Promise<LeagueTable>((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook((active: boolean) => useStandings(active, 'premierLeague'), {
      initialProps: true,
    });
    rerender(false);
    rerender(true);
    act(() => window.dispatchEvent(new Event('online')));
    await act(async () => finish(table));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(false);
    expect(result.current.data?.rows[0].team.name).toBe('Arsenal');
  });

  it('refreshes after full time even when the pre-final request is pending', async () => {
    let finish!: (value: LeagueTable) => void;
    invoke.mockReturnValueOnce(new Promise<LeagueTable>((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook((live: boolean) => useStandings(true, 'premierLeague', live), {
      initialProps: true,
    });
    rerender(false);
    await act(async () => finish({ ...table, rows: [] }));
    expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'premierLeague', force: true });
    expect(result.current.data?.rows[0].points).toBe(29);
  });

  it('recovers an offline table on return even when no match is live', async () => {
    invoke.mockRejectedValueOnce('Offline');
    const { result } = renderHook(() => useStandings(true, 'premierLeague'));
    await waitFor(() => expect(result.current.error).toBe('Offline'));
    act(() => setNativeVisible(false));
    await act(async () => setNativeVisible(true));
    expect(result.current.data?.rows[0].team.name).toBe('Arsenal');
    expect(result.current.error).toBeNull();
  });

  it('updates an open table after the last live match finishes instead of reusing the pre-final table', async () => {
    const { result, rerender } = renderHook((live: boolean) => useStandings(true, 'premierLeague', live), {
      initialProps: true,
    });
    await waitFor(() => expect(result.current.data?.rows[0].points).toBe(29));
    await act(async () => rerender(false));
    expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'premierLeague', force: true });
  });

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

  it('does not let a retry pressed while inactive force the activating fetch', async () => {
    const { result, rerender } = renderHook(
      ({ active, league }: { active: boolean; league: 'premierLeague' | 'championsLeague' }) =>
        useStandings(active, league),
      { initialProps: { active: false, league: 'premierLeague' as const } },
    );
    act(() => result.current.retry());
    rerender({ active: true, league: 'premierLeague' });
    await waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'premierLeague', force: false }),
    );
  });

  it('scopes a forced retry to its league when a switch lands in the same batch', async () => {
    const { result, rerender } = renderHook(
      ({ league }: { league: 'premierLeague' | 'championsLeague' }) => useStandings(true, league),
      { initialProps: { league: 'premierLeague' as 'premierLeague' | 'championsLeague' } },
    );
    await waitFor(() => expect(result.current.data).toBeTruthy());
    const retry = result.current.retry;
    act(() => {
      retry();
      rerender({ league: 'championsLeague' });
    });
    await waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith('get_standings', { league: 'championsLeague', force: false }),
    );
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
