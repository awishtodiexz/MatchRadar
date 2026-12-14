import { createElement, Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useSharedNow } from './countdown';
import { ageMsOf } from './freshness';
import { scoreStatusLabel } from './fixtures';
import type { Match } from './types';

export type MatchPhase =
  | 'scheduled'
  | 'delayed'
  | 'first-half'
  | 'halftime'
  | 'second-half'
  | 'extra-time-1'
  | 'extra-time-ht'
  | 'extra-time-2'
  | 'penalties'
  | 'fulltime'
  | 'suspended'
  | 'postponed'
  | 'abandoned'
  | 'cancelled'
  | 'unknown';

export type MatchClockInput = Pick<
  Match,
  'id' | 'status' | 'detail' | 'kickoff' | 'scoreStale' | 'scoreUpdatedAt' | 'shootout'
> &
  Partial<Pick<Match, 'homeScore' | 'awayScore'>> & { clockSeconds?: number | null; period?: number | null };

export interface ParsedMatchClock {
  minute: number;
  addedMinutes: number | null;
  display: string;
}

export interface MatchClockState {
  matchId: string;
  phase: MatchPhase;
  display: string;
  confirmedDisplay: string;
  isLive: boolean;
  isPlaying: boolean;
  isEstimated: boolean;
  isStoppage: boolean;
  isPaused: boolean;
  isStale: boolean;
  ariaLabel: string;
  tooltip?: string;
  minute: number | null;
  confirmedMinute: number | null;
  addedMinutes: number | null;
  period: number | null;
  ceiling: number | null;
  observedAtMs: number;
}

export interface ResolveMatchClockOptions {
  allowEstimation?: boolean;
}

const CEILINGS: Partial<Record<MatchPhase, number>> = {
  'first-half': 45,
  'second-half': 90,
  'extra-time-1': 105,
  'extra-time-2': 120,
};
const PLAYING_PHASES: readonly MatchPhase[] = ['first-half', 'second-half', 'extra-time-1', 'extra-time-2'];
const SAVED_TOOLTIP =
  'Saved score — kept from the last confirmed update because the live feed could not confirm a newer one.';
const DELAYED_AFTER_MS = 5 * 60_000;
const ESTIMATE_MIN_ELAPSED_MS = 60_000;
const ESTIMATE_MAX_ELAPSED_MS = 120_000;
const GUARD_WINDOW_MS = 90_000;

const minutePhrase = (minute: number) => `${minute} ${minute === 1 ? 'minute' : 'minutes'}`;

/**
 * Parses a provider minute, tolerating malformed duplicate stoppage/quotes
 * (`45'+2'+1'`, `90+4''`, `45++2'`) by keeping only the first added-time part.
 */
export function parseMatchClock(detail: string | null | undefined): ParsedMatchClock | null {
  if (!detail) return null;
  const match =
    /^\s*(\d+)\s*(?:['′”"]+)?\s*(?:\+\s*\+?\s*(\d+)\s*(?:['′”"]+)?(?:\s*\+\s*\d+\s*(?:['′”"]+)?)?\s*)?$/.exec(detail);
  if (!match) return null;
  const minute = Number(match[1]);
  const addedMinutes = match[2] === undefined ? null : Number(match[2]);
  if (!Number.isInteger(minute) || minute < 0 || minute > 240) return null;
  if (addedMinutes !== null && (!Number.isInteger(addedMinutes) || addedMinutes < 0 || addedMinutes > 60)) {
    return null;
  }
  return {
    minute,
    addedMinutes,
    display: addedMinutes !== null && addedMinutes > 0 ? `${minute}+${addedMinutes}'` : `${minute}'`,
  };
}

/** Canonical compact label for a provider detail/clock string. */
export function normalizeMatchClock(detail: string | null | undefined): string {
  const raw = detail?.trim() ?? '';
  if (!raw) return '';
  const text = raw.toLowerCase();
  if (/\babandon/.test(text)) return 'ABD';
  if (/\bcancel/.test(text)) return 'CANC';
  if (/\b(susp|suspended)\b/.test(text)) return 'SUSP';
  if (/\b(ppd|postponed)\b/.test(text)) return 'PPD';
  if (/delayed/.test(text)) return 'Delayed';
  if (/\bforfeit\b/.test(text) || text === 'ff') return 'FF';
  if (/\b(pens?|penalt(?:y|ies)|shootout)\b/.test(text)) return 'PEN';
  if (/\baet\b|after extra time/.test(text)) return 'AET';
  if (/\bft\b|full[-\s]?time/.test(text)) return 'FT';
  const hasEt = /\b(et|extra[-\s]?time)\b/.test(text);
  const hasBreak = /\b(ht|half[-\s]?time|break)\b/.test(text);
  if (hasEt && hasBreak) return 'ET HT';
  if (hasBreak) return 'HT';
  if (hasEt) return 'ET';
  return parseMatchClock(raw)?.display ?? raw;
}

