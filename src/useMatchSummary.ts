import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { isDisallowedGoal } from './components/matchEventKinds';
import { isAppVisible, subscribeVisibility } from './windowVisibility';
import type { Match } from './types';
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
    benchDismissal?: boolean;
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
interface SummaryPollIntervals {
  liveMs: number;
  halftimeMs: number;
  settlingMs: number;
  preMatchSoonMs: number;
  scheduledMs: number;
  errorBackoffMs: number[];
}
const DEFAULT_SUMMARY_POLL_INTERVALS: SummaryPollIntervals = {
  // 15s stays well above ESPN's ~6s CDN TTL and pairs with single-flight + visibility pause.
  liveMs: 15_000,
  halftimeMs: 30_000,
  settlingMs: 20_000,
  preMatchSoonMs: 60_000,
  scheduledMs: 300_000,
  errorBackoffMs: [20_000, 30_000, 60_000],
};
export interface SummaryPollIntervalParams {
  active: boolean;
  finished?: boolean;
  status?: Match['status'];
  kickoff?: string;
  now?: number;
  settledFinal?: boolean;
  consecutiveErrors?: number;
  intervals?: Partial<SummaryPollIntervals>;
}
const TERMINAL_SUMMARY_STATUSES: ReadonlySet<string> = new Set(['postponed', 'cancelled', 'abandoned']);
export const isTerminalSummaryStatus = (status: Match['status'] | string | undefined): boolean =>
  status != null && TERMINAL_SUMMARY_STATUSES.has(status);
export function summaryPollIntervalMs(params: SummaryPollIntervalParams): number {
  if (params.settledFinal || isTerminalSummaryStatus(params.status)) return Number.POSITIVE_INFINITY;
  const intervals = { ...DEFAULT_SUMMARY_POLL_INTERVALS, ...params.intervals };
  const kickoffMs = params.kickoff ? Date.parse(params.kickoff) : Number.NaN;
  const now = params.now ?? Date.now();
  const untilKickoff = Number.isFinite(kickoffMs) ? kickoffMs - now : Number.POSITIVE_INFINITY;
  const preMatchSoon = untilKickoff >= -600_000 && untilKickoff <= 5_400_000;
  let base: number;
  if (params.status === 'halftime') base = intervals.halftimeMs;
  else if (params.finished) base = intervals.settlingMs;
  else if (params.active || params.status === 'live') base = intervals.liveMs;
  else if (preMatchSoon) base = intervals.preMatchSoonMs;
  else base = intervals.scheduledMs;
  const errors = params.consecutiveErrors ?? 0;
  if (errors > 0 && intervals.errorBackoffMs.length > 0) {
    const backoff = intervals.errorBackoffMs[Math.min(errors - 1, intervals.errorBackoffMs.length - 1)];
    base = Math.max(base, backoff);
  }
  return base;
}
export interface UseMatchSummaryOptions {
  status?: Match['status'];
  intervals?: Partial<SummaryPollIntervals>;
}
export function useMatchSummary(
  id: string,
  active: boolean,
  finished = false,
  kickoff?: string,
  options?: UseMatchSummaryOptions,
) {
  const status = options?.status;
  const intervalsRef = useRef(options?.intervals);
  intervalsRef.current = options?.intervals;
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
    let consecutiveErrors = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let spinner: ReturnType<typeof setTimeout> | undefined;
    const native = isTauri();
    setRefreshing(false);
    setState((old) => ({
      id,
      data: old.id === id ? old.data : null,
      // A refetch for the same match (active/finished flip, retry) keeps the
      // retained details on screen instead of flashing a loading state over
      // them; only a first load for this id reports loading.
      loading: native && !(old.id === id && old.data),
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
        consecutiveErrors = 0;
        settledFinal = finished && data.matchState === 'post' && !data.stale && !data.error;
        const events = data.events.map((event) =>
          isDisallowedGoal(event) ? { ...event, kind: 'goal-disallowed' } : event,
        );
        setState({ id, data: { ...data, events }, loading: false, error: data.error });
      } catch {
        if (current()) {
          consecutiveErrors += 1;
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
            const interval = summaryPollIntervalMs({
              active,
              finished,
              status,
              kickoff,
              settledFinal,
              consecutiveErrors,
              intervals: intervalsRef.current,
            });
            if (Number.isFinite(interval)) timer = setTimeout(() => void read(), interval);
          }
        }
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      if (!settledFinal && (!isTerminalSummaryStatus(status) || generation === 0)) void read();
    };
    forceRead.current = () => void read(true);
    void read();
    const unsubscribe = subscribeVisibility(visibility);
    window.addEventListener('online', visibility);
    return () => {
      disposed = true;
      window.removeEventListener('online', visibility);
      // Drop the imperative handle with the effect: a refresh() issued after
      // unmount or an id change must not fire the previous match's request.
      forceRead.current = () => {};
      clearTimeout(timer);
      clearTimeout(spinner);
      unsubscribe();
    };
  }, [id, active, finished, kickoff, retry, status]);
  const visible = state.id === id ? state : { id, data: null, loading: true, error: null };
  return { ...visible, retry: () => setRetry((n) => n + 1), refresh: () => forceRead.current(), refreshing };
}
