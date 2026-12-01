import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import ChevronDown from 'lucide-react/icons/chevron-down';
import Maximize2 from 'lucide-react/icons/maximize-2';
import Minimize2 from 'lucide-react/icons/minimize-2';
import Pin from 'lucide-react/icons/pin';
import Radio from 'lucide-react/icons/radio';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Search from 'lucide-react/icons/search';
import Settings2 from 'lucide-react/icons/settings-2';
import Star from 'lucide-react/icons/star';
import X from 'lucide-react/icons/x';
import { groupFixtures, isInProgress, isLive } from './fixtures';
import {
  competitionLeagues,
  competitionName,
  competitionSlug,
  competitionStatus,
  rateLimitedUntil,
  resultsStatus,
  updateStatus,
} from './freshness';
import { useApp } from './store';
import { useLocalDay } from './useLocalDay';
import { useTickerMode } from './useTickerMode';
import { useNotificationNavigation } from './useNotificationNavigation';
import { useRecentResults } from './useRecentResults';
import { useStandings } from './useStandings';
import { mergeResults, matchesView } from './matchViews';
import { liveEmptyState } from './emptyState';
import type { MatchView } from './matchViews';
import type { Competition, Match, Team } from './types';
import { dateLabel, matchButtonId, relativeAge, setPreferredTimeFormat, timeLabel } from './presentation';
import { useNow } from './countdown';
import { SCORE_CHANGE_MS, trackScores } from './scoreTracking';
import type { ScoreTracking } from './scoreTracking';
import { MatchCard } from './components/MatchCard';
import { MatchDetails } from './components/MatchDetails';
import { SettingsPanel } from './components/SettingsPanel';
import { CompetitionPicker } from './components/CompetitionPicker';
import { CompetitionMark } from './components/WidgetUi';
import { TickerView } from './components/TickerView';
import { StandingsTable } from './components/StandingsTable';
import { OnboardingCard } from './components/OnboardingCard';
import { tickerMatches } from './ticker';
import { teamCode } from './teams';
import { setNativeVisible } from './windowVisibility';
import type { MatchDetailsHandle } from './components/MatchDetails';
import type { MatchMemory } from './matchMemory';

const VIEWS = ['All', 'Live', 'Upcoming', 'Results', 'Table'] as const;
const SHORTCUT_NOTICE_KEY = 'matchradar.shortcutNoticeShown';
const SHORTCUT_MESSAGE =
  'Ctrl+Shift+M is used by another app, so the MatchRadar shortcut is off. Open the widget from the tray icon instead.';
const followsTeam = (match: Match, favorites: string[]) =>
  favorites.includes(match.home.id) || favorites.includes(match.away.id);
const leagueOrder: Competition[] = ['premierLeague', 'championsLeague'];
const groupMatchesByLeague = (matches: Match[]) =>
  leagueOrder
    .map((league) => ({ league, matches: matches.filter((match) => match.league === league) }))
    .filter((group) => group.matches.length > 0);
const stepLabel = (match: Match) =>
  match.status === 'scheduled'
    ? `${match.home.name} v ${match.away.name}, ${timeLabel(match.kickoff)}`
    : `${match.home.name} ${match.homeScore ?? '–'}–${match.awayScore ?? '–'} ${match.away.name}`;