const validPeriod = (period: number | null | undefined): number | null =>
  period != null && Number.isInteger(period) && period >= 1 && period <= 5 ? period : null;

const clockSecondsMinute = (clockSeconds: number | null | undefined): number | null => {
  if (clockSeconds == null || !Number.isFinite(clockSeconds) || clockSeconds < 0) return null;
  const minute = Math.floor(clockSeconds / 60);
  return minute <= 240 ? minute : null;
};

const phaseForMinute = (minute: number, period: number | null, addedMinutes: number | null = null): MatchPhase => {
  const minutePhase: MatchPhase =
    minute <= 45 ? 'first-half' : minute <= 90 ? 'second-half' : minute <= 105 ? 'extra-time-1' : 'extra-time-2';
  if (period === null || period < 1 || period > 4) return minutePhase;
  const stoppage = addedMinutes !== null && addedMinutes > 0;
  const plausible = stoppage
    ? period === 1
      ? minute <= 45
      : period === 2
        ? minute > 45 && minute <= 90
        : period === 3
          ? minute > 90 && minute <= 105
          : minute > 105
    : period === 1
      ? minute <= 45
      : period === 2
        ? minute >= 45 && minute <= 90
        : period === 3
          ? minute >= 90 && minute <= 105
          : minute >= 105;
  if (!plausible) return minutePhase;
  return period === 1 ? 'first-half' : period === 2 ? 'second-half' : period === 3 ? 'extra-time-1' : 'extra-time-2';
};

