import { useEffect, useRef, useState } from 'react';
import { subscribeVisibility } from './windowVisibility';

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

// One local-midnight timer, reconciled when returning from sleep/background. No feed requests.
export function useLocalDay() {
  const [day, setDay] = useState(() => new Date());
  const currentKey = useRef(dayKey(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reconcile = () => {
      const now = new Date();
      // Focus/visibility events fire often; only publish a new day when the
      // local date actually changed so consumers do not re-render (and
      // regroup fixtures) on every wake. The timer below is rescheduled on
      // every reconcile regardless, keeping exactly one pending timer.
      const key = dayKey(now);
      if (key !== currentKey.current) {
        currentKey.current = key;
        setDay(now);
      }
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      clearTimeout(timer);
      timer = setTimeout(reconcile, midnight.getTime() - now.getTime() + 50);
    };
    reconcile();
    const visible = () => {
      if (document.visibilityState === 'visible') reconcile();
    };
    // Native tray hide/show does not change document visibility or focus in
    // every case, so a sleep/wake or clock jump while hidden to the tray
    // would otherwise wait for the pre-sleep midnight timer (scheduled
    // against the old clock) to fire.
    const nativeVisible = () => {
      reconcile();
    };
    const unsubscribe = subscribeVisibility(nativeVisible);
    window.addEventListener('focus', reconcile);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('focus', reconcile);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return day;
}
