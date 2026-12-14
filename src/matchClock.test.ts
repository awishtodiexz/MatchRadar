// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LiveMatchClock,
  needsClockTick,
  normalizeMatchClock,
  parseMatchClock,
  reconcileLiveClock,
  resolveMatchClock,
} from './matchClock';
import type { MatchClockInput, MatchClockState } from './matchClock';
import { setNativeVisible } from './windowVisibility';

const NOW = Date.parse('2026-11-13T15:00:00.000Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const updatedAgo = (elapsedMs: number) => iso(NOW - elapsedMs);

const match = (overrides: Partial<MatchClockInput> = {}): MatchClockInput => ({
  id: 'm1',
  status: 'live',
  detail: "67'",
  kickoff: iso(NOW - 2 * 60 * MIN),
  scoreStale: false,
  scoreUpdatedAt: updatedAgo(30_000),
  shootout: null,
  ...overrides,
});

const resolve = (overrides: Partial<MatchClockInput> = {}, nowMs = NOW, allowEstimation = false) =>
  resolveMatchClock(match(overrides), nowMs, { allowEstimation });

afterEach(() => {
  cleanup();
  setNativeVisible(true);
  vi.useRealTimers();
});

describe('normalizeMatchClock', () => {
  it.each([
    ["23'", "23'"],
    ['23', "23'"],
    ["45'+2'", "45+2'"],
    ["90'+4'", "90+4'"],
    ["105'+1'", "105+1'"],
    ["120'+2'", "120+2'"],
    ['45+2', "45+2'"],
    ["45'+2'+1'", "45+2'"],
    ["90+4''", "90+4'"],
    ["45++2'", "45+2'"],
    ['HT', 'HT'],
    ['Half Time', 'HT'],
    ['ET HT', 'ET HT'],
    ['Half Time ET', 'ET HT'],
    ['ET', 'ET'],
    ['PEN', 'PEN'],
    ['Pens', 'PEN'],
    ['Shootout', 'PEN'],
    ['FT', 'FT'],
    ['Full Time', 'FT'],
    ['AET', 'AET'],
    ['After Extra Time', 'AET'],
    ['Forfeit', 'FF'],
    ['SUSP', 'SUSP'],
    ['PPD', 'PPD'],
    ['ABD', 'ABD'],
    ['Abandoned', 'ABD'],
    ['CANC', 'CANC'],
    ['Delayed', 'Delayed'],
    ['Break', 'HT'],
    ['', ''],
    [null, ''],
    [undefined, ''],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeMatchClock(input as string | null | undefined)).toBe(expected);
  });

  it('parses stoppage time once and never duplicates it', () => {
    expect(parseMatchClock("45'+2'+1'")).toEqual({ minute: 45, addedMinutes: 2, display: "45+2'" });
    expect(parseMatchClock("90+4''")).toEqual({ minute: 90, addedMinutes: 4, display: "90+4'" });
    expect(parseMatchClock("45++2'")).toEqual({ minute: 45, addedMinutes: 2, display: "45+2'" });
    expect(parseMatchClock('not a clock')).toBeNull();
  });
});