export function resolveMatchClock(
  match: MatchClockInput,
  nowMs: number = Date.now(),
  options: ResolveMatchClockOptions = {},
): MatchClockState {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const isStale = match.scoreStale === true;
  const period = validPeriod(match.period);
  const parsed = parseMatchClock(match.detail);
  const clockMinute = parsed?.minute ?? clockSecondsMinute(match.clockSeconds);
  const confirmedMinute = clockMinute;
  const addedMinutes = parsed?.addedMinutes ?? null;
  const normalized = normalizeMatchClock(match.detail);
  const lower = (match.detail ?? '').toLowerCase();

  let phase: MatchPhase = 'unknown';
  let confirmedDisplay = normalized;
  let penaltiesLive = false;

  const etHalfTimeText =
    normalized === 'ET HT' ||
    (/\bbreak\b/.test(lower) && (period === 3 || (confirmedMinute ?? 0) > 90 || /\bet\b|extra/.test(lower)));

  if (/\babandon/.test(lower) || normalized === 'ABD') {
    phase = 'abandoned';
    confirmedDisplay = 'ABD';
  } else if (match.status === 'cancelled') {
    phase = 'cancelled';
    confirmedDisplay = 'CANC';
  } else if (match.status === 'postponed' || normalized === 'PPD') {
    phase = 'postponed';
    confirmedDisplay = 'PPD';
  } else if (match.status === 'scheduled') {
    const kickoffMs = Date.parse(match.kickoff);
    const overdue = Number.isFinite(kickoffMs) && now - kickoffMs > DELAYED_AFTER_MS;
    if (normalized === 'Delayed' || overdue) {
      phase = 'delayed';
      confirmedDisplay = 'Delayed';
    } else {
      phase = 'scheduled';
      confirmedDisplay = '';
    }
  } else if (match.status === 'live' && /delayed/.test(lower)) {
    phase = 'delayed';
    confirmedDisplay = 'Delayed';
  } else if (match.status === 'suspended' || normalized === 'SUSP') {
    phase = 'suspended';
    confirmedDisplay = 'SUSP';
  } else if (match.status === 'fulltime' || normalized === 'FT' || normalized === 'AET' || normalized === 'FF') {
    if (normalized === 'FF') {
      phase = 'fulltime';
      confirmedDisplay = 'FF';
    } else if (normalized === 'PEN' || match.shootout) {
      phase = 'penalties';
      confirmedDisplay = 'PEN';
    } else if (normalized === 'AET') {
      phase = 'fulltime';
      confirmedDisplay = 'AET';
    } else {
      phase = 'fulltime';
      confirmedDisplay = 'FT';
    }
  } else if (period === 5 || normalized === 'PEN' || /\bshootout\b/.test(lower)) {
    phase = 'penalties';
    confirmedDisplay = 'PEN';
    penaltiesLive = true;
  } else if (etHalfTimeText || (match.status === 'halftime' && (period === 3 || /\bet\b|extra/.test(lower)))) {
    phase = 'extra-time-ht';
    confirmedDisplay = 'ET HT';
  } else if (match.status === 'halftime' || normalized === 'HT') {
    phase = 'halftime';
    confirmedDisplay = 'HT';
  } else if (confirmedMinute !== null) {
    phase = phaseForMinute(confirmedMinute, period, addedMinutes);
    confirmedDisplay = parsed?.display ?? `${confirmedMinute}'`;
  } else if (normalized === 'ET' || period === 3 || period === 4) {
    phase = period === 4 ? 'extra-time-2' : 'extra-time-1';
    confirmedDisplay = 'ET';
  } else if (match.status === 'live' && !normalized) {
    phase = 'unknown';
    confirmedDisplay = 'LIVE';
  }

  const ceiling = CEILINGS[phase] ?? null;
  const basePlaying = PLAYING_PHASES.includes(phase);
  const isPlaying = basePlaying && !isStale;
  const isLive =
    basePlaying ||
    phase === 'halftime' ||
    phase === 'extra-time-ht' ||
    (phase === 'penalties' && penaltiesLive) ||
    (phase === 'unknown' && match.status === 'live');
  const isPaused = phase === 'halftime' || phase === 'extra-time-ht' || phase === 'suspended' || phase === 'delayed';
  const isStoppage = basePlaying && addedMinutes !== null && addedMinutes > 0;

  let display = confirmedDisplay;
  let isEstimated = false;
  let minute = confirmedMinute;
  if (
    options.allowEstimation !== false &&
    isPlaying &&
    !isStoppage &&
    confirmedMinute !== null &&
    ceiling !== null &&
    confirmedMinute < ceiling
  ) {
    const elapsed = ageMsOf(match.scoreUpdatedAt, now);
    if (elapsed !== null && elapsed >= ESTIMATE_MIN_ELAPSED_MS && elapsed <= ESTIMATE_MAX_ELAPSED_MS) {
      minute = confirmedMinute + 1;
      display = `${minute}'`;
      isEstimated = true;
    }
  }

  let coreAria: string;
  switch (phase) {
    case 'scheduled':
      coreAria = 'Scheduled';
      break;
    case 'delayed':
      coreAria = 'Delayed kick-off';
      break;
    case 'first-half':
    case 'second-half':
    case 'extra-time-1':
    case 'extra-time-2':
      if (isEstimated && minute !== null && confirmedMinute !== null) {
        coreAria = `${minutePhrase(minute)}, estimated from ${minutePhrase(confirmedMinute)}`;
      } else if (confirmedMinute !== null && isStoppage && addedMinutes !== null) {
        coreAria = `${minutePhrase(confirmedMinute)} plus ${minutePhrase(addedMinutes)} of stoppage time`;
      } else if (confirmedMinute !== null) {
        coreAria = minutePhrase(confirmedMinute);
      } else {
        coreAria = 'Extra time in progress';
      }
      break;
    case 'halftime':
      coreAria = 'Half-time';
      break;
    case 'extra-time-ht':
      coreAria = 'Half-time in extra time';
      break;
    case 'penalties': {
      const tally = match.shootout ? ` ${match.shootout.home}–${match.shootout.away}` : '';
      coreAria = penaltiesLive ? `Penalty shootout${tally}` : `Full-time, decided on penalties${tally}`;
      break;
    }
    case 'fulltime':
      coreAria =
        confirmedDisplay === 'FF'
          ? 'Full-time, forfeit win'
          : confirmedDisplay === 'AET'
            ? 'Full-time after extra time'
            : 'Full-time';
      break;
    case 'suspended':
      coreAria = confirmedMinute !== null ? `Match suspended at ${minutePhrase(confirmedMinute)}` : 'Match suspended';
      break;
    case 'postponed':
      coreAria = 'Match postponed';
      break;
    case 'abandoned':
      coreAria = 'Match abandoned';
      break;
    case 'cancelled':
      coreAria = 'Match cancelled';
      break;
    default:
      coreAria = match.status === 'live' ? 'Live, minute unknown' : 'Status unknown';
  }
  const pending = scoreStatusLabel(match) === 'Pending';
  const ariaLabel = isStale
    ? `${pending ? 'Score pending' : 'Saved score'}, ${coreAria.charAt(0).toLowerCase()}${coreAria.slice(1)}`
    : coreAria;
  const tooltip = isEstimated
    ? `Estimated clock — the provider last confirmed ${confirmedDisplay}.`
    : pending
      ? 'Waiting for ESPN to confirm both scores.'
      : isStale
        ? SAVED_TOOLTIP
        : undefined;

  return {
    matchId: match.id,
    phase,
    display,
    confirmedDisplay,
    isLive,
    isPlaying,
    isEstimated,
    isStoppage,
    isPaused,
    isStale,
    ariaLabel,
    ...(tooltip ? { tooltip } : {}),
    minute,
    confirmedMinute,
    addedMinutes,
    period,
    ceiling,
    observedAtMs: now,
  };
}

