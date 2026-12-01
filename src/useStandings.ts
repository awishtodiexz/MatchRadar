import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Competition, LeagueTable } from './types';

interface StandingsState {
  league: Competition;
  data: LeagueTable | null;
  loading: boolean;
  error: string | null;
}

export function useStandings(active: boolean, league: Competition) {
  const [state, setState] = useState<StandingsState>({
    league,
    data: null,
    loading: active,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const forceNext = useRef(false);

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
    setState((prev) => ({
      league,
      data: prev.league === league ? prev.data : null,
      loading: true,
      error: null,
    }));
    void invoke<LeagueTable>('get_standings', { league, force })
      .then((table) => {
        if (!disposed) {
          setState({ league, data: table, loading: false, error: table.error ?? null });
        }
      })
      .catch((err) => {
        if (!disposed) {
          const message = typeof err === 'string' ? err : 'Could not load standings.';
          setState((prev) => ({
            league,
            data: prev.league === league ? prev.data : null,
            loading: false,
            error: message,
          }));
        }
      });
    return () => {
      disposed = true;
    };
  }, [active, league, nonce]);

  const visible = state.league === league ? state : { league, data: null, loading: active, error: null };
  return {
    ...visible,
    retry: () => {
      forceNext.current = true;
      setNonce((n) => n + 1);
    },
  };
}