describe('phase classification', () => {
  it.each([
    [{ detail: "1'" }, 'first-half', "1'"],
    [{ detail: "23'" }, 'first-half', "23'"],
    [{ detail: "45'+2'" }, 'first-half', "45+2'"],
    [{ detail: "46'" }, 'second-half', "46'"],
    [{ detail: "67'" }, 'second-half', "67'"],
    [{ detail: "90'+6'" }, 'second-half', "90+6'"],
    [{ detail: "91'" }, 'extra-time-1', "91'"],
    [{ detail: "105'+1'" }, 'extra-time-1', "105+1'"],
    [{ detail: "106'" }, 'extra-time-2', "106'"],
    [{ detail: "120'+2'" }, 'extra-time-2', "120+2'"],
    [{ status: 'halftime', detail: 'HT' }, 'halftime', 'HT'],
    [{ detail: 'ET HT' }, 'extra-time-ht', 'ET HT'],
    [{ detail: 'Half Time ET' }, 'extra-time-ht', 'ET HT'],
    [{ detail: 'Break', period: 3 }, 'extra-time-ht', 'ET HT'],
    [{ detail: 'Break', period: 1 }, 'halftime', 'HT'],
    [{ status: 'fulltime', detail: 'FT' }, 'fulltime', 'FT'],
    [{ status: 'fulltime', detail: 'AET' }, 'fulltime', 'AET'],
    [{ status: 'fulltime', detail: 'Forfeit' }, 'fulltime', 'FF'],
    [{ status: 'suspended', detail: 'SUSP' }, 'suspended', 'SUSP'],
    [{ status: 'postponed', detail: 'PPD' }, 'postponed', 'PPD'],
    [{ status: 'cancelled', detail: 'Abandoned' }, 'abandoned', 'ABD'],
    [{ status: 'cancelled', detail: 'CANC' }, 'cancelled', 'CANC'],
    [{ status: 'scheduled', detail: '', kickoff: iso(NOW - MIN) }, 'scheduled', ''],
  ])('classifies %o as %s', (overrides, phase, display) => {
    const state = resolve(overrides as Partial<MatchClockInput>);
    expect(state.phase).toBe(phase);
    expect(state.display).toBe(display);
    expect(state.confirmedDisplay).toBe(display);
  });

  it('derives extra time from clockSeconds and period', () => {
    const state = resolve({ detail: 'ET', clockSeconds: 108 * 60 });
    expect(state.phase).toBe('extra-time-2');
    expect(state.display).toBe("108'");
    const firstHalfStoppage = resolve({ detail: "45'+2'", period: 1 });
    expect(firstHalfStoppage.phase).toBe('first-half');
    expect(firstHalfStoppage.isStoppage).toBe(true);
  });

  it('marks flags per phase', () => {
    expect(resolve({ detail: "67'" })).toMatchObject({ isLive: true, isPlaying: true, isPaused: false });
    expect(resolve({ status: 'halftime', detail: 'HT' })).toMatchObject({
      isLive: true,
      isPlaying: false,
      isPaused: true,
    });
    expect(resolve({ detail: 'ET HT' })).toMatchObject({ isLive: true, isPlaying: false, isPaused: true });
    expect(resolve({ status: 'suspended', detail: 'SUSP' })).toMatchObject({
      isLive: false,
      isPlaying: false,
      isPaused: true,
    });
    expect(resolve({ status: 'fulltime', detail: 'FT' })).toMatchObject({ isLive: false, isPlaying: false });
    expect(resolve({ detail: "67'", scoreStale: true })).toMatchObject({ isPlaying: false, isStale: true });
  });

  it('separates a live shootout from a completed PEN result', () => {
    const live = resolve({ detail: 'Pens', shootout: { home: 4, away: 3 } });
    expect(live).toMatchObject({ phase: 'penalties', display: 'PEN', isLive: true, isPlaying: false });
    expect(live.ariaLabel).toBe('Penalty shootout 4–3');
    const done = resolve({ status: 'fulltime', detail: 'PEN', shootout: { home: 4, away: 3 } });
    expect(done).toMatchObject({ phase: 'penalties', display: 'PEN', isLive: false, isPlaying: false });
    expect(done.ariaLabel).toBe('Full-time, decided on penalties 4–3');
  });

  it('classifies delayed kick-offs from detail or an overdue scheduled kickoff', () => {
    expect(resolve({ status: 'scheduled', detail: 'Delayed', kickoff: iso(NOW + MIN) })).toMatchObject({
      phase: 'delayed',
      display: 'Delayed',
      isPaused: true,
    });
    expect(resolve({ status: 'scheduled', detail: '', kickoff: iso(NOW - 6 * MIN) }).phase).toBe('delayed');
    expect(resolve({ status: 'scheduled', detail: '', kickoff: iso(NOW - 5 * MIN) }).phase).toBe('scheduled');
    expect(needsClockTick(match({ status: 'scheduled', detail: '', kickoff: iso(NOW - 6 * MIN) }), NOW)).toBe(false);
  });
});

