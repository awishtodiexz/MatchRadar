import { useEffect, useState, useSyncExternalStore } from 'react';
import { isAppVisible, subscribeVisibility } from './windowVisibility';
// Kick-off countdown helpers. Kept out of components so Vite Fast Refresh is unaffected.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SOON = 5 * MINUTE;

export function awaitingKickoffUpdate(kickoff: string, now: Date = new Date()): boolean {
  return now.getTime() - Date.parse(kickoff) > SOON;
}

// A DST fall-back makes one local day 25 hours long, so a kick-off later the
// same day can be over a day away. Fixture groups call that row "Today", so the
// day unit only starts once the kick-off falls on a later local day; otherwise
// the row would read "Today" and "in 1d" at once.
const localDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
const onLaterLocalDay = (at: number, now: Date) => localDay(new Date(at)) > localDay(now);
// The day unit only pays off once the wait clears a full long day. Switching
// to "1d" the moment the diff crosses 24h would *increase* the displayed wait
// across midnight into a 25h day ("1d" = 1440m, then "24h 44m" = 1484m), so
// waits under 25h always read in hours and the displayed magnitude stays
// monotonic as now advances.
const LONG_DAY = 25 * HOUR;

// Allow five minutes after kickoff for the feed to confirm that play has started.
export function countdownLabel(kickoff: string, now: Date = new Date()): string | null {
  const at = new Date(kickoff).getTime();
  if (Number.isNaN(at)) return null;
  const diff = at - now.getTime();
  if (diff < -SOON) return 'Awaiting match update';
  if (diff <= SOON) return 'Starting soon';
  if (diff < HOUR) return `Starts in ${Math.floor(diff / MINUTE)}m`;
  if (diff < LONG_DAY || !onLaterLocalDay(at, now)) {
    const h = Math.floor(diff / HOUR);
    const m = Math.floor((diff % HOUR) / MINUTE);
    return m ? `Starts in ${h}h ${m}m` : `Starts in ${h}h`;
  }
  const d = Math.floor(diff / DAY);
  const h = Math.floor((diff % DAY) / HOUR);
  return h ? `Starts in ${d}d ${h}h` : `Starts in ${d}d`;
}

const zoneName = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' });
// Offsets such as "GMT+2" or "UTC+02:00" are not names a reader recognises, so they fall back to "Local".
export function timezoneLabel(date: Date = new Date()): string {
  try {
    const name = zoneName.formatToParts(date).find((p) => p.type === 'timeZoneName')?.value;
    if (!name || /^(GMT|UTC)[+-]/.test(name)) return 'Local';
    return name;
  } catch {
    return 'Local';
  }
}

// Current time for display. Re-renders every intervalMs while visible; pauses completely when hidden in the tray.
export function useNow(intervalMs: number, enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const tick = () => setNow(new Date());
    const stop = () => {
      if (id !== undefined) {
        clearInterval(id);
        id = undefined;
      }
    };
    const start = () => {
      if (id === undefined) id = setInterval(tick, intervalMs);
    };
    const sync = () => {
      if (isAppVisible()) {
        tick();
        start();
      } else {
        stop();
      }
    };
    sync();
    const unsubscribe = subscribeVisibility(sync);
    return () => {
      stop();
      unsubscribe();
    };
  }, [intervalMs, enabled]);
  return now;
}

// One process-wide 30s clock shared by every countdown leaf, instead of an
// interval (or a parent `now` prop) per card. Cards stay memoized; only the
// small kick-off-time leaf that subscribes re-renders on a tick. Pauses while
// the app is hidden in the tray, like useNow, and restarts with a fresh tick
// when it becomes visible again.
const sharedNowListeners = new Set<() => void>();
let sharedNowValue = new Date();
let sharedNowTimer: ReturnType<typeof setInterval> | undefined;
const emitSharedNow = () => {
  sharedNowValue = new Date();
  for (const listener of sharedNowListeners) listener();
};
const startSharedNow = () => {
  if (sharedNowTimer === undefined) sharedNowTimer = setInterval(emitSharedNow, 30_000);
};
const stopSharedNow = () => {
  if (sharedNowTimer !== undefined) {
    clearInterval(sharedNowTimer);
    sharedNowTimer = undefined;
  }
};
const syncSharedNow = () => {
  if (isAppVisible()) {
    emitSharedNow();
    startSharedNow();
  } else {
    stopSharedNow();
  }
};
let sharedNowUnsubscribeVisibility: (() => void) | undefined;
const subscribeSharedNow = (onStoreChange: () => void) => {
  sharedNowListeners.add(onStoreChange);
  if (sharedNowListeners.size === 1) {
    sharedNowUnsubscribeVisibility = subscribeVisibility(syncSharedNow);
    syncSharedNow();
  }
  return () => {
    sharedNowListeners.delete(onStoreChange);
    if (sharedNowListeners.size === 0) {
      stopSharedNow();
      sharedNowUnsubscribeVisibility?.();
      sharedNowUnsubscribeVisibility = undefined;
    }
  };
};
const getSharedNow = () => sharedNowValue;
export function useSharedNow(): Date {
  return useSyncExternalStore(subscribeSharedNow, getSharedNow, getSharedNow);
}

// Compact countdown for fixture kick-off headers: "8d", "4h 44m", "40m", "Soon".
export function shortCountdown(kickoff: string, now: Date = new Date()): string | null {
  const at = new Date(kickoff).getTime();
  if (Number.isNaN(at)) return null;
  const diff = at - now.getTime();
  if (diff < -SOON) return '…';
  if (diff <= SOON) return 'Soon';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`;
  if (diff < LONG_DAY || !onLaterLocalDay(at, now)) {
    const h = Math.floor(diff / HOUR);
    const m = Math.floor((diff % HOUR) / MINUTE);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  // Same whole-day count as countdownLabel: 36h away reads "1d" here and
  // "Starts in 1d 12h" there, never a rounded-up "2d".
  return `${Math.floor(diff / DAY)}d`;
}
