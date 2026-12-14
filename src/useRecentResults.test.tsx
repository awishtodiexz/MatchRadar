// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { resultsStatus } from './freshness';
import { useRecentResults } from './useRecentResults';
import { setNativeVisible } from './windowVisibility';
import type { CompetitionView } from './types';
const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke }));
afterEach(() => {
  cleanup();
  setNativeVisible(true);
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it('requests only when Results opens, retaining data after an error', async () => {
  bridge.invoke
    .mockResolvedValueOnce({ matches: [], updatedAt: '2026-10-29T00:00:00Z', error: null })
    .mockRejectedValueOnce(new Error('offline'));
  const { result, rerender } = renderHook(({ enabled }) => useRecentResults(enabled), {
    initialProps: { enabled: false },
  });
  expect(bridge.invoke).not.toHaveBeenCalled();
  rerender({ enabled: true });
  await waitFor(() => expect(result.current.data.updatedAt).toBeTruthy());
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.data.error).toBeTruthy());
  expect(resultsStatus(result.current.data).updatedAt).toBe('2026-10-29T00:00:00Z');
});
it('shows loading while a manual retry is pending', async () => {
  bridge.invoke.mockResolvedValueOnce({ matches: [], updatedAt: 'first', error: null });
  const { result } = renderHook(() => useRecentResults(true));
  await waitFor(() => expect(result.current.data.updatedAt).toBe('first'));
  let resolve!: (x: unknown) => void;
  bridge.invoke.mockImplementation(() => new Promise((r) => (resolve = r)));
  act(() => result.current.retry());
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(bridge.invoke).toHaveBeenCalledTimes(2));
  expect(bridge.invoke).toHaveBeenLastCalledWith('get_recent_results', { leagues: ['eng.1'], force: true });
  await act(async () => resolve({ matches: [], updatedAt: 'second', error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.data.updatedAt).toBe('second');
});
it('ignores results completing after the view closes', async () => {
  let resolve!: (x: unknown) => void;
  bridge.invoke.mockImplementation(() => new Promise((r) => (resolve = r)));
  const { result, rerender } = renderHook(({ enabled }) => useRecentResults(enabled), {
    initialProps: { enabled: true },
  });
  rerender({ enabled: false });
  await act(async () => resolve({ matches: [], updatedAt: 'late', error: null }));
  expect(result.current.data.updatedAt).toBeNull();
});
it('shows loading while a slow initial request is pending and resolves a genuine empty response', async () => {
  let resolve!: (x: unknown) => void;
  bridge.invoke.mockImplementation(() => new Promise((r) => (resolve = r)));
  const { result } = renderHook(() => useRecentResults(true));
  expect(result.current.loading).toBe(true);
  await act(async () => resolve({ matches: [], updatedAt: 'checked', error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.data).toEqual({ matches: [], updatedAt: 'checked', error: null });
});
it('does not allow an old response to replace a newer response after reopening', async () => {
  const requests: Array<(x: unknown) => void> = [];
  bridge.invoke.mockImplementation(() => new Promise((r) => requests.push(r)));
  const { result, rerender } = renderHook(({ enabled }) => useRecentResults(enabled), {
    initialProps: { enabled: true },
  });
  rerender({ enabled: false });
  rerender({ enabled: true });
  await act(async () => requests[1]({ matches: [], updatedAt: 'new', error: null }));
  await act(async () => requests[0]({ matches: [], updatedAt: 'old', error: null }));
  expect(result.current.data.updatedAt).toBe('new');
  expect(result.current.loading).toBe(false);
});
it('reports loading after a competition switch until the new league results settle', async () => {
  const requests: Array<(x: unknown) => void> = [];
  bridge.invoke.mockImplementation(() => new Promise((r) => requests.push(r)));
  const { result, rerender } = renderHook(({ view }) => useRecentResults(true, view), {
    initialProps: { view: 'premierLeague' as CompetitionView },
  });
  await act(async () => requests[0]({ matches: [], updatedAt: 'pl', error: null }));
  expect(result.current.loading).toBe(false);
  rerender({ view: 'championsLeague' as CompetitionView });
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(requests).toHaveLength(2));
  await act(async () => requests[1]({ matches: [], updatedAt: 'ucl', error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.data.updatedAt).toBe('ucl');
});
it('stops reporting pending after a competition request fails so the error is actionable', async () => {
  const requests: Array<{ resolve: (x: unknown) => void; reject: (e: Error) => void }> = [];
  bridge.invoke.mockImplementation(() => new Promise((resolve, reject) => requests.push({ resolve, reject })));
  const { result, rerender } = renderHook(({ view }) => useRecentResults(true, view), {
    initialProps: { view: 'premierLeague' as CompetitionView },
  });
  await act(async () => requests[0].resolve({ matches: [], updatedAt: 'pl', error: null }));
  rerender({ view: 'championsLeague' as CompetitionView });
  await act(async () => requests[1].reject(new Error('offline')));
  expect(result.current.loading).toBe(false);
  expect(result.current.data.error).toBeTruthy();
});

it('does not let a retry pressed while closed force the next open', async () => {
  bridge.invoke.mockResolvedValue({ matches: [], updatedAt: 'checked', error: null });
  const { result, rerender } = renderHook(({ enabled }) => useRecentResults(enabled), {
    initialProps: { enabled: false },
  });
  act(() => result.current.retry());
  rerender({ enabled: true });
  await waitFor(() => expect(bridge.invoke).toHaveBeenCalledTimes(1));
  expect(bridge.invoke).toHaveBeenLastCalledWith('get_recent_results', { leagues: ['eng.1'] });
});

it('ignores stale responses after a rapid competition A-B-A switch', async () => {
  const requests: Array<(x: unknown) => void> = [];
  bridge.invoke.mockImplementation(() => new Promise((r) => requests.push(r)));
  const { result, rerender } = renderHook(({ view }) => useRecentResults(true, view), {
    initialProps: { view: 'premierLeague' as CompetitionView },
  });
  await act(async () => requests[0]({ matches: [], updatedAt: 'pl-first', error: null }));
  rerender({ view: 'championsLeague' as CompetitionView });
  rerender({ view: 'premierLeague' as CompetitionView });
  await waitFor(() => expect(requests).toHaveLength(3));
  await act(async () => requests[2]({ matches: [], updatedAt: 'pl-again', error: null }));
  await act(async () => requests[1]({ matches: [], updatedAt: 'ucl-late', error: null }));
  expect(result.current.data.updatedAt).toBe('pl-again');
  expect(result.current.loading).toBe(false);
});

it('pauses results polling while the native window is hidden even when the document stays visible', async () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  bridge.invoke.mockResolvedValue({ matches: [], updatedAt: 'checked', error: null });
  renderHook(() => useRecentResults(true));
  await act(async () => {});
  expect(bridge.invoke).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(1);
  act(() => setNativeVisible(false));
  expect(vi.getTimerCount()).toBe(0);
  await act(async () => vi.advanceTimersByTimeAsync(600000));
  expect(bridge.invoke).toHaveBeenCalledTimes(1);
  act(() => setNativeVisible(true));
  await act(async () => {});
  expect(bridge.invoke).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(1);
});

it('reports loading instead of an empty result when the first load waits for a hidden window', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  setNativeVisible(false);
  let resolve!: (x: unknown) => void;
  bridge.invoke.mockImplementation(() => new Promise((r) => (resolve = r)));
  const { result } = renderHook(() => useRecentResults(true));
  await act(async () => {});
  expect(bridge.invoke).not.toHaveBeenCalled();
  expect(result.current.loading).toBe(true);
  act(() => setNativeVisible(true));
  await waitFor(() => expect(bridge.invoke).toHaveBeenCalledTimes(1));
  expect(result.current.loading).toBe(true);
  await act(async () => resolve({ matches: [], updatedAt: 'checked', error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.data.updatedAt).toBe('checked');
});

it('exposes a transport failure through the selected competition status and clears it on recovery', async () => {
  const checked = {
    matches: [],
    updatedAt: '2026-11-14T10:00:00Z',
    error: null,
    leagues: {
      'eng.1': { updatedAt: '2026-11-14T10:00:00Z', error: null },
      'uefa.champions': { updatedAt: null, error: null },
    },
  };
  bridge.invoke
    .mockResolvedValueOnce(checked)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(checked);
  const { result } = renderHook(() => useRecentResults(true));
  await waitFor(() => expect(result.current.data.updatedAt).toBeTruthy());
  act(() => result.current.retry());
  await waitFor(() => expect(resultsStatus(result.current.data).error).toBeTruthy());
  expect(resultsStatus(result.current.data, 'championsLeague').error).toBeNull();
  act(() => result.current.retry());
  await waitFor(() => expect(resultsStatus(result.current.data).error).toBeNull());
});