describe('estimated clock', () => {
  it('steps +1 minute only between 60s and 120s after the confirmed update', () => {
    const at = (elapsed: number) => resolve({ scoreUpdatedAt: updatedAgo(elapsed) }, NOW, true);
    expect(at(59_999)).toMatchObject({ display: "67'", isEstimated: false });
    expect(at(60_000)).toMatchObject({ display: "68'", isEstimated: true, confirmedDisplay: "67'" });
    expect(at(120_000)).toMatchObject({ display: "68'", isEstimated: true });
    expect(at(120_001)).toMatchObject({ display: "67'", isEstimated: false });
  });

  it('labels estimates honestly and never masquerades as confirmed data', () => {
    const state = resolve({ scoreUpdatedAt: updatedAgo(90_000) }, NOW, true);
    expect(state.isEstimated).toBe(true);
    expect(state.display).toBe("68'");
    expect(state.confirmedDisplay).toBe("67'");
    expect(state.ariaLabel).toBe('68 minutes, estimated from 67 minutes');
    expect(state.tooltip).toContain("67'");
  });

  it.each([
    [{ detail: "44'" }, "45'"],
    [{ detail: "89'" }, "90'"],
    [{ detail: "104'" }, "105'"],
    [{ detail: "119'" }, "120'"],
  ])('estimates %o up to the regulation ceiling', (overrides, display) => {
    expect(resolve({ ...overrides, scoreUpdatedAt: updatedAgo(90_000) }, NOW, true)).toMatchObject({
      display,
      isEstimated: true,
    });
  });

  it.each<Partial<MatchClockInput>>([
    { detail: "45'" },
    { detail: "90'" },
    { detail: "105'" },
    { detail: "120'" },
    { detail: "45'+2'" },
    { detail: "90'+6'" },
    { status: 'halftime', detail: 'HT' },
    { detail: 'ET HT' },
    { detail: 'PEN' },
    { status: 'fulltime', detail: 'FT' },
    { status: 'suspended', detail: 'SUSP' },
    { scoreStale: true },
    { scoreUpdatedAt: null },
    { scoreUpdatedAt: 'not-a-date' },
    { scoreUpdatedAt: updatedAgo(-30_000) },
  ])('never estimates %o', (overrides) => {
    const state = resolve(overrides, NOW, true);
    expect(state.isEstimated).toBe(false);
    expect(state.display).toBe(state.confirmedDisplay);
  });

  it('is stale-honest: saved aria and tooltip, confirmed minute only', () => {
    const state = resolve({ scoreStale: true }, NOW, true);
    expect(state).toMatchObject({ display: "67'", isEstimated: false, isStale: true });
    expect(state.ariaLabel).toBe('Saved score, 67 minutes');
    expect(state.tooltip).toContain('Saved score');
  });

  it('describes stoppage time and halftime to assistive tech', () => {
    expect(resolve({ detail: "45'+2'" }).ariaLabel).toBe('45 minutes plus 2 minutes of stoppage time');
    expect(resolve({ status: 'halftime', detail: 'HT' }).ariaLabel).toBe('Half-time');
    expect(resolve({ detail: 'ET HT' }).ariaLabel).toBe('Half-time in extra time');
  });
});

