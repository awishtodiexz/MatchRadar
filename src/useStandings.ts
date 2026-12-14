import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Competition, LeagueTable } from './types';
import { isAppVisible, subscribeVisibility } from './windowVisibility';

interface StandingsState {
  league: Competition;
  data: LeagueTable | null;
  loading: boolean;
  error: string | null;
}

// Shown instead of a table when the answer cannot be attributed to the league
// that was asked for, so the panel names the situation instead of going blank.
const foreignAnswer = 'Standings for this competition are unavailable right now.';

// A table is only this league's when the bridge says so and the rows are a list.
// A provider fallback, a slot left by another selection or a malformed payload
// would otherwise be rendered under the selected competition.
const serves = (table: LeagueTable | null | undefined, league: Competition): table is LeagueTable =>
  !!table && table.league === league && Array.isArray(table.rows);

export function useStandings(active: boolean, league: Competition, hasLive = false) {
  const [state, setState] = useState<StandingsState>({
    league,
    data: null,
    loading: active,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  // Armed for one specific league: a bare boolean would be consumed by the
  // next league's fetch when a retry and a league switch land in one batch,
  // and would leak past an inactive period into a later activation.
  const forceForLeague = useRef<Competition | null>(null);
  const requests = useRef(new Map<Competition, { promise: Promise<LeagueTable>; forced: boolean }>());
  const cachedByLeague = useRef<Partial<Record<Competition, LeagueTable>>>({});
  const lastLiveLeague = useRef<Competition | null>(null);

  useEffect(() => {
    const finished = lastLiveLeague.current === league && !hasLive;
    lastLiveLeague.current = hasLive ? league : null;
    if (!finished) return;
    forceForLeague.current = league;
    if (!active) return;
    const settle = setTimeout(() => {
      forceForLeague.current = league;
      if (isAppVisible()) setNonce((n) => n + 1);
    }, 60_000);
    return () => clearTimeout(settle);
  }, [active, league, hasLive]);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const native = isTauri();
    if (!native) {
      setState({
        league,
        data: null,
        loading: false,
        error: 'League standings are available in the desktop app.',
      });
      return;
    }
    const force = forceForLeague.current === league;
    if (force) forceForLeague.current = null;
    const cached = cachedByLeague.current[league] ?? null;
    setState((prev) => ({
      league,
      data: prev.league === league ? (prev.data ?? cached) : cached,
      loading: true,
      error: null,
    }));
    const pending = requests.current;
    let request = pending.get(league);
    if (!request || (force && !request.forced)) {
      const fetch = () => invoke<LeagueTable>('get_standings', { league, force });
      const promise = request ? request.promise.then(fetch, fetch) : fetch();
      request = { promise, forced: force };
      pending.set(league, request);
    }
    const { promise } = request;
    void promise
      .then((table) => {
        if (!serves(table, league)) throw foreignAnswer;
        cachedByLeague.current[league] = table;
        if (!disposed) setState({ league, data: table, loading: false, error: table.error ?? null });
      })
      .catch((err: unknown) => {
        if (disposed) return;
        setState({
          league,
          data: cachedByLeague.current[league] ?? null,
          loading: false,
          error: typeof err === 'string' ? err : 'Could not load standings.',
        });
      })
      .finally(() => {
        if (pending.get(league)?.promise === promise) pending.delete(league);
      });
    const refresh = () => {
      if (isAppVisible()) setNonce((n) => n + 1);
    };
    const timer = setInterval(refresh, hasLive ? 60_000 : 900_000);
    const unsubscribe = subscribeVisibility(refresh);
    window.addEventListener('online', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      unsubscribe();
      window.removeEventListener('online', refresh);
    };
  }, [active, league, hasLive, nonce]);

  const visible =
    state.league === league
      ? state
      : { league, data: cachedByLeague.current[league] ?? null, loading: active, error: null };
  return {
    ...visible,
    retry: () => {
      // The effect returns before consuming the armed force while inactive,
      // so a retry with no active table must not arm a later fetch.
      if (!active) return;
      forceForLeague.current = league;
      setNonce((n) => n + 1);
    },
  };
}