/**
 * Suppresses a transient 1-minute backward jitter in the same playing period.
 * Genuine corrections (different period/phase, changed stale/playing state,
 * stoppage, or a >=2-minute correction) always pass through.
 */
export function reconcileLiveClock(
  previous: MatchClockState | null | undefined,
  next: MatchClockState,
  nowMs: number,
): MatchClockState {
  if (!previous) return next;
  if (previous.matchId !== next.matchId) return next;
  if (previous.phase !== next.phase) return next;
  if (previous.isStale !== next.isStale) return next;
  if (!previous.isPlaying || !next.isPlaying) return next;
  if (previous.isStoppage || next.isStoppage) return next;
  if (previous.minute === null || next.minute === null) return next;
  if (next.minute !== previous.minute - 1) return next;
  if (!Number.isFinite(previous.observedAtMs) || !Number.isFinite(nowMs)) return next;
  const age = nowMs - previous.observedAtMs;
  if (age < 0 || age > GUARD_WINDOW_MS) return next;
  return previous;
}

/**
 * True only when a shared-clock tick can still change the shown minute:
 * actively playing, non-stale, non-stoppage, confirmed minute below the
 * regulation ceiling, and the estimation window has not already closed.
 */
export function needsClockTick(match: MatchClockInput, nowMs: number = Date.now()): boolean {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const state = resolveMatchClock(match, now, { allowEstimation: false });
  if (!state.isPlaying || state.isStoppage) return false;
  if (state.confirmedMinute === null || state.ceiling === null || state.confirmedMinute >= state.ceiling) {
    return false;
  }
  const elapsed = ageMsOf(match.scoreUpdatedAt, now);
  return elapsed !== null && elapsed <= ESTIMATE_MAX_ELAPSED_MS;
}

export interface LiveMatchClockProps {
  match: MatchClockInput;
  allowEstimation?: boolean;
  children: (state: MatchClockState) => ReactNode;
}

interface TickingLiveMatchClockProps extends LiveMatchClockProps {
  previousRef: RefObject<MatchClockState | null>;
  onExpired?: () => void;
}

function rememberState(previousRef: RefObject<MatchClockState | null>, state: MatchClockState) {
  const previous = previousRef.current;
  if (
    !previous ||
    previous.matchId !== state.matchId ||
    previous.phase !== state.phase ||
    previous.minute !== state.minute ||
    previous.isEstimated !== state.isEstimated
  ) {
    previousRef.current = state;
  }
}

function TickingLiveMatchClock({
  match,
  allowEstimation,
  children,
  previousRef,
  onExpired,
}: TickingLiveMatchClockProps) {
  const now = useSharedNow();
  const nowMs = now.getTime();
  const resolved = resolveMatchClock(match, nowMs, { allowEstimation });
  const state = reconcileLiveClock(previousRef.current, resolved, nowMs);
  useEffect(() => {
    if (Math.abs(Date.now() - nowMs) <= 60_000) rememberState(previousRef, state);
  }, [state, previousRef, nowMs]);
  const updatedMs = match.scoreUpdatedAt ? Date.parse(match.scoreUpdatedAt) : Number.NaN;
  useEffect(() => {
    if (Number.isFinite(updatedMs) && Date.now() - updatedMs > ESTIMATE_MAX_ELAPSED_MS) onExpired?.();
  }, [nowMs, updatedMs, onExpired]);
  return createElement(Fragment, null, children(state));
}

/**
 * Conditional ticking leaf: mounts the shared-clock subscriber only while
 * `needsClockTick(match)` and unmounts it once the estimation window expires,
 * so an idle snapshot never re-renders on every shared tick indefinitely.
 * Scheduled, halftime, fulltime, suspended, stale and stoppage-time matches
 * render once, with no timer subscription.
 */
export function LiveMatchClock({ match, allowEstimation = true, children }: LiveMatchClockProps) {
  const previousRef = useRef<MatchClockState | null>(null);
  const [expiredKey, setExpiredKey] = useState<string | null>(null);
  const clockKey = `${match.id}|${match.detail ?? ''}|${match.scoreUpdatedAt ?? ''}`;
  const handleExpired = useCallback(() => {
    previousRef.current = null;
    setExpiredKey(clockKey);
  }, [clockKey]);
  const nowMs = Date.now();
  const resolved = resolveMatchClock(match, nowMs, { allowEstimation });
  const state = reconcileLiveClock(previousRef.current, resolved, nowMs);
  const subscribing = allowEstimation && expiredKey !== clockKey && needsClockTick(match, nowMs);
  useEffect(() => {
    if (!subscribing) rememberState(previousRef, state);
  }, [state, subscribing]);
  if (subscribing) {
    return createElement(TickingLiveMatchClock, {
      match,
      allowEstimation,
      children,
      previousRef,
      onExpired: handleExpired,
    });
  }
  return createElement(Fragment, null, children(state));
}