describe('needsClockTick', () => {
  it('ticks only for fresh, playing, non-stoppage minutes below the ceiling', () => {
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(30_000) }), NOW)).toBe(true);
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(90_000) }), NOW)).toBe(true);
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(121_000) }), NOW)).toBe(false);
    expect(needsClockTick(match({ scoreUpdatedAt: null }), NOW)).toBe(false);
  });

  it.each<Partial<MatchClockInput>>([
    { status: 'scheduled', detail: '', kickoff: iso(NOW + 60 * MIN) },
    { status: 'halftime', detail: 'HT' },
    { detail: 'ET HT' },
    { detail: "45'+2'" },
    { detail: "45'" },
    { detail: "90'" },
    { detail: "105'" },
    { detail: "67'", scoreStale: true },
    { status: 'fulltime', detail: 'FT' },
    { status: 'suspended', detail: 'SUSP' },
    { status: 'postponed', detail: 'PPD' },
    { detail: 'PEN' },
  ])('does not tick for %o', (overrides) => {
    expect(needsClockTick(match(overrides), NOW)).toBe(false);
  });
});

describe('reconcileLiveClock', () => {
  const previous = resolve({ detail: "68'" }, NOW);
  const nextAt = (overrides: Partial<MatchClockInput>, nowMs: number) =>
    resolve({ ...overrides, scoreUpdatedAt: iso(nowMs) }, nowMs);

  it('suppresses a 1-minute same-period backward jitter within 90s', () => {
    const next = nextAt({ detail: "67'" }, NOW + 30_000);
    expect(reconcileLiveClock(previous, next, NOW + 30_000)).toBe(previous);
  });

  it('accepts a >=2-minute correction immediately', () => {
    const next = nextAt({ detail: "66'" }, NOW + 30_000);
    expect(reconcileLiveClock(previous, next, NOW + 30_000)).toBe(next);
  });

  it('accepts a 1-minute correction after the 90s guard window', () => {
    const next = nextAt({ detail: "67'" }, NOW + 91_000);
    expect(reconcileLiveClock(previous, next, NOW + 91_000)).toBe(next);
  });

  it('always accepts period, phase, stale and stoppage changes', () => {
    const halfTime = nextAt({ status: 'halftime', detail: 'HT' }, NOW + 10_000);
    expect(reconcileLiveClock(previous, halfTime, NOW + 10_000)).toBe(halfTime);
    const stale = nextAt({ detail: "67'", scoreStale: true }, NOW + 10_000);
    expect(reconcileLiveClock(previous, stale, NOW + 10_000)).toBe(stale);
    const stoppage: MatchClockState = { ...previous, minute: 67, confirmedMinute: 67, isStoppage: true };
    expect(reconcileLiveClock(previous, stoppage, NOW + 10_000)).toBe(stoppage);
    const other = nextAt({ id: 'm2', detail: "67'" }, NOW + 10_000);
    expect(reconcileLiveClock(previous, other, NOW + 10_000)).toBe(other);
  });
});

