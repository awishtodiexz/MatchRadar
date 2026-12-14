import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { competitionLeagues, competitionSlug } from './freshness';
import { competitionViewKey } from './leagues';
import { isAppVisible, subscribeVisibility } from './windowVisibility';
import type { CompetitionView, LeagueResults, Match } from './types';

interface RecentResults {
  matches: Match[];
  updatedAt: string | null;
  error: string | null;
  leagues?: Record<string, LeagueResults>;
}
const empty: RecentResults = { matches: [], updatedAt: null, error: null, leagues: {} };
const REFRESH_MS = 300000;

export function useRecentResults(enabled: boolean, view: CompetitionView = 'premierLeague') {
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [attempted, setAttempted] = useState(false);
  // Which competition the retained data belongs to. Switching competition must
  // show a pending state, not a stale "No recent results" empty state, until the
  // new league's request settles.
  const viewKey = competitionViewKey(view);
  const [requestedView, setRequestedView] = useState<string | null>(null);
  const attemptedRef = useRef(false);
  // A forced fetch is armed for one specific view. A bare boolean would leak
  // across a competition switch queued in the same batch and force the wrong
  // view (or fire long after a retry pressed while Results was closed).
  const forceForView = useRef<string | null>(null);
  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = (initial: boolean) => {
      if (disposed || inFlight) return;
      if (!isAppVisible()) {
        // Nothing was requested, so this is not an attempt. Keep reporting
        // loading until a real request settles, otherwise the caller shows an
        // empty result for a window it never asked about.
        setLoading(false);
        return;
      }
      inFlight = true;
      if (initial) setLoading(true);
      const leagues = competitionLeagues(view).map(competitionSlug);
      const force = forceForView.current === viewKey;
      if (force) forceForView.current = null;
      void invoke<RecentResults>('get_recent_results', force ? { leagues, force: true } : { leagues })
        .then((result) => {
          if (!Array.isArray(result?.matches)) throw new Error('Invalid recent results response');
          if (!disposed) {
            setData(result);
            setRequestedView(viewKey);
          }
        })
        .catch(() => {
          if (!disposed) {
            const error = 'Could not load recent results. Cached results remain available.';
            setData((old) => {
              const statuses = { ...old.leagues };
              if (!Object.keys(statuses).length && old.updatedAt)
                statuses['eng.1'] = { updatedAt: old.updatedAt, error: old.error };
              for (const league of leagues) statuses[league] = { ...statuses[league], error };
              return { ...old, error, leagues: statuses };
            });
            setRequestedView(viewKey);
          }
        })
        .finally(() => {
          inFlight = false;
          if (disposed) return;
          if (!attemptedRef.current) {
            attemptedRef.current = true;
            setAttempted(true);
          }
          setLoading(false);
        });
    };
    const stopPolling = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    const startPolling = () => {
      if (!timer) timer = setInterval(() => load(false), REFRESH_MS);
    };
    const visible = () => {
      if (isAppVisible() && enabled) {
        load(false);
        startPolling();
      } else stopPolling();
    };
    let unsubscribe: (() => void) | undefined;
    if (enabled) {
      load(!attemptedRef.current);
      if (isAppVisible()) startPolling();
      unsubscribe = subscribeVisibility(visible);
    } else setLoading(false);
    return () => {
      disposed = true;
      stopPolling();
      unsubscribe?.();
    };
    // `viewKey` is the canonical key for `view`, preventing array-identity re-fetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, revision, viewKey]);
  const pendingView = requestedView !== null && requestedView !== viewKey;
  return {
    data: enabled ? data : empty,
    loading: enabled && (loading || !attempted || pendingView),
    retry: () => {
      // A retry pressed while Results is closed has no target; arming it
      // would force-bypass the cache on some later open.
      if (!enabled) return;
      forceForView.current = viewKey;
      setLoading(true);
      setRevision((n) => n + 1);
    },
  };
}
