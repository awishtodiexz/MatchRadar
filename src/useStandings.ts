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
  const forceNext = useRef(false);
  const cachedByLeague = useRef<Partial<Record<Competition, LeagueTable>>>({});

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
    const force = forceNext.current;
    forceNext.current = false;
    const cached = cachedByLeague.current[league] ?? null;
    setState((prev) => ({
      league,
      data: prev.league === league ? (prev.data ?? cached) : cached,
      loading: true,
      error: null,
    }));
    void invoke<LeagueTable>('get_standings', { league, force })
      .then((table) => {
        if (disposed) return;
        if (!serves(table, league)) {
          setState((prev) => ({
            league,
            data: prev.league === league ? prev.data : (cachedByLeague.current[league] ?? null),
            loading: false,
            error: foreignAnswer,
          }));
          return;
        }
        cachedByLeague.current[league] = table;
        setState({ league, data: table, loading: false, error: table.error ?? null });
      })
      .catch((err) => {
        if (!disposed) {
          const message = typeof err === 'string' ? err : 'Could not load standings.';
          setState((prev) => ({
            league,
            data: prev.league === league ? prev.data : (cachedByLeague.current[league] ?? null),
            loading: false,
            error: message,
          }));
        }
      });
    let timer: ReturnType<typeof setInterval> | undefined;
    if (hasLive) {
      timer = setInterval(() => {
        if (isAppVisible()) setNonce((n) => n + 1);
      }, 60_000);
    }
    const unsubscribe = subscribeVisibility(() => {
      if (hasLive && isAppVisible()) setNonce((n) => n + 1);
    });
    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      unsubscribe();
    };
  }, [active, league, hasLive, nonce]);

  const visible =
    state.league === league
      ? state
      : { league, data: cachedByLeague.current[league] ?? null, loading: active, error: null };
  return {
    ...visible,
    retry: () => {
      forceNext.current = true;
      setNonce((n) => n + 1);
    },
  };
}
