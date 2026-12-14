import { useEffect, useRef, useState } from 'react';

export type ScoreTransitionTone = 'goal' | 'disallowed' | 'correction';

export interface UseScoreTransitionCueOptions {
  reducedMotion?: boolean;
  durationMs?: number;
  enabled?: boolean;
}

export interface UseScoreTransitionCueResult {
  active: boolean;
  digitActive: boolean;
  seq: number | null;
  tone: ScoreTransitionTone | null;
}

const DEFAULT_DURATION_MS = 2400;
const DIGIT_DURATION_MS = 240;
function systemReducedMotion() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

export function useScoreTransitionCue(
  seq: number | null | undefined,
  tone: ScoreTransitionTone | null,
  options?: UseScoreTransitionCueOptions,
): UseScoreTransitionCueResult {
  const seenSeqRef = useRef<number | null>(seq ?? null);
  const timersRef = useRef<{ digit?: number; active?: number }>({});
  const [activeSeq, setActiveSeq] = useState<number | null>(null);
  const [digitSeq, setDigitSeq] = useState<number | null>(null);
  const [mediaReduced, setMediaReduced] = useState<boolean>(systemReducedMotion);

  const durationMs = options?.durationMs ?? DEFAULT_DURATION_MS;
  const enabled = options?.enabled !== false;
  const reducedMotion = options?.reducedMotion ?? mediaReduced;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setMediaReduced(event.matches);
    setMediaReduced(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (seq == null || seenSeqRef.current === seq) return;
    seenSeqRef.current = seq;
    if (tone == null || !enabled || durationMs <= 0) return;

    if (timersRef.current.digit != null) window.clearTimeout(timersRef.current.digit);
    if (timersRef.current.active != null) window.clearTimeout(timersRef.current.active);

    setActiveSeq(seq);
    setDigitSeq(seq);
    timersRef.current.digit = window.setTimeout(
      () => {
        timersRef.current.digit = undefined;
        setDigitSeq((current) => (current === seq ? null : current));
      },
      Math.min(DIGIT_DURATION_MS, durationMs),
    );
    timersRef.current.active = window.setTimeout(() => {
      timersRef.current.active = undefined;
      setActiveSeq((current) => (current === seq ? null : current));
    }, durationMs);
  }, [seq, tone, durationMs, enabled]);

  useEffect(
    () => () => {
      if (timersRef.current.digit != null) window.clearTimeout(timersRef.current.digit);
      if (timersRef.current.active != null) window.clearTimeout(timersRef.current.active);
      timersRef.current = {};
    },
    [],
  );

  const active = enabled && tone != null && seq != null && activeSeq === seq;
  return {
    active,
    digitActive: active && digitSeq === seq && !reducedMotion,
    seq: active ? activeSeq : null,
    tone: active ? tone : null,
  };
}