export default function App() {
  const { snapshot, loading, load, refresh, save, error, opacityPreview } = useApp();
  const [view, setView] = useState<'home' | 'settings' | 'detail'>('home');
  const [themeHint] = useState<'dark' | 'light'>(() => {
    try {
      const theme = localStorage.getItem('matchradar.theme');
      if (theme === 'light' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: light)').matches))
        return 'light';
      return theme === 'dark' || !window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  });
  const [motionHint] = useState(() => {
    try {
      return localStorage.getItem('matchradar.reducedMotion') === 'true';
    } catch {
      return false;
    }
  });
  const [matchView, setMatchView] = useState<MatchView>('All');
  const [matchQuery, setMatchQuery] = useState('');
  const [tableLeagueChoice, setTableLeagueChoice] = useState<Competition>('premierLeague');
  const [selected, setSelected] = useState<Match | null>(null);
  const [openedFromTicker, setOpenedFromTicker] = useState(false);
  const [notificationRequest, setNotificationRequest] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshCooling, setRefreshCooling] = useState(false);
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() =>
    window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  );
  const { ticker, setTickerMode } = useTickerMode();
  const [tickerBrowseId, setTickerBrowseId] = useState<string | null>(null);
  const [tickerPinned, setTickerPinned] = useState<Match | null>(null);
  const detailRefresh = useRef<MatchDetailsHandle>(null);
  const refreshCooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const matchSessions = useRef(new Map<string, MatchMemory>());
  const settingsReturn = useRef<'home' | 'detail'>('home');
  const [detailBusy, setDetailBusy] = useState(false);
  const root = useRef<HTMLElement>(null);
  const matchSearchRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef('settings-control');
  const homeScroll = useRef(0);
  const previousView = useRef(view);
  const wasTicker = useRef(ticker);
  const tickerExitFocus = useRef<null | { target: 'ticker' | 'centre'; attempts: number }>(null);
  const notificationFocus = useRef(0);
  const recoveryFocus = useRef<HTMLButtonElement | null>(null);
  const [scoreTracking, setScoreTracking] = useState<ScoreTracking>(() => ({
    previousScores: new Map(),
    scoreChanges: {},
  }));
  const { scoreChanges } = scoreTracking;
  const day = useLocalDay();
  const now = useNow(30_000);
  const native = isTauri();
  const settings = snapshot?.settings;
  setPreferredTimeFormat(settings?.timeFormat ?? 'system');
  const allMatches = snapshot?.matches;
  const opacityValue = opacityPreview ?? settings?.opacity ?? 96;
  const panelOpacity = Math.min(100, Math.max(70, opacityValue));
  const competitionView = settings?.competitionView ?? 'premierLeague';
  const competitionMatchesLabel =
    competitionView === 'both' ? 'matches from either competition' : `${competitionName(competitionView)} matches`;
  const historyView = matchView === 'Results';
  const tableView = matchView === 'Table';
  const activeTableLeague: Competition = tableLeagueChoice;
  useEffect(() => {
    if (competitionView !== 'both') setTableLeagueChoice(competitionView);
  }, [competitionView]);
  const recent = useRecentResults(native && !!snapshot, competitionView);
  const standings = useStandings(view === 'home' && !ticker && tableView, activeTableLeague);
  const viewStatus = competitionStatus(snapshot, competitionView);
  const viewResults = resultsStatus(recent.data, competitionView);
  const competitionMatches = useMemo(() => {
    const included = competitionLeagues(competitionView);
    return (allMatches ?? []).filter((m) => included.includes(m.league ?? 'premierLeague'));
  }, [allMatches, competitionView]);
  const sourceMatches = useMemo(() => {
    const included = competitionLeagues(competitionView);
    const results = recent.data.matches.filter(
      (m) => m.status === 'fulltime' && included.includes(m.league ?? 'premierLeague'),
    );
    return mergeResults(results, competitionMatches);
  }, [recent.data.matches, competitionMatches, competitionView]);
  const listError = historyView ? viewResults.error : viewStatus.error;
  const detailMatch = selected
    ? (mergeResults([selected], mergeResults(recent.data.matches, allMatches ?? [])).find(
        (m) => m.id === selected.id,
      ) ?? selected)
    : null;
  const tickerOptions = useMemo(
    () =>
      tickerMatches(
        matchesView(competitionMatches, 'All', settings?.favorites ?? [], settings?.followedOnly),
        settings?.favorites ?? [],
        now.getTime(),
      ),
    [competitionMatches, settings?.favorites, settings?.followedOnly, now],
  );
  const followsTickerFilter = (match: Match) => !settings?.followedOnly || followsTeam(match, settings.favorites);
  const pinnedMatch =
    tickerPinned && followsTickerFilter(tickerPinned)
      ? (allMatches?.find((match) => match.id === tickerPinned.id) ?? { ...tickerPinned, scoreStale: true })
      : null;
  const tickerMatch =
    pinnedMatch ??
    tickerOptions.find((match) => match.id === tickerBrowseId) ??
    (view === 'detail' && detailMatch && followsTickerFilter(detailMatch) ? detailMatch : null) ??
    tickerOptions[0] ??
    null;
  const tickerChoices =
    tickerMatch && !tickerOptions.some((match) => match.id === tickerMatch.id)
      ? [tickerMatch, ...tickerOptions]
      : tickerOptions;
  const tickerIndex = Math.max(
    0,
    tickerChoices.findIndex((match) => match.id === tickerMatch?.id),
  );
  const cycleTicker = (direction: number) => {
    const index = tickerChoices.findIndex((match) => match.id === tickerMatch?.id);
    const next = tickerChoices[(index + direction + tickerChoices.length) % tickerChoices.length];
    if (next) {
      if (pinnedMatch) setTickerPinned(next);
      else setTickerBrowseId(next.id);
    }
  };
  const rememberHome = useCallback(() => {
    homeScroll.current = root.current?.querySelector('.match-list')?.scrollTop ?? 0;
  }, []);
  const back = () => {
    if (view === 'detail') setOpenedFromTicker(false);
    setView(view === 'settings' ? settingsReturn.current : 'home');
  };
  const openSettings = () => {
    if (!settings) return;
    if (view === 'home') {
      rememberHome();
      restoreFocus.current = 'settings-control';
    }
    settingsReturn.current = view === 'detail' ? 'detail' : 'home';
    setView('settings');
  };
  const openMatch = useCallback(
    (match: Match) => {
      rememberHome();
      restoreFocus.current = matchButtonId(match.id);
      setOpenedFromTicker(false);
      setSelected(match);
      setView('detail');
    },
    [rememberHome],
  );
  const toggleFollowTeam = (team: Team) => {
    if (!settings) return;
    const following = settings.favorites.includes(team.id);
    const favorites = following ? settings.favorites.filter((id) => id !== team.id) : [...settings.favorites, team.id];
    const favoriteClubs = { ...(settings.favoriteClubs ?? {}) };
    if (following) delete favoriteClubs[team.id];
    else favoriteClubs[team.id] = team;
    void save({ favorites, favoriteClubs });
  };
  useNotificationNavigation(native, (target) => {
    homeScroll.current = root.current?.querySelector('.match-list')?.scrollTop ?? homeScroll.current;
    void setTickerMode(false);
    if (target.match) {
      matchSessions.current.delete(target.match.id);
      setNotificationRequest(target.requestId);
      notificationFocus.current = target.requestId;
      restoreFocus.current = matchButtonId(target.match.id);
      setOpenedFromTicker(false);
      setSelected(target.match);
      setView('detail');
      void load();
    } else {
      setSelected(null);
      setView('home');
      if (target.matchId)
        useApp.setState({
          error:
            'This notification’s match is no longer in the local fixture cache. Refresh matches to check availability.',
        });
    }
  });
  useEffect(() => {
    setSelected((current) => {
      if (!current) return current;
      const fresh = allMatches?.find((m) => m.id === current.id);
      if (fresh) return fresh;
      const missing = current.status !== 'fulltime' && (allMatches != null || isInProgress(current));
      return missing && !current.scoreStale ? { ...current, scoreStale: true } : current;
    });
  }, [allMatches]);
  useEffect(() => {
    if (!allMatches) return;
    const at = Date.now();
    setScoreTracking((current) => trackScores(allMatches, current, at));
  }, [allMatches, now]);
  useEffect(() => {
    setTickerPinned((current) => {
      if (!current) return current;
      const fresh = allMatches?.find((match) => match.id === current.id);
      if (fresh) return fresh;
      return current.scoreStale ? current : { ...current, scoreStale: true };
    });
  }, [allMatches]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setNativeVisible(true);
      if (refreshCooldownTimer.current) clearTimeout(refreshCooldownTimer.current);
    };
  }, []);
  useEffect(() => {
    if (!native) {
      void load();
      return;
    }
    let disposed = false;
    let visibilityReceived = false;
    const listeners: Array<() => void> = [];
    const registrations = [
      listen('snapshot-updated', () => {
        void load();
      }),
      listen('open-settings', () => {
        homeScroll.current = root.current?.querySelector('.match-list')?.scrollTop ?? homeScroll.current;
        if (previousView.current !== 'settings')
          settingsReturn.current = previousView.current === 'detail' ? 'detail' : 'home';
        if (previousView.current === 'home') restoreFocus.current = 'settings-control';
        setView('settings');
        void setTickerMode(false);
      }),
      listen('shortcut-unavailable', () => {
        let shown = false;
        try {
          shown = localStorage.getItem(SHORTCUT_NOTICE_KEY) === '1';
          localStorage.setItem(SHORTCUT_NOTICE_KEY, '1');
        } catch {
          /* Storage unavailable: show the notice this session. */
        }
        if (!shown) useApp.setState({ error: SHORTCUT_MESSAGE });
      }),
      listen<boolean>('window-visibility', (event) => {
        visibilityReceived = true;
        setNativeVisible(Boolean(event.payload));
      }),
    ].map((registration) =>
      registration.then((unlisten) => {
        if (disposed) unlisten();
        else listeners.push(unlisten);
        return unlisten;
      }),
    );
    const reconcileInitialVisibility = () => {
      try {
        const win = getCurrentWindow();
        if (typeof win?.isVisible !== 'function') return;
        void win
          .isVisible()
          .then((visible) => {
            if (!disposed && !visibilityReceived && typeof visible === 'boolean') setNativeVisible(visible);
          })
          .catch(() => {});
      } catch {
        /* Native window metadata is unavailable outside the desktop webview. */
      }
    };
    void Promise.all(registrations)
      .then(() => {
        if (!disposed) {
          reconcileInitialVisibility();
          void load();
        }
      })
      .catch(() => {
        useApp.setState({ error: 'Could not subscribe to desktop updates.' });
        if (!disposed) {
          reconcileInitialVisibility();
          void load();
        }
      });
    return () => {
      disposed = true;
      listeners.forEach((fn) => fn());
      listeners.length = 0;
    };
  }, [load, native, setTickerMode]);
  useEffect(() => {
    const leftTicker = wasTicker.current && !ticker;
    const enteredTicker = !wasTicker.current && ticker;
    wasTicker.current = ticker;
    if (ticker) {
      if (enteredTicker) tickerExitFocus.current = null;
      return;
    }
    if (previousView.current === view && !leftTicker) return;
    previousView.current = view;
    if (view === 'home') {
      const list = root.current?.querySelector('.match-list');
      if (list) list.scrollTop = homeScroll.current;
    }
    if (tickerExitFocus.current) {
      const plan = tickerExitFocus.current;
      plan.attempts += 1;
      const target = root.current?.querySelector<HTMLElement>(
        plan.target === 'centre' ? '.match-centre > .centre-tabs [aria-selected="true"]' : '[aria-label="Ticker mode"]',
      );
      if (target || plan.attempts >= 2) {
        tickerExitFocus.current = null;
        (target ?? document.getElementById('settings-control'))?.focus({ preventScroll: true });
      }
      return;
    }
    if (view === 'home') {
      (document.getElementById(restoreFocus.current) ?? document.getElementById('settings-control'))?.focus({
        preventScroll: true,
      });
    } else root.current?.querySelector<HTMLElement>('[data-view-heading]')?.focus();
  }, [ticker, view]);
  useEffect(() => {
    if (error !== SHORTCUT_MESSAGE) return;
    const timer = setTimeout(() => {
      if (useApp.getState().error === SHORTCUT_MESSAGE) useApp.setState({ error: null });
    }, 12_000);
    return () => clearTimeout(timer);
  }, [error]);
  useEffect(() => {
    homeScroll.current = 0;
    if (view !== 'home') return;
    const list = root.current?.querySelector<HTMLElement>('.match-list');
    if (list) list.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competitionView, matchView, settings?.followedOnly, matchQuery]);
  useEffect(() => {
    setTickerPinned(null);
    setTickerBrowseId(null);
  }, [competitionView, settings?.followedOnly]);
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!preference) return;
    const changed = () => setSystemTheme(preference.matches ? 'light' : 'dark');
    preference.addEventListener('change', changed);
    return () => preference.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    if (ticker || view !== 'detail' || !selected || !notificationFocus.current) return;
    const timer = setTimeout(() => {
      notificationFocus.current = 0;
      const target =
        root.current?.querySelector<HTMLElement>('.match-centre [role="tab"][aria-selected="true"]') ??
        root.current?.querySelector<HTMLElement>('[data-view-heading]');
      target?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [ticker, view, selected, notificationRequest]);

  const queryNeedle = matchQuery.trim().toLocaleLowerCase();
  const viewMatches = useMemo(() => {
    const base = matchesView(
      sourceMatches ?? [],
      matchView,
      settings?.favorites ?? [],
      settings?.followedOnly ?? false,
    );
    if (!queryNeedle) return base;
    return base.filter((m) =>
      [m.home.name, m.away.name, teamCode(m.home), teamCode(m.away), m.competition].some((value) =>
        value.toLocaleLowerCase().includes(queryNeedle),
      ),
    );
  }, [sourceMatches, matchView, settings?.favorites, settings?.followedOnly, queryNeedle]);
  const matches = viewMatches;
  const groups = useMemo(
    () =>
      groupFixtures(matches, historyView ? [] : (settings?.favorites ?? []), day, historyView ? 'results' : 'fixtures'),
    [matches, settings?.favorites, day, historyView],
  );
  const orderedMatches = useMemo(() => groups.flatMap((group) => group.matches), [groups]);
  const selectedIndex = selected ? orderedMatches.findIndex((m) => m.id === selected.id) : -1;

  const viewCounts = useMemo(() => {
    const favorites = settings?.favorites ?? [];
    if (!snapshot) return {};
    const counts: Partial<Record<MatchView, number>> = {};
    for (const name of VIEWS) {
      if (name === 'Table') continue;
      const count = matchesView(sourceMatches, name, favorites, settings?.followedOnly).length;
      if (name !== 'Results' || count || !viewResults.error || viewResults.updatedAt) counts[name] = count;
    }
    return counts;
  }, [sourceMatches, settings?.favorites, settings?.followedOnly, snapshot, viewResults.error, viewResults.updatedAt]);
  const live = competitionMatches.filter(isInProgress).length;
  const savedLive = competitionMatches.some((m) => isInProgress(m) && m.scoreStale);
  const confirmedLive = competitionMatches.some((m) => isInProgress(m) && !m.scoreStale);
  const unchecked = snapshot?.leagueStatus
    ? competitionLeagues(competitionView).some((league) => !snapshot.leagueStatus?.[competitionSlug(league)]?.updatedAt)
    : !viewStatus.updatedAt;
  const feedUnavailable = !snapshot && !loading;
  const fixturesUnconfirmed =
    !feedUnavailable &&
    !competitionMatches.length &&
    !viewStatus.updatedAt &&
    !viewStatus.fixtureUpdatedAt &&
    !viewStatus.error &&
    (snapshot?.leagueStatus != null || !!allMatches?.length || (!snapshot?.updatedAt && !snapshot?.fixtureUpdatedAt));
  const scoresUnconfirmed = !viewStatus.updatedAt && !viewStatus.error && !viewStatus.scoreError;
  const liveChecking = !feedUnavailable && !live && !savedLive && scoresUnconfirmed;
  const viewEmpty = viewMatches.length === 0;
  const searchEmpty = !!queryNeedle && viewEmpty;
  const followingEmpty = !!settings?.followedOnly && viewEmpty && !searchEmpty;
  const upcomingEmpty = matchView === 'Upcoming' && viewEmpty && !searchEmpty;
  const windowLabel = competitionView === 'both' ? 30 : competitionView === 'championsLeague' ? 30 : 14;
  const selectMatchView = (next: MatchView) => setMatchView(next);
  const showAllMatches = (event: MouseEvent<HTMLButtonElement>) => {
    recoveryFocus.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
    if (searchEmpty) {
      setMatchQuery('');
      return;
    }
    if (settings?.followedOnly) void save({ followedOnly: false });
    else selectMatchView('All');
  };
  const liveStatusUnavailable = !liveChecking && (!!viewStatus.scoreError || unchecked);
  const liveEmpty = liveEmptyState({
    checking: liveChecking,
    scoreError: liveStatusUnavailable,
    savedLive,
    live,
    followedOnly: !!settings?.followedOnly,
    view: matchView,
    competition: competitionView === 'both' ? 'live' : competitionName(competitionView),
    both: competitionView === 'both',
  });
  const waiting = historyView
    ? recent.loading && !matches.length
    : !matches.length &&
      ((matchView === 'All' && recent.loading) ||
        (!competitionMatches.length &&
          (loading ||
            (!!snapshot?.refreshing && !viewStatus.updatedAt && !viewStatus.fixtureUpdatedAt && !viewStatus.error))));
  const checkingFixtures = !historyView && !waiting && fixturesUnconfirmed && matchView !== 'Live';
  const emptyTitle = searchEmpty
    ? `No matches for “${matchQuery.trim()}”`
    : feedUnavailable
      ? 'Unable to load matches'
      : checkingFixtures
        ? competitionView === 'both'
          ? 'Checking fixtures'
          : `Checking ${competitionName(competitionView)} fixtures`
        : (liveEmpty?.title ??
          (listError
            ? historyView
              ? 'Unable to update results'
              : viewStatus.partial
                ? 'Some updates are unavailable'
                : 'Unable to update matches'
            : followingEmpty
              ? 'No matches involving followed clubs'
              : upcomingEmpty
                ? 'No upcoming matches'
                : historyView
                  ? 'No recent results'
                  : viewEmpty
                    ? 'No fixtures in this window'
                    : 'No matches'));
  const emptyMessage = searchEmpty
    ? 'Try another club name or clear the search filter.'
    : feedUnavailable
      ? (error ?? 'The widget’s saved fixtures could not be loaded. Try again in a moment.')
      : checkingFixtures
        ? 'Fixtures will appear when the first check completes.'
        : (liveEmpty?.message ??
          (listError
            ? historyView
              ? 'Could not update results. Any saved results remain available.'
              : viewStatus.partial
                ? 'Available data was saved, but some updates could not be confirmed.'
                : 'Could not update the feed. Any saved fixtures remain available.'
            : followingEmpty
              ? settings?.favorites.length
                ? 'Your followed clubs have no matches in this competition window.'
                : 'Follow a club in Settings to see its matches here.'
              : upcomingEmpty
                ? `No ${competitionMatchesLabel} are scheduled in the next ${windowLabel} days.`
                : historyView
                  ? `No completed ${competitionMatchesLabel} were found recently.`
                  : `No ${competitionMatchesLabel} are available for the next ${windowLabel} days.`));
  const emptyAction = searchEmpty
    ? 'clear-search'
    : feedUnavailable
      ? !native && error === 'Match data is available in the desktop app.'
        ? null
        : 'retry'
      : checkingFixtures
        ? null
        : liveEmpty?.canShowAll || followingEmpty || upcomingEmpty
          ? 'show'
          : (liveEmpty && liveStatusUnavailable) || listError
            ? 'retry'
            : null;
  const liveEmptyWithNext =
    matchView === 'Live' &&
    viewEmpty &&
    !searchEmpty &&
    !feedUnavailable &&
    !checkingFixtures &&
    !liveChecking &&
    !liveStatusUnavailable &&
    !listError;
  const upNextMatches = useMemo(() => {
    if (!liveEmptyWithNext) return [];
    const favorites = settings?.favorites ?? [];
    return competitionMatches
      .filter((match) => match.status === 'scheduled')
      .filter((match) => Date.parse(match.kickoff) >= now.getTime() - 60_000)
      .filter((match) => !settings?.followedOnly || followsTeam(match, favorites))
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || a.id.localeCompare(b.id))
      .slice(0, 3);
  }, [liveEmptyWithNext, competitionMatches, settings?.favorites, settings?.followedOnly, now]);
  const busy = refreshing || !!snapshot?.refreshing;
  useEffect(() => {
    if (busy || !refreshCooling || (!viewStatus.error && !error)) return;
    if (refreshCooldownTimer.current) {
      clearTimeout(refreshCooldownTimer.current);
      refreshCooldownTimer.current = null;
    }
    setRefreshCooling(false);
  }, [busy, refreshCooling, viewStatus.error, error]);
  const listComplete =
    !waiting &&
    !!matches.length &&
    matchView !== 'Live' &&
    !tableView &&
    !queryNeedle &&
    !listError &&
    (historyView ? !recent.loading : !viewStatus.partial);
  const refreshSpinning =
    view === 'detail'
      ? busy || detailBusy
      : view === 'home' && tableView
        ? standings.loading
        : view === 'home' && historyView
          ? recent.loading
          : busy;
  const refreshBusy =
    refreshSpinning || (view !== 'detail' && !(view === 'home' && (historyView || tableView)) && refreshCooling);
  const refreshLabel =
    view === 'detail'
      ? 'Refresh match details and scores'
      : view === 'home' && tableView
        ? 'Refresh league table'
        : view === 'home' && historyView
          ? 'Refresh results'
          : 'Refresh fixtures and scores';
  const status = updateStatus(snapshot, competitionView);
  const limitedUntil = rateLimitedUntil(snapshot);
  const statusLabel = feedUnavailable ? 'Offline' : status.label;
  const livePolling =
    view === 'detail' && detailMatch
      ? isLive(detailMatch) && !detailMatch.scoreStale
      : competitionMatches.some((match) => isLive(match) && !match.scoreStale);
  const liveConnection = livePolling && viewStatus.updatedAt && !limitedUntil && !viewStatus.error;
  const statusAge = status.timestamp ? now.getTime() - Date.parse(status.timestamp) : Number.POSITIVE_INFINITY;
  const staleDuringLive = livePolling && Number.isFinite(statusAge) && statusAge > 150_000;
  const statusAbsolute = status.timestamp ? `${dateLabel(status.timestamp)} ${timeLabel(status.timestamp)}` : undefined;
  const statusTime = status.timestamp
    ? limitedUntil
      ? timeLabel(status.timestamp)
      : relativeAge(status.timestamp, now.getTime())
    : undefined;
  const doRefresh = async () => {
    setRefreshing(true);
    try {
      return await refresh();
    } finally {
      setRefreshing(false);
    }
  };
  const refreshCurrent = () => {
    if (view === 'detail') {
      detailRefresh.current?.refresh();
      void doRefresh();
    } else if (view === 'home' && tableView) {
      standings.retry();
    } else if (view === 'home' && historyView) {
      recent.retry();
    } else if (!refreshCooling) {
      if (view === 'home' && matchView === 'All' && native) recent.retry();
      void doRefresh().then((ok) => {
        if (!ok || !mounted.current) return;
        if (refreshCooldownTimer.current) clearTimeout(refreshCooldownTimer.current);
        setRefreshCooling(true);
        refreshCooldownTimer.current = setTimeout(() => {
          refreshCooldownTimer.current = null;
          setRefreshCooling(false);
        }, 15_000);
      });
    }
  };
  const retryFeed = (event: MouseEvent<HTMLButtonElement>) => {
    recoveryFocus.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
    if (feedUnavailable) {
      void doRefresh();
      return;
    }
    if (historyView) recent.retry();
    else void doRefresh();
  };
  useEffect(() => {
    if (view !== 'home') {
      recoveryFocus.current = null;
      return;
    }
    const trigger = recoveryFocus.current;
    if (!trigger || busy || (historyView && recent.loading)) return;
    recoveryFocus.current = null;
    if (document.activeElement !== trigger && document.activeElement !== document.body) return;
    if (trigger.isConnected) {
      trigger.focus({ preventScroll: true });
      return;
    }
    const list = root.current?.querySelector<HTMLElement>('.match-list');
    const target = matches.length
      ? list?.querySelector<HTMLElement>('.match-open')
      : !feedUnavailable && !listError
        ? list?.querySelector<HTMLElement>('.centre-tabs button[aria-pressed="true"]')
        : null;
    target?.focus({ preventScroll: true });
  }, [busy, matches.length, matchView, view, listError, error, historyView, recent.loading, feedUnavailable]);
  const toggleTicker = async () => {
    const next = !ticker;
    if (next && view === 'home') rememberHome();
    if (!next) tickerExitFocus.current = { target: view === 'detail' ? 'centre' : 'ticker', attempts: 0 };
    if (!(await setTickerMode(next))) {
      tickerExitFocus.current = null;
      return;
    }
  };
  const openFromTicker = async () => {
    const match = tickerMatch;
    if (!match) return;
    tickerExitFocus.current = { target: 'centre', attempts: 0 };
    if (!(await setTickerMode(false))) {
      tickerExitFocus.current = null;
      return;
    }
    restoreFocus.current = matchButtonId(match.id);
    setOpenedFromTicker(true);
    setSelected(match);
    setView('detail');
  };
  const returnToTicker = async () => {
    setOpenedFromTicker(false);
    await setTickerMode(true);
  };
  const stepMatch = (direction: 1 | -1) => {
    const index = orderedMatches.findIndex((match) => match.id === selected?.id);
    const next = index < 0 ? undefined : orderedMatches[index + direction];
    if (!next) return false;
    restoreFocus.current = matchButtonId(next.id);
    setSelected(next);
    setTimeout(
      () =>
        (
          root.current?.querySelector<HTMLElement>('.match-centre [role="tab"][aria-selected="true"]') ??
          root.current?.querySelector<HTMLElement>('[data-view-heading]')
        )?.focus({ preventScroll: true }),
      0,
    );
    return true;
  };
  const hideWindow = () => {
    if (!native) return;
    void invoke('hide_to_tray')
      .then(() => setNativeVisible(false))
      .catch(() =>
        getCurrentWindow()
          .hide()
          .then(() => setNativeVisible(false))
          .catch(() => useApp.setState({ error: 'Could not hide the widget.' })),
      );
  };
  const contextMenu = (event: MouseEvent) => {
    const target = event.target;
    if (target instanceof Element) {
      if (target.closest('input, textarea, select, [data-copyable]')) return;
      const editable = target.closest('[contenteditable]')?.getAttribute('contenteditable')?.toLowerCase();
      if (editable === '' || editable === 'true' || editable === 'plaintext-only') return;
    }
    event.preventDefault();
  };
  type KeyInput = {
    key: string;
    defaultPrevented: boolean;
    target: EventTarget | null;
    preventDefault: () => void;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
  };
  const keyDown = (event: KeyInput) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLSelectElement)) {
      if (root.current?.querySelector('.alert-menu, .card-menu, .competition-menu')) {
        event.preventDefault();
        return;
      }
      if (ticker) {
        event.preventDefault();
        void toggleTicker();
      } else if (view !== 'home') {
        event.preventDefault();
        back();
      } else if (matchQuery) {
        event.preventDefault();
        setMatchQuery('');
      }
      return;
    }
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      ticker ||
      settings?.singleKeyShortcuts === false
    )
      return;
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
    )
      return;
    if (root.current?.querySelector('.alert-menu, .card-menu, .competition-menu')) return;
    const key = event.key;
    if (view === 'home' && /^[1-5]$/.test(key)) {
      event.preventDefault();
      selectMatchView(VIEWS[Number(key) - 1]);
    } else if ((key === 'r' || key === 'R') && !refreshBusy) {
      event.preventDefault();
      refreshCurrent();
    } else if (key === '/' && view === 'home') {
      event.preventDefault();
      if (tableView) setMatchView('All');
      requestAnimationFrame(() => matchSearchRef.current?.focus());
    } else if (view === 'detail' && (key === '[' || key === ']' || key === 'ArrowLeft' || key === 'ArrowRight')) {
      if (stepMatch(key === ']' || key === 'ArrowRight' ? 1 : -1)) event.preventDefault();
    }
  };
  const latestKeyDown = useRef(keyDown);
  latestKeyDown.current = keyDown;
  useEffect(() => {
    const unfocused = (event: globalThis.KeyboardEvent) => {
      if (event.target === document.body || event.target === document.documentElement) latestKeyDown.current(event);
    };
    window.addEventListener('keydown', unfocused);
    return () => window.removeEventListener('keydown', unfocused);
  }, []);
  const showOnboarding =
    !!settings && settings.onboardingCompleted === false && settings.favorites.length === 0 && !tableView;
  return (
    <main
      ref={root}
      onKeyDown={keyDown}
      onFocusCapture={(event) => {
        if (recoveryFocus.current && event.target !== recoveryFocus.current) recoveryFocus.current = null;
      }}
      onContextMenu={contextMenu}
      className={
        'shell theme-' +
        (settings?.theme === 'system' ? systemTheme : (settings?.theme ?? themeHint)) +
        ' ' +
        (panelOpacity < 85 ? 'transparent-panel ' : '') +
        (settings?.compact ? 'compact-view ' : '') +
        ((settings?.reducedMotion ?? motionHint) ? 'reduced ' : '') +
        (ticker ? 'ticker-mode' : '')
      }
      style={{ '--panel-opacity': panelOpacity / 100 } as CSSProperties}
    >
      <header className="header" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <span className="brand-icon">
            <img src="/logo.png" alt="" />
          </span>
          <div data-tauri-drag-region>
            <h1>
              match<span>radar</span>
            </h1>
          </div>
        </div>
        <div className="header-actions">
          <button
            className="icon-button"
            title={
              settings?.alwaysOnTop
                ? 'Always on top is on · unpin widget'
                : 'Always on top is off · keep widget above other windows'
            }
            disabled={!settings}
            onClick={() => settings && void save({ alwaysOnTop: !settings.alwaysOnTop })}
            aria-label="Always on top"
            aria-pressed={!!settings?.alwaysOnTop}
          >
            <Pin size={15} />
          </button>
          <button
            className="icon-button"
            title={ticker ? 'Expand the full widget' : 'Collapse to a slim match ticker'}
            onClick={() => void toggleTicker()}
            aria-label="Ticker mode"
            aria-pressed={ticker}
          >
            {ticker ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
          </button>
          <button
            className="icon-button hide-tray"
            title={
              native ? 'Hide to system tray · Ctrl+Shift+M reopens' : 'Hide to tray is available in the desktop app'
            }
            disabled={!native}
            onClick={hideWindow}
            aria-label="Hide to tray"
          >
            <ChevronDown size={16} />
          </button>
        </div>
      </header>
      {ticker ? (
        <TickerView
          match={tickerMatch}
          followedOnly={settings?.followedOnly}
          feedError={tickerMatch ? null : feedUnavailable ? (error ?? 'Could not load matches.') : viewStatus.error}
          onExpand={() => void toggleTicker()}
          onOpen={() => void openFromTicker()}
          navigation={{
            canCycle: tickerChoices.length > 1,
            index: tickerIndex,
            total: tickerChoices.length,
            pinned: !!pinnedMatch && pinnedMatch.id === tickerMatch?.id,
            onTogglePin: tickerMatch
              ? () => {
                  if (pinnedMatch?.id === tickerMatch.id) {
                    setTickerPinned(null);
                    setTickerBrowseId(null);
                  } else {
                    setTickerPinned(tickerMatch);
                    setTickerBrowseId(null);
                  }
                }
              : undefined,
            onPrevious: () => cycleTicker(-1),
            onNext: () => cycleTicker(1),
          }}
        />
      ) : view === 'settings' && settings ? (
        <SettingsPanel
          settings={settings}
          matches={allMatches ?? []}
          save={save}
          back={back}
          backLabel={settingsReturn.current === 'detail' ? 'Back to match' : 'Back to matches'}
        />
      ) : view === 'detail' && selected && settings ? (
        <MatchDetails
          ref={detailRefresh}
          onBusyChange={setDetailBusy}
          sessions={matchSessions.current}
          key={`${selected.id}:${notificationRequest}`}
          match={detailMatch ?? selected}
          settings={settings}
          back={back}
          onReturnToTicker={openedFromTicker ? () => void returnToTicker() : undefined}
          canPrevious={selectedIndex > 0}
          canNext={selectedIndex >= 0 && selectedIndex < orderedMatches.length - 1}
          previousLabel={selectedIndex > 0 ? stepLabel(orderedMatches[selectedIndex - 1]) : undefined}
          nextLabel={
            selectedIndex >= 0 && selectedIndex < orderedMatches.length - 1
              ? stepLabel(orderedMatches[selectedIndex + 1])
              : undefined
          }
          onPrevious={() => {
            stepMatch(-1);
          }}
          onNext={() => {
            stepMatch(1);
          }}
        />
      ) : (
        <div className={'match-list' + (matches.length >= 80 ? ' is-dense' : '')}>
          <nav className="centre-tabs" aria-label="Fixture views">
            {VIEWS.map((name) => {
              const count = viewCounts[name];
              const showLiveDot = name === 'Live' && confirmedLive;
              return (
                <button
                  key={name}
                  aria-pressed={matchView === name}
                  aria-description={count === undefined ? undefined : `${count} ${count === 1 ? 'match' : 'matches'}`}
                  className={
                    [count === 0 && 'is-empty', showLiveDot && 'has-live', name === 'Table' && 'table-view-tab']
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  title={
                    name === 'Table'
                      ? 'League standings'
                      : count === undefined
                        ? name === 'Results' && viewResults.error
                          ? 'Recent results unavailable'
                          : undefined
                        : `${count} ${count === 1 ? 'match' : 'matches'}`
                  }
                  onClick={() => selectMatchView(name)}
                >
                  {showLiveDot && <i className="dot tab-live-dot" aria-hidden="true" />}
                  {name}
                  {(count !== undefined || (name === 'Results' && viewResults.error)) && (
                    <span className="tab-count" aria-hidden="true">
                      {count ?? '—'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          {!tableView && !(matchView === 'Live' && viewEmpty) && (
            <div className="filter-strip">
              <CompetitionPicker
                value={competitionView}
                onChange={(value) => void save({ competitionView: value })}
                disabled={!settings}
                compact
              />
              <label className="match-search">
                <Search size={13} aria-hidden="true" />
                <input
                  ref={matchSearchRef}
                  type="search"
                  aria-label="Search matches"
                  placeholder="Filter clubs… (/)"
                  value={matchQuery}
                  onChange={(event) => setMatchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      event.stopPropagation();
                      if (matchQuery) setMatchQuery('');
                      else matchSearchRef.current?.blur();
                    }
                  }}
                />
              </label>
              <button
                className="following-filter"
                aria-label="Following only"
                title="Show only followed clubs in this view"
                aria-pressed={!!settings?.followedOnly}
                disabled={!settings}
                onClick={() => void save({ followedOnly: !settings?.followedOnly })}
              >
                <Star size={12} fill={settings?.followedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
                <span className="following-label">Following</span>
              </button>
            </div>
          )}
          {showOnboarding && <OnboardingCard settings={settings} onComplete={(patch) => void save(patch)} />}
          {tableView ? (
            <StandingsTable
              tableLeague={activeTableLeague}
              onSelectLeague={setTableLeagueChoice}
              matches={sourceMatches}
              table={standings.data}
              loading={standings.loading}
              error={standings.error}
              onRetry={standings.retry}
              settings={settings}
              onToggleFollow={toggleFollowTeam}
            />
          ) : (
            <>
              {listError && !!matches.length && (
                <div className="offline-banner" role="status" title={listError}>
                  <span>
                    {historyView
                      ? 'Results update failed · cached results retained'
                      : viewStatus.partial
                        ? 'Partial update · some data may be stale'
                        : 'Update failed · saved data is unchanged'}
                  </span>
                  <button onClick={retryFeed} disabled={historyView ? recent.loading : busy}>
                    Retry
                  </button>
                </div>
              )}
              {waiting ? (
                <div className="skeletons" role="status" aria-label="Loading fixtures">
                  <div />
                  <div />
                  <div />
                </div>
              ) : !matches.length ? (
                <div
                  className={'empty' + (feedUnavailable || listError ? ' is-warning' : '')}
                  role={feedUnavailable ? 'alert' : undefined}
                >
                  <Radio size={25} />
                  <h2>{emptyTitle}</h2>
                  <p>{emptyMessage}</p>
                  {settings && upNextMatches.length > 0 && (
                    <div className="empty-up-next">
                      <h3>Up next</h3>
                      <div className="empty-up-next-matches">
                        {upNextMatches.map((match) => (
                          <MatchCard
                            key={match.id}
                            match={match}
                            settings={settings}
                            now={now}
                            onOpen={openMatch}
                            showCompetition={competitionView === 'both'}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        className="text-button empty-upcoming-link"
                        onClick={() => selectMatchView('Upcoming')}
                      >
                        View all upcoming →
                      </button>
                    </div>
                  )}
                  {emptyAction === 'clear-search' ? (
                    <button className="outline-button" onClick={showAllMatches}>
                      Clear search
                    </button>
                  ) : emptyAction === 'show' ? (
                    <button className="outline-button" onClick={showAllMatches}>
                      Show all matches
                    </button>
                  ) : emptyAction === 'retry' ? (
                    <button
                      className="outline-button"
                      onClick={retryFeed}
                      disabled={historyView ? recent.loading : busy}
                    >
                      <RefreshCw size={14} />
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : (
                settings &&
                groups.map(({ key, label, matches: items }) => (
                  <section key={key} aria-labelledby={'date-group-' + key}>
                    <h2
                      id={'date-group-' + key}
                      className={
                        'group-title ' + (key === 'live' && items.some((m) => !m.scoreStale) ? 'live-group' : '')
                      }
                    >
                      <span>{label}</span>
                      <span>
                        {items.length} {items.length === 1 ? 'match' : 'matches'}
                      </span>
                    </h2>
                    {(() => {
                      const card = (match: Match, showCompetition: boolean) => (
                        <MatchCard
                          key={match.id}
                          match={match}
                          settings={settings}
                          now={match.status === 'scheduled' ? now : undefined}
                          onOpen={openMatch}
                          showCompetition={showCompetition}
                          scoreChange={
                            scoreChanges[match.id] && now.getTime() - scoreChanges[match.id].at < SCORE_CHANGE_MS
                              ? scoreChanges[match.id]
                              : undefined
                          }
                        />
                      );
                      if (competitionView !== 'both') return items.map((match) => card(match, false));
                      const leagueGroups = groupMatchesByLeague(items);
                      return leagueGroups.map((leagueGroup) => (
                        <section className="competition-group" key={leagueGroup.league}>
                          <h3 className="competition-group-title">
                            <span>
                              <CompetitionMark league={leagueGroup.league} />
                              {competitionName(leagueGroup.league)}
                            </span>
                            {leagueGroups.length > 1 && (
                              <span>
                                {leagueGroup.matches.length} {leagueGroup.matches.length === 1 ? 'match' : 'matches'}
                              </span>
                            )}
                          </h3>
                          {leagueGroup.matches.map((match) => card(match, false))}
                        </section>
                      ));
                    })()}
                  </section>
                ))
              )}
              {listComplete && (
                <p className="list-end">
                  {historyView
                    ? `Recent results${settings?.followedOnly ? ' · followed clubs' : ''}`
                    : `${matches.some((match) => match.status === 'fulltime') ? 'Recent results · ' : ''}Next ${windowLabel} days${settings?.followedOnly ? ' · followed clubs' : ''}`}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {error && !feedUnavailable && (
        <div className="error-banner" role="alert">
          <span data-copyable>{error}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            title="Dismiss message"
            onClick={() => useApp.setState({ error: null })}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {!ticker && (
        <footer>
          <div
            className="connection-info"
            role="status"
            title={[statusLabel, statusAbsolute, viewStatus.error, 'Live scores refresh about every 60 seconds']
              .filter(Boolean)
              .join(' · ')}
          >
            <span
              className={
                'connection' +
                (liveConnection && !staleDuringLive
                  ? ' is-live'
                  : staleDuringLive || viewStatus.error
                    ? ' is-stale'
                    : '')
              }
              aria-hidden="true"
            />
            <div className="status-copy">
              <span>{statusLabel}</span>{' '}
              {statusTime && <time dateTime={status.timestamp ?? undefined}>{statusTime}</time>}
            </div>
          </div>
          <div className="footer-actions">
            <button
              id="settings-control"
              className="icon-button"
              title={
                view === 'settings'
                  ? `Return to ${settingsReturn.current === 'detail' ? 'match' : 'matches'} (Esc)`
                  : 'Open Settings'
              }
              onClick={() => (view === 'settings' ? back() : openSettings())}
              disabled={!settings}
              aria-label="Settings"
              aria-pressed={view === 'settings'}
            >
              <Settings2 size={16} />
            </button>
            <button
              className="icon-button"
              title={
                refreshBusy
                  ? refreshCooling && !busy
                    ? 'Just refreshed · wait a few seconds'
                    : 'Updating…'
                  : limitedUntil
                    ? `${refreshLabel} · ESPN is rate limiting requests until ${timeLabel(limitedUntil)}`
                    : refreshLabel
              }
              onClick={refreshCurrent}
              disabled={refreshBusy}
              aria-label="Refresh"
              aria-busy={refreshSpinning}
            >
              <RefreshCw size={16} className={refreshSpinning ? 'spin' : ''} />
            </button>
          </div>
        </footer>
      )}
    </main>
  );
}
