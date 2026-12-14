// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTerminalSummaryStatus, summaryPollIntervalMs, useMatchSummary } from './useMatchSummary';
import type { MatchSummary } from './useMatchSummary';
import { setNativeVisible } from './windowVisibility';

const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: bridge.invoke }));

afterEach(() => {
  cleanup();
  setNativeVisible(true);
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const detail = (id: string): MatchSummary => ({
  matchId: id,
  venue: null,
  events: [],
  statistics: [],
  players: [],
  updatedAt: '2026-10-29T12:00:00Z',
  error: null,
  stale: false,
});

const NOW = Date.parse('2026-10-29T18:00:00Z');

describe('terminal summary statuses', () => {
  it.each(['postponed', 'cancelled', 'abandoned'] as const)(
    'summaryPollIntervalMs never schedules polling for %s',
    (status) => {
      expect(isTerminalSummaryStatus(status)).toBe(true);
      expect(summaryPollIntervalMs({ active: true, status: status as never, now: NOW })).toBe(Number.POSITIVE_INFINITY);
      expect(summaryPollIntervalMs({ active: false, status: status as never, now: NOW })).toBe(
        Number.POSITIVE_INFINITY,
      );
      expect(summaryPollIntervalMs({ active: true, status: status as never, consecutiveErrors: 2, now: NOW })).toBe(
        Number.POSITIVE_INFINITY,
      );
    },
  );

  it('still schedules polling for live, halftime and pre-match schedules', () => {
    expect(isTerminalSummaryStatus('live')).toBe(false);
    expect(isTerminalSummaryStatus('halftime')).toBe(false);
    expect(isTerminalSummaryStatus('scheduled')).toBe(false);
    expect(isTerminalSummaryStatus(undefined)).toBe(false);
    expect(summaryPollIntervalMs({ active: true, status: 'live', now: NOW })).toBe(15_000);
    expect(summaryPollIntervalMs({ active: true, status: 'halftime', now: NOW })).toBe(30_000);
    expect(
      summaryPollIntervalMs({ active: false, status: 'scheduled', kickoff: '2026-10-29T19:00:00Z', now: NOW }),
    ).toBe(60_000);
    expect(
      summaryPollIntervalMs({ active: false, status: 'scheduled', kickoff: '2026-10-31T19:00:00Z', now: NOW }),
    ).toBe(300_000);
    expect(summaryPollIntervalMs({ active: true, settledFinal: true, now: NOW })).toBe(Number.POSITIVE_INFINITY);
  });

  it('fetches a postponed match once on open and then stops polling', async () => {
    vi.useFakeTimers();
    bridge.invoke.mockResolvedValue(detail('1'));
    const { unmount } = renderHook(() => useMatchSummary('1', false, false, undefined, { status: 'postponed' }));
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(86_400_000));
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new Event('online')));
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('fetches a cancelled match once on open and then stops polling', async () => {
    vi.useFakeTimers();
    bridge.invoke.mockResolvedValue(detail('1'));
    const { unmount } = renderHook(() => useMatchSummary('1', true, false, undefined, { status: 'cancelled' }));
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(86_400_000));
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('resumes polling when a postponed match is rescheduled to scheduled', async () => {
    vi.useFakeTimers();
    bridge.invoke.mockResolvedValue(detail('1'));
    const { rerender, unmount } = renderHook(
      ({ status }: { status: 'postponed' | 'scheduled' }) => useMatchSummary('1', false, false, undefined, { status }),
      { initialProps: { status: 'postponed' as 'postponed' | 'scheduled' } },
    );
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(3600_000));
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    rerender({ status: 'scheduled' });
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(300_000));
    expect(bridge.invoke).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('keeps polling a live match while a terminal-status match does not', async () => {
    vi.useFakeTimers();
    bridge.invoke.mockResolvedValue(detail('1'));
    const live = renderHook(() => useMatchSummary('1', true, false, undefined, { status: 'live' }));
    await act(async () => {});
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(bridge.invoke).toHaveBeenCalledTimes(2);
    live.unmount();
  });
});