describe('React subscription discipline', () => {
  it('resolves estimated state without subscribing', () => {
    expect(resolveMatchClock(match({ scoreUpdatedAt: updatedAgo(90_000) }), NOW)).toMatchObject({
      display: "68'",
      confirmedDisplay: "67'",
      isEstimated: true,
    });
  });

  it('does not re-render idle, halftime, fulltime, stale or stoppage clocks on shared ticks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setNativeVisible(true);
    const cases: Partial<MatchClockInput>[] = [
      { status: 'scheduled', detail: '', kickoff: iso(NOW + 60 * MIN) },
      { status: 'halftime', detail: 'HT' },
      { detail: 'ET HT' },
      { status: 'fulltime', detail: 'FT' },
      { status: 'suspended', detail: 'SUSP' },
      { detail: "67'", scoreStale: true },
      { detail: "45'+2'", scoreUpdatedAt: updatedAgo(90_000) },
      { detail: "45'", scoreUpdatedAt: updatedAgo(90_000) },
    ];
    for (const overrides of cases) {
      let renders = 0;
      const view = render(
        createElement(LiveMatchClock, {
          match: match(overrides),
          children: (state: MatchClockState) => {
            renders += 1;
            return createElement('span', null, state.display);
          },
        }),
      );
      const before = renders;
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(renders).toBe(before);
      view.unmount();
    }
  });

  it('ticks a fresh playing clock through the shared 30s leaf', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setNativeVisible(true);
    const seen: string[] = [];
    render(
      createElement(LiveMatchClock, {
        match: match({ scoreUpdatedAt: updatedAgo(30_000) }),
        children: (state: MatchClockState) => {
          seen.push(state.display);
          return createElement('span', null, state.display);
        },
      }),
    );
    expect(seen[seen.length - 1]).toBe("67'");
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(seen[seen.length - 1]).toBe("68'");
    expect(seen.length).toBeGreaterThan(1);
  });

  it('unsubscribes the ticking leaf after the estimation window expires, then resets on a fresh snapshot', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setNativeVisible(true);
    const seen: string[] = [];
    const children = (state: MatchClockState) => {
      seen.push(state.display);
      return createElement('span', null, state.display);
    };
    const view = render(
      createElement(LiveMatchClock, { match: match({ scoreUpdatedAt: updatedAgo(30_000) }), children }),
    );
    expect(seen.at(-1)).toBe("67'");
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen.at(-1)).toBe("68'");
    act(() => vi.advanceTimersByTime(30_000));
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen.at(-1)).toBe("68'");
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen.at(-1)).toBe("67'");
    const rendersAtExpiry = seen.length;
    act(() => vi.advanceTimersByTime(180_000));
    expect(seen.length).toBe(rendersAtExpiry);
    expect(seen.at(-1)).toBe("67'");
    view.rerender(
      createElement(LiveMatchClock, {
        match: match({ scoreUpdatedAt: new Date().toISOString() }),
        children,
      }),
    );
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen.at(-1)).toBe("67'");
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen.at(-1)).toBe("68'");
  });

  it('holds the confirmed observation once an estimated minute is confirmed, guarding the next jitter', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setNativeVisible(true);
    const seen: string[] = [];
    const children = (state: MatchClockState) => {
      seen.push(state.display);
      return createElement('span', null, state.display);
    };
    const view = render(createElement(LiveMatchClock, { match: match({ scoreUpdatedAt: iso(NOW) }), children }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(seen.at(-1)).toBe("68'");
    act(() => vi.advanceTimersByTime(60_000));
    expect(seen.at(-1)).toBe("68'");
    view.rerender(
      createElement(LiveMatchClock, {
        match: match({ detail: "68'", scoreUpdatedAt: iso(NOW + 120_000) }),
        children,
      }),
    );
    expect(seen.at(-1)).toBe("68'");
    act(() => vi.advanceTimersByTime(40_000));
    expect(seen.at(-1)).toBe("68'");
    view.rerender(
      createElement(LiveMatchClock, {
        match: match({ detail: "67'", scoreUpdatedAt: iso(NOW + 160_000) }),
        children,
      }),
    );
    expect(seen.at(-1)).toBe("68'");
  });

  it('guards backward jitter on a non-ticking ceiling clock', () => {
    const seen: string[] = [];
    const children = (state: MatchClockState) => {
      seen.push(state.display);
      return createElement('span', null, state.display);
    };
    const view = render(
      createElement(LiveMatchClock, {
        match: match({ detail: "45'", scoreUpdatedAt: updatedAgo(90_000) }),
        children,
      }),
    );
    expect(seen.at(-1)).toBe("45'");
    view.rerender(
      createElement(LiveMatchClock, {
        match: match({ detail: "44'", scoreUpdatedAt: new Date().toISOString() }),
        children,
      }),
    );
    expect(seen.at(-1)).toBe("45'");
    view.rerender(
      createElement(LiveMatchClock, {
        match: match({ detail: "43'", scoreUpdatedAt: new Date().toISOString() }),
        children,
      }),
    );
    expect(seen.at(-1)).toBe("43'");
  });
});

