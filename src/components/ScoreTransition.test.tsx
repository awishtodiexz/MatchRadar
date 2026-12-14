// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreLine } from './ScoreLine';
import { useScoreTransitionCue } from './ScoreTransition';
import type { ScoreTransitionTone } from './ScoreTransition';

afterEach(() => cleanup());

const stubReducedMotion = (matches: boolean) => {
  const query = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return query;
};

describe('useScoreTransitionCue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not fire on mount with a historical sequence', () => {
    const { result, rerender } = renderHook(
      ({ seq, tone }: { seq: number | null; tone: ScoreTransitionTone | null }) => useScoreTransitionCue(seq, tone),
      { initialProps: { seq: 5, tone: 'goal' as ScoreTransitionTone | null } },
    );
    expect(result.current).toMatchObject({ active: false, digitActive: false });
    rerender({ seq: 5, tone: 'goal' });
    act(() => vi.advanceTimersByTime(10000));
    expect(result.current).toMatchObject({ active: false, digitActive: false });
  });

  it('fires for a new sequence, pulses the digit briefly, then expires', () => {
    const { result, rerender } = renderHook(({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, 'goal'), {
      initialProps: { seq: 5 },
    });
    rerender({ seq: 6 });
    expect(result.current).toMatchObject({ active: true, digitActive: true, seq: 6, tone: 'goal' });

    act(() => vi.advanceTimersByTime(240));
    expect(result.current.active).toBe(true);
    expect(result.current.digitActive).toBe(false);

    act(() => vi.advanceTimersByTime(2400 - 240));
    expect(result.current).toMatchObject({ active: false, digitActive: false, seq: null, tone: null });
  });

  it('does not restart on unrelated rerenders', () => {
    const { result, rerender } = renderHook(
      ({ seq, durationMs }: { seq: number | null; durationMs: number }) =>
        useScoreTransitionCue(seq, 'goal', { durationMs }),
      { initialProps: { seq: 1, durationMs: 9000 } },
    );
    rerender({ seq: 2, durationMs: 9000 });
    expect(result.current.active).toBe(true);

    act(() => vi.advanceTimersByTime(8000));
    rerender({ seq: 2, durationMs: 9000 });
    expect(result.current.active).toBe(true);

    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.active).toBe(false);
  });

  it('keeps a static active tint without the digit pulse when reduced motion is preferred', () => {
    const { result, rerender } = renderHook(
      ({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, 'goal', { reducedMotion: true }),
      { initialProps: { seq: 1 } },
    );
    rerender({ seq: 2 });
    expect(result.current).toMatchObject({ active: true, digitActive: false });
  });

  it('honours the system reduced-motion preference', () => {
    stubReducedMotion(true);
    const { result, rerender } = renderHook(({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, 'goal'), {
      initialProps: { seq: 1 },
    });
    rerender({ seq: 2 });
    expect(result.current).toMatchObject({ active: true, digitActive: false });
  });

  it('stays inactive when disabled or when there is no tone', () => {
    const disabled = renderHook(
      ({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, 'goal', { enabled: false }),
      { initialProps: { seq: 1 } },
    );
    disabled.rerender({ seq: 2 });
    expect(disabled.result.current).toMatchObject({ active: false, digitActive: false });

    const noTone = renderHook(({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, null), {
      initialProps: { seq: 1 },
    });
    noTone.rerender({ seq: 2 });
    expect(noTone.result.current).toMatchObject({ active: false, digitActive: false });
  });

  it('cleans up timers on unmount', () => {
    const { unmount, rerender } = renderHook(({ seq }: { seq: number | null }) => useScoreTransitionCue(seq, 'goal'), {
      initialProps: { seq: 1 },
    });
    rerender({ seq: 2 });
    unmount();
    expect(() => act(() => vi.advanceTimersByTime(20000))).not.toThrow();
  });
});

describe('ScoreLine transitions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the existing accessible score and optical shift without transition props', () => {
    const { container } = render(<ScoreLine home={2} away={1} />);
    const line = container.querySelector<HTMLElement>('.score-line')!;
    expect(line.getAttribute('role')).toBe('img');
    expect(line.getAttribute('aria-label')).toBe('2 to 1');
    expect(line.textContent).toBe('2 – 1');
    expect(line.style.transform).toMatch(/^translateX\(.*em\)$/);
    expect(container.querySelectorAll('.score-number.is-changed')).toHaveLength(0);
  });

  it('does not highlight a historical sequence mounted with the score', () => {
    const { container } = render(
      <ScoreLine home={2} away={1} changedSide="home" transitionTone="goal" transitionSeq={5} />,
    );
    expect(container.querySelectorAll('.score-number.is-changed')).toHaveLength(0);
  });

  it('highlights only the changing side on a new sequence without moving the optical shift', () => {
    const { container, rerender } = render(
      <ScoreLine home={2} away={1} changedSide="home" transitionTone="goal" transitionSeq={5} />,
    );
    const line = container.querySelector<HTMLElement>('.score-line')!;
    const shiftBefore = line.style.transform;

    rerender(<ScoreLine home={2} away={1} changedSide="home" transitionTone="goal" transitionSeq={6} />);
    const numbers = container.querySelectorAll('.score-number');
    expect(numbers[0].classList.contains('is-changed')).toBe(true);
    expect(numbers[0].classList.contains('is-goal')).toBe(true);
    expect(numbers[0].classList.contains('is-digit-active')).toBe(true);
    expect(numbers[1].classList.contains('is-changed')).toBe(false);
    expect(line.style.transform).toBe(shiftBefore);
    expect(line.getAttribute('aria-label')).toBe('2 to 1');
    expect(line.getAttribute('data-transition-tone')).toBe('goal');

    act(() => vi.advanceTimersByTime(9000));
    expect(numbers[0].classList.contains('is-changed')).toBe(false);
  });

  it('supports both sides and the disallowed and correction tones', () => {
    const { container, rerender } = render(
      <ScoreLine home={1} away={1} changedSide="both" transitionTone="disallowed" transitionSeq={1} />,
    );
    rerender(<ScoreLine home={1} away={1} changedSide="both" transitionTone="disallowed" transitionSeq={2} />);
    for (const number of container.querySelectorAll('.score-number')) {
      expect(number.classList.contains('is-changed')).toBe(true);
      expect(number.classList.contains('is-disallowed')).toBe(true);
    }

    rerender(<ScoreLine home={1} away={0} changedSide="away" transitionTone="correction" transitionSeq={3} />);
    const numbers = container.querySelectorAll('.score-number');
    expect(numbers[0].classList.contains('is-changed')).toBe(false);
    expect(numbers[1].classList.contains('is-correction')).toBe(true);
  });

  it('keeps the static tint but drops the digit pulse under reduced motion', () => {
    const { container, rerender } = render(
      <ScoreLine home={1} away={0} changedSide="home" transitionTone="goal" transitionSeq={1} reducedMotion />,
    );
    rerender(<ScoreLine home={2} away={0} changedSide="home" transitionTone="goal" transitionSeq={2} reducedMotion />);
    const home = container.querySelectorAll('.score-number')[0];
    expect(home.classList.contains('is-changed')).toBe(true);
    expect(home.classList.contains('is-goal')).toBe(true);
    expect(home.classList.contains('is-digit-active')).toBe(false);
  });

  it('applies a static highlight for a changed side without a sequence', () => {
    const { container } = render(<ScoreLine home={1} away={0} changedSide="home" transitionTone="goal" />);
    const home = container.querySelectorAll('.score-number')[0];
    expect(home.classList.contains('is-changed')).toBe(true);
    expect(home.classList.contains('is-digit-active')).toBe(false);
  });
});
