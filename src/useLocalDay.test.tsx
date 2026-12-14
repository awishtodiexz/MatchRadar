// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useLocalDay } from './useLocalDay';
import { setNativeVisible } from './windowVisibility';
import { longestLocalDay, nextLocalDayStart } from './test-fixtures/clock';

afterEach(() => {
  cleanup();
  setNativeVisible(true);
  vi.useRealTimers();
});
it('advances local date at midnight with one timer and cleans it up', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 29, 23, 59, 59));
  const { result, unmount } = renderHook(useLocalDay);
  expect(result.current.getDate()).toBe(29);
  act(() => {
    vi.advanceTimersByTime(1100);
  });
  expect(result.current.getDate()).toBe(30);
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it('reconciles on native tray show/hide without a focus or visibility event', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 29, 12));
  const { result } = renderHook(useLocalDay);
  // Sleep/clock jump while hidden to the tray: document visibility and focus
  // may not fire, but the native window visibility hook does.
  vi.setSystemTime(new Date(2026, 10, 2, 12));
  act(() => setNativeVisible(false));
  act(() => setNativeVisible(true));
  expect(result.current.getDate()).toBe(2);
  expect(result.current.getMonth()).toBe(10);
  expect(vi.getTimerCount()).toBe(1);
});
it('publishes no new day object on a same-day focus reconcile', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 29, 12));
  const { result } = renderHook(useLocalDay);
  const before = result.current;
  act(() => window.dispatchEvent(new Event('focus')));
  expect(result.current).toBe(before);
  expect(vi.getTimerCount()).toBe(1);
});
it('reconciles the local date on focus after a clock change or resume', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 29, 12));
  const { result } = renderHook(useLocalDay);
  vi.setSystemTime(new Date(2026, 9, 31, 12));
  act(() => window.dispatchEvent(new Event('focus')));
  expect(result.current.getDate()).toBe(31);
  expect(vi.getTimerCount()).toBe(1);
});
// The timer is derived from midnight rather than from a fixed 24 hours, so it
// still fires at the first instant of the next local day when DST makes that
// day 25 hours long.
it('rolls over at the first instant of the next local day, including a 25-hour one', () => {
  vi.useFakeTimers();
  const { start, hours } = longestLocalDay(2026);
  expect(hours).toBeGreaterThanOrEqual(24);
  const noon = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12, 0);
  const boundary = nextLocalDayStart(noon);
  const now = new Date(boundary.getTime() - 10 * 60_000);
  vi.setSystemTime(now);
  const { result, unmount } = renderHook(useLocalDay);
  expect(result.current.getDate()).toBe(now.getDate());
  act(() => {
    vi.advanceTimersByTime(boundary.getTime() - now.getTime());
  });
  expect(result.current.getDate()).toBe(now.getDate());
  act(() => {
    vi.advanceTimersByTime(50);
  });
  expect(result.current.getDate()).toBe(boundary.getDate());
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