describe('irregular match clock and period updates', () => {
  it.each([
    [{ detail: "46'", period: 1 }, 'second-half', "46'"],
    [{ detail: "44'", period: 2 }, 'first-half', "44'"],
    [{ detail: "91'", period: 2 }, 'extra-time-1', "91'"],
    [{ detail: "106'", period: 3 }, 'extra-time-2', "106'"],
    [{ detail: "104'", period: 4 }, 'extra-time-1', "104'"],
    [{ detail: "45+2'", period: 2 }, 'first-half', "45+2'"],
    [{ detail: "90+5'", period: 3 }, 'second-half', "90+5'"],
    [{ detail: "105+2'", period: 4 }, 'extra-time-1', "105+2'"],
    [{ detail: "45'", period: 1 }, 'first-half', "45'"],
    [{ detail: "45'", period: 2 }, 'second-half', "45'"],
    [{ detail: "90'", period: 2 }, 'second-half', "90'"],
    [{ detail: "90'", period: 3 }, 'extra-time-1', "90'"],
    [{ detail: "105'", period: 3 }, 'extra-time-1', "105'"],
    [{ detail: "105'", period: 4 }, 'extra-time-2', "105'"],
    [{ detail: "106'", period: 4 }, 'extra-time-2', "106'"],
  ])('falls back to the minute-derived phase for %o', (overrides, phase, display) => {
    expect(resolve(overrides as Partial<MatchClockInput>)).toMatchObject({ phase, display });
  });

  it('caps the clockSeconds fallback at 240 minutes and accepts zero', () => {
    expect(resolve({ detail: '', clockSeconds: 0 })).toMatchObject({
      minute: 0,
      confirmedMinute: 0,
      phase: 'first-half',
      display: "0'",
    });
    expect(resolve({ detail: '', clockSeconds: 240 * 60 })).toMatchObject({
      minute: 240,
      phase: 'extra-time-2',
      display: "240'",
    });
    expect(resolve({ detail: '', clockSeconds: 241 * 60 }).minute).toBeNull();
    expect(resolve({ detail: '', clockSeconds: -60 }).minute).toBeNull();
    expect(resolve({ detail: '', clockSeconds: Number.POSITIVE_INFINITY }).minute).toBeNull();
  });

  it('prefers the parsed detail over an inconsistent clockSeconds', () => {
    expect(resolve({ detail: "67'", clockSeconds: 30 * 60 })).toMatchObject({
      minute: 67,
      display: "67'",
      phase: 'second-half',
    });
    expect(resolve({ detail: "45+2'", clockSeconds: 200 * 60 })).toMatchObject({
      minute: 45,
      display: "45+2'",
      phase: 'first-half',
    });
  });

  it("treats 45+0' as a plain minute that can still estimate below the ceiling", () => {
    expect(parseMatchClock("45+0'")).toEqual({ minute: 45, addedMinutes: 0, display: "45'" });
    expect(resolve({ detail: "67+0'", scoreUpdatedAt: updatedAgo(90_000) }, NOW, true)).toMatchObject({
      display: "68'",
      isEstimated: true,
      isStoppage: false,
    });
    expect(resolve({ detail: "45+0'", scoreUpdatedAt: updatedAgo(90_000) }, NOW, true)).toMatchObject({
      display: "45'",
      isEstimated: false,
    });
    expect(needsClockTick(match({ detail: "67+0'", scoreUpdatedAt: updatedAgo(30_000) }), NOW)).toBe(true);
  });

  it('does not subscribe for future-dated score stamps', () => {
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(0) }), NOW)).toBe(true);
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(-1) }), NOW)).toBe(false);
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(-30_000) }), NOW)).toBe(false);
    expect(needsClockTick(match({ scoreUpdatedAt: updatedAgo(-60_000) }), NOW)).toBe(false);
  });

  it('classifies live-status delayed matches as paused and never ticking', () => {
    for (const detail of ['Delayed', 'STATUS_DELAYED', 'status_delayed']) {
      const input = match({ status: 'live', detail, scoreUpdatedAt: updatedAgo(90_000) });
      expect(resolve({ status: 'live', detail, scoreUpdatedAt: updatedAgo(90_000) }, NOW, true)).toMatchObject({
        phase: 'delayed',
        display: 'Delayed',
        isPaused: true,
        isPlaying: false,
        isEstimated: false,
      });
      expect(needsClockTick(input, NOW)).toBe(false);
    }
  });

  it.each([
    [{ detail: "90+5'" }, 'second-half', "90+5'"],
    [{ detail: "91'" }, 'extra-time-1', "91'"],
    [{ detail: "105+2'" }, 'extra-time-1', "105+2'"],
    [{ detail: 'ET HT' }, 'extra-time-ht', 'ET HT'],
    [{ detail: "106'" }, 'extra-time-2', "106'"],
    [{ detail: "120+3'" }, 'extra-time-2', "120+3'"],
    [{ status: 'halftime' as const, detail: 'HT' }, 'halftime', 'HT'],
    [{ detail: "45'", period: 2 }, 'second-half', "45'"],
    [{ detail: "46'", period: 2 }, 'second-half', "46'"],
  ])('walks the half-time and extra-time sequence through %o', (overrides, phase, display) => {
    expect(resolve(overrides as Partial<MatchClockInput>)).toMatchObject({ phase, display });
  });

  it('describes a suspended match at its confirmed minute', () => {
    const state = resolve({ status: 'suspended', detail: "67'" });
    expect(state).toMatchObject({ phase: 'suspended', confirmedMinute: 67, isPaused: true, isPlaying: false });
    expect(state.ariaLabel).toBe('Match suspended at 67 minutes');
    expect(resolve({ status: 'suspended', detail: 'SUSP' }).ariaLabel).toBe('Match suspended');
  });

  it('stays honest across sleep/wake and local clock jumps', () => {
    const input = { scoreUpdatedAt: iso(NOW) };
    expect(resolve(input, NOW + 90_000, true)).toMatchObject({ display: "68'", isEstimated: true });
    expect(resolve(input, NOW + 10 * MIN, true)).toMatchObject({ display: "67'", isEstimated: false });
    expect(needsClockTick(match(input), NOW + 10 * MIN)).toBe(false);
    expect(resolve(input, NOW - 30_000, true)).toMatchObject({ display: "67'", isEstimated: false });
    expect(needsClockTick(match(input), NOW - 30_000)).toBe(false);
    expect(resolve(input, NOW + 120_000, true)).toMatchObject({ display: "68'", isEstimated: true });
    expect(resolve(input, NOW + 120_001, true)).toMatchObject({ display: "67'", isEstimated: false });
  });

  it('guards jitter after confirmation and passes clock-jump corrections through', () => {
    const estimated = resolveMatchClock(match({ scoreUpdatedAt: updatedAgo(90_000) }), NOW, {
      allowEstimation: true,
    });
    expect(estimated).toMatchObject({ display: "68'", isEstimated: true, confirmedMinute: 67 });
    const confirmed = resolve({ detail: "68'", scoreUpdatedAt: iso(NOW + 30_000) }, NOW + 30_000);
    expect(reconcileLiveClock(estimated, confirmed, NOW + 30_000)).toBe(confirmed);
    const jitter = resolve({ detail: "67'", scoreUpdatedAt: iso(NOW + 60_000) }, NOW + 60_000);
    expect(reconcileLiveClock(confirmed, jitter, NOW + 60_000)).toBe(confirmed);
    const previous = resolve({ detail: "68'" }, NOW);
    const jumpedBack = resolve({ detail: "67'", scoreUpdatedAt: iso(NOW - 10_000) }, NOW - 10_000);
    expect(reconcileLiveClock(previous, jumpedBack, NOW - 10_000)).toBe(jumpedBack);
  });
});
