import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { isDisallowedGoal } from './components/matchEventKinds';
import { isAppVisible, subscribeVisibility } from './windowVisibility';
export interface MatchScorer {
  teamId: string;
  teamName: string;
  name: string;
  minute: string;
  ownGoal: boolean;
  penalty: boolean;
}
export interface MatchSummary {
  matchId: string;
  matchState?: string | null;
  updatedAt: string;
  stale: boolean;
  error: string | null;
  venue: string | null;
  venueCity?: string | null;
  referee?: string | null;
  capacity?: number | null;
  statisticsNote?: string | null;
  events: Array<{
    id: string;
    minute: string;
    period: number;
    seconds: number;
    kind: string;
    text: string;
    teamId: string | null;
    participants?: string[];
    shortText?: string | null;
    reason?: string | null;
  }>;
  statistics: Array<{ teamId: string; name: string; label: string; value: string }>;
  players: Array<{
    teamId: string;
    name: string;
    shortName?: string | null;
    position: string;
    starter: boolean;
    jersey?: string | null;
    formationPlace?: number | null;
    subbedIn?: boolean;
    subbedOut?: boolean;
  }>;
  coaches?: Array<{ teamId: string; name: string }>;
  territory?: {
    minutes: Array<{ teamId: string; period: number; minute: number; finalThird: number; inBox: number }>;
  } | null;
  scorers?: MatchScorer[];
  substitutions?: Array<{ teamId: string; playerIn: string; playerOut: string; minute: string }>;
  formations?: Record<string, string>;
  attendance?: number | null;
  form?: Record<
    string,
    Array<{
      opponent: string;
      opponentId: string;
      result: string;
      score: string;
      atHome: boolean;
      date?: string | null;
    }>
  >;
  leaders?: Array<{
    teamId: string;
    category: string;
    name: string;
    jersey?: string | null;
    position: string;
    value: string;
    athleteId?: string | null;
    apps?: number | null;
  }>;
  /** ESPN header.season.name, e.g. "2026-27 English Premier League". */
  seasonName?: string | null;
  /** Only when ESPN supplies a week number; soccer summaries usually do not. */
  matchweek?: number | null;
  /** Deduplicated TV/streaming network names. */
  broadcasts?: string[];
  /** ESPN reports temperature in Fahrenheit. */
  weather?: { temperatureF?: number | null; condition?: string | null } | null;
  /** Percentages normalised to sum to 100. source 'odds' = implied from bookmaker moneylines. */
  predictor?: { home: number; draw: number; away: number; source: 'espn' | 'odds'; provider?: string | null } | null;
  /** Table rows for the two clubs in this match only. */
  standings?: Array<{ teamId: string; rank: number; points: number; played?: number | null }>;
}
type SummaryState = { id: string; data: MatchSummary | null; loading: boolean; error: string | null };
export function useMatchSummary(id: string, active: boolean, finished = false, kickoff?: string) {
  const [state, setState] = useState<SummaryState>({ id, data: null, loading: true, error: null });
  const [retry, setRetry] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const forceRead = useRef<() => void>(() => {});
  useEffect(() => {
    let disposed = false;
    let generation = 0;
    let inFlight = false;
    let manual = false;
    let settledFinal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let spinner: ReturnType<typeof setTimeout> | undefined;
    const native = isTauri();
    setRefreshing(false);
    setState((old) => ({
      id,
      data: old.id === id ? old.data : null,
      loading: native,
      error: !native ? 'Match details are available in the desktop app.' : null,
    }));
    const read = async (force = false) => {
      if (!native || disposed || !isAppVisible() || (force ? manual : inFlight)) return;
      clearTimeout(timer);
      const request = ++generation;
      const current = () => !disposed && request === generation;
      const started = Date.now();
      inFlight = true;
      if (force) {
        manual = true;
        setRefreshing(true);
      }
      try {
        const data = await invoke<MatchSummary>('get_match_details', force ? { id, force } : { id });
        if (!current()) return;
        if (data.matchId !== id) throw new Error('Summary identity mismatch');
        settledFinal = finished && data.matchState === 'post' && !data.stale && !data.error;
        const events = data.events.map((event) =>
          isDisallowedGoal(event) ? { ...event, kind: 'goal-disallowed' } : event,
        );
        setState({ id, data: { ...data, events }, loading: false, error: data.error });
      } catch {
        if (current()) {
          settledFinal = false;
          setState((old) => ({
            ...old,
            data: old.data ? { ...old.data, stale: true } : null,
            loading: false,
            error: old.data ? 'Latest match details unavailable.' : 'Match details unavailable.',
          }));
        }
      } finally {
        if (current()) {
          inFlight = false;
          if (force)
            spinner = setTimeout(
              () => {
                manual = false;
                setRefreshing(false);
              },
              Math.max(0, 600 - (Date.now() - started)),
            );
          if (!settledFinal && isAppVisible()) {
            const kickoffMs = kickoff ? Date.parse(kickoff) : Number.NaN;
            const untilKickoff = Number.isFinite(kickoffMs) ? kickoffMs - Date.now() : Number.POSITIVE_INFINITY;
            const preMatchSoon = !active && !finished && untilKickoff >= -600_000 && untilKickoff <= 5_400_000;
            const interval = active || finished ? 20_000 : preMatchSoon ? 60_000 : 300_000;
            timer = setTimeout(() => void read(), interval);
          }
        }
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      if (isAppVisible() && !settledFinal) void read();
    };
    forceRead.current = () => void read(true);
    void read();
    const unsubscribe = subscribeVisibility(visibility);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(spinner);
      unsubscribe();
    };
  }, [id, active, finished, kickoff, retry]);
  const visible = state.id === id ? state : { id, data: null, loading: true, error: null };
  return { ...visible, retry: () => setRetry((n) => n + 1), refresh: () => forceRead.current(), refreshing };
}
