import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import Maximize2 from 'lucide-react/icons/maximize-2';
import Minimize2 from 'lucide-react/icons/minimize-2';
import Minus from 'lucide-react/icons/minus';
import Pin from 'lucide-react/icons/pin';
import PinOff from 'lucide-react/icons/pin-off';
import CalendarX from 'lucide-react/icons/calendar-x';
import Radio from 'lucide-react/icons/radio';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Search from 'lucide-react/icons/search';
import Settings from 'lucide-react/icons/settings';
import Star from 'lucide-react/icons/star';
import X from 'lucide-react/icons/x';
import { compareSimultaneous, groupFixtures, isInProgress, isLive } from './fixtures';
import {
  DEFAULT_FRESH_WINDOW_MS,
  LIVE_SCORE_STALE_MS,
  ageMsOf,
  RECENT_FRESH_MS,
  competitionName,
  competitionSlug,
  competitionStatus,
  failureDetail,
  failureSummary,
  footerStatus,
  liveScoreStatus,
  rateLimitedUntil,
  resultsFailureDetail,
  resultsFailureSummary,
  resultsStatus,
} from './freshness';
import {
  ALL_COMPETITIONS,
  competitionSelectionSummary,
  competitionViewKey,
  isAllCompetitions,
  leagueInfo,
  normalizeCompetitionView,
  selectedCompetitions,
  singleCompetition,
} from './leagues';
import { useApp } from './store';
import { useLocalDay } from './useLocalDay';
import { useTickerMode } from './useTickerMode';
import { useNotificationNavigation } from './useNotificationNavigation';
import { useRecentResults } from './useRecentResults';
import { useStandings } from './useStandings';
import { mergeResults, matchesView } from './matchViews';
import { liveCount, liveEmptyState, partitionHiddenLive } from './emptyState';
import type { LiveEmptyRecoveryAction } from './emptyState';
import type { MatchView } from './matchViews';
import { TEXT_SIZES } from './types';
import type { Competition, Match, Team, TextSize } from './types';
import { dateLabel, matchButtonId, relativeAge, setPreferredTimeFormat, timeLabel } from './presentation';
import { useSharedNow } from './countdown';
import { SCORE_CHANGE_MS } from './scoreTracking';
import {
  advanceLiveEvents,
  createLiveEventTracking,
  projectScoreChanges,
  RECENT_ACTIVITY_MS,
  recentMatchActivity,
} from './liveEvents';
import type { LiveEventTrackingState, LiveTransition, RecentActivity } from './liveEvents';
import type { MatchSummary } from './useMatchSummary';
import { LiveEmptyState } from './components/LiveEmptyState';
import { MatchCard, matchAlertView } from './components/MatchCard';
import { CompetitionPicker } from './components/CompetitionPicker';
import { CompetitionMark, SkeletonRows } from './components/WidgetUi';
import { StandingsTable } from './components/StandingsTable';
import { TickerView } from './components/TickerView';

// Detail and settings are off the first-paint path: split them out of the
// initial bundle. Each view's entry point awaits the chunk and stores the
// loaded module together with the view switch, so the real component (and
// its heading focus effect) lands in the same commit — no Suspense flash.
let cachedMatchDetails: typeof import('./components/MatchDetails') | null = null;
let cachedSettingsPanel: typeof import('./components/SettingsPanel') | null = null;
const preloadMatchDetails = () =>
  import('./components/MatchDetails').then(
    (loaded) => (cachedMatchDetails = loaded),
    () => null,
  );
const preloadSettingsPanel = () =>
  import('./components/SettingsPanel').then(
    (loaded) => (cachedSettingsPanel = loaded),
    () => null,
  );
import { OnboardingCard } from './components/OnboardingCard';
import { selectLiveTickerMatch, TICKER_EVENT_HOLD_MS, tickerMatches } from './ticker';
import { championsLeagueClubs, clubMatchesSearch, domesticClubs } from './teams';
import { groupMatchesByLeague, leagueMatchesQuery, useFixtureViews } from './useFixtureViews';
import { isAppVisible, setNativeVisible } from './windowVisibility';
import type { MatchDetailsHandle } from './components/MatchDetails';
import {
  createHomeTabMemory,
  homeScrollFor,
  pruneMatchSessions,
  rememberHomeScroll,
  resetHomeScroll,
  restoreScroll,
} from './matchMemory';
import type { MatchMemory } from './matchMemory';
import './matches-list.css';
import { wheelScrollX } from './wheelScrollX';

const VIEWS = ['All', 'Live', 'Upcoming', 'Results', 'Table'] as const;
const SHORTCUT_NOTICE_KEY = 'matchradar.shortcutNoticeShown';
const SHORTCUT_NOTICE_SUFFIX = 'is unavailable. Use the tray icon or change the shortcut in Settings.';
const shortcutMessage = (preset: string) => `${preset} ${SHORTCUT_NOTICE_SUFFIX}`;
const isShortcutNotice = (value: string | null) => !!value && value.endsWith(SHORTCUT_NOTICE_SUFFIX);
const EMPTY_LIVE_FEEDBACK = new Map<
  string,
  { goalTransition: LiveTransition | null; recentActivity: RecentActivity | null; highlightEnabled: boolean }
>();
const SCORE_TRANSITION_KINDS = new Set<LiveTransition['kind']>([
  'goal',
  'own-goal',
  'penalty-scored',
  'goal-disallowed',
  'score-correction',
]);
const followsTeam = (match: Match, favorites: string[]) =>
  favorites.includes(match.home.id) || favorites.includes(match.away.id);
const stepLabel = (match: Match) =>
  match.status === 'scheduled'
    ? `${match.home.name} v ${match.away.name}, ${timeLabel(match.kickoff)}`
    : `${match.home.name} ${match.homeScore ?? '–'}–${match.awayScore ?? '–'} ${match.away.name}`;
const nameList = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : names.length === 3
        ? `${names[0]}, ${names[1]} and ${names[2]}`
        : `${names[0]}, ${names[1]} and ${names.length - 2} more`;

export default function App() {
  const { snapshot, loading, load, refresh, save, error, refreshFailed, opacityPreview } = useApp();
  const [view, setView] = useState<'home' | 'settings' | 'detail'>('home');
  const [shortcutUnavailable, setShortcutUnavailable] = useState(false);
  const shortcutRevision = useRef(0);
  const invalidateShortcutCheck = useCallback(() => {
    shortcutRevision.current++;
  }, []);
  const checkShortcut = useCallback(async (retry: boolean) => {
    const revision = ++shortcutRevision.current;
    const available = await invoke<boolean>('check_global_shortcut', { retry });
    if (revision === shortcutRevision.current && typeof available === 'boolean') {
      setShortcutUnavailable(!available);
      if (available && isShortcutNotice(useApp.getState().error)) useApp.setState({ error: null });
    }
    return available;
  }, []);
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [onboardingSaved, setOnboardingSaved] = useState<string[] | null>(null);
  const onboardingSavedRef = useRef<HTMLDivElement>(null);
  const onboardingSavedTrigger = useRef<HTMLButtonElement | null>(null);
  const lastScoreSequence = useRef(0);
  const [scoreAnnouncement, setScoreAnnouncement] = useState('');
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
  const [textSizeHint] = useState<TextSize>(() => {
    try {
      const saved = Number(localStorage.getItem('matchradar.textSize'));
      return TEXT_SIZES.find((size) => size === saved) ?? 100;
    } catch {
      return 100;
    }
  });
  const [matchView, setMatchView] = useState<MatchView>('All');
  const [matchQuery, setMatchQuery] = useState('');
  const [tableLeagueChoice, setTableLeagueChoice] = useState<Competition>('premierLeague');
  const [tableExpandedClub, setTableExpandedClub] = useState<{ league: Competition; id: string } | null>(null);
  const [selected, setSelected] = useState<Match | null>(null);
  const [matchDetailsModule, setMatchDetailsModule] = useState<typeof import('./components/MatchDetails') | null>(
    () => cachedMatchDetails,
  );
  const [settingsPanelModule, setSettingsPanelModule] = useState<typeof import('./components/SettingsPanel') | null>(
    () => cachedSettingsPanel,
  );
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
  useEffect(() => {
    pruneMatchSessions(matchSessions.current, 64);
  }, [selected?.id, view]);
  const settingsReturn = useRef<'home' | 'detail'>('home');
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailSource, setDetailSource] = useState<{
    updatedAt: string | null;
    error: string | null;
    stale: boolean;
  } | null>(null);
  const root = useRef<HTMLElement>(null);
  const fixtureTabsRef = useRef<HTMLElement | null>(null);
  const matchSearchRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef('settings-control');
  const pendingOpen = useRef<symbol | null>(null);
  const homeTabMemory = useRef(createHomeTabMemory());
  const matchViewRef = useRef(matchView);
  matchViewRef.current = matchView;
  const restoringHomeScroll = useRef(false);
  const homeRestoreGeneration = useRef(0);
  const previousView = useRef(view);
  const wasTicker = useRef(ticker);
  const tickerExitFocus = useRef<null | { target: 'ticker' | 'centre'; attempts: number }>(null);
  const notificationFocus = useRef(0);
  const recoveryFocus = useRef<HTMLButtonElement | null>(null);
  const [liveEventTracking, setLiveEventTracking] = useState<LiveEventTrackingState>(() => createLiveEventTracking());
  const tickerManualLockUntil = useRef(0);
  const [openSummaries, setOpenSummaries] = useState<Record<string, MatchSummary>>({});
  const handleOpenSummary = useCallback((matchId: string, summary: MatchSummary | null) => {
    setOpenSummaries((prev) => {
      if (!summary) {
        if (!(matchId in prev)) return prev;
        const next = { ...prev };
        delete next[matchId];
        return next;
      }
      if (prev[matchId] === summary && Object.keys(prev).length === 1) return prev;
      return { [summary.matchId ?? matchId]: summary };
    });
  }, []);
  const globalShortcutRef = useRef('Ctrl+Shift+M');
  const pendingFocusRaf = useRef<number | null>(null);
  const scheduleFocus = useCallback((focus: () => void) => {
    if (pendingFocusRaf.current !== null) cancelAnimationFrame(pendingFocusRaf.current);
    pendingFocusRaf.current = requestAnimationFrame(() => {
      pendingFocusRaf.current = null;
      focus();
    });
  }, []);
  useEffect(
    () => () => {
      if (pendingFocusRaf.current !== null) cancelAnimationFrame(pendingFocusRaf.current);
    },
    [],
  );
  const day = useLocalDay();
  const now = useSharedNow();
  const native = isTauri();
  const settings = snapshot?.settings;
  setPreferredTimeFormat(settings?.timeFormat ?? 'system');
  // Cards resolve settings lazily (only when a menu/popover opens) from this
  // ref, so a save that replaces the settings object does not by itself
  // re-render every surviving card.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const getSettings = useCallback(() => settingsRef.current as NonNullable<typeof settings>, []);
  const rawMatches = snapshot?.matches;
  const allMatches = useMemo(() => {
    if (!rawMatches) return;
    let rows = rawMatches;
    for (const [index, match] of rawMatches.entries()) {
      if (!isLive(match) || match.scoreStale || !match.scoreUpdatedAt) continue;
      const age = ageMsOf(match.scoreUpdatedAt, now.getTime()) ?? ageMsOf(match.scoreUpdatedAt, Date.now());
      if (age !== null && age <= LIVE_SCORE_STALE_MS) continue;
      if (rows === rawMatches) rows = rawMatches.slice();
      rows[index] = { ...match, scoreStale: true };
    }
    return rows;
  }, [rawMatches, now]);
  const opacityValue = opacityPreview ?? settings?.opacity ?? 96;
  const panelOpacity = Math.min(100, Math.max(70, opacityValue));
  const competitionView = normalizeCompetitionView(settings?.competitionView);
  const competitionKey = competitionViewKey(competitionView);
  const selectedLeagues = useMemo(
    () => selectedCompetitions(competitionView),
    // `competitionKey` is the stable canonical key for `competitionView`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [competitionKey],
  );
  const activeSingleCompetition = singleCompetition(competitionView);
  const multiCompetition = selectedLeagues.length > 1;
  const groupByCompetition = multiCompetition && settings?.fixtureGrouping === 'competition';
  const tagCompetition = multiCompetition && !groupByCompetition;
  const allCompetitionsSelected = isAllCompetitions(competitionView);
  const competitionMatchesLabel = allCompetitionsSelected
    ? 'matches from all competitions'
    : activeSingleCompetition
      ? `${competitionName(activeSingleCompetition)} matches`
      : 'matches from selected competitions';
  const upcomingView = matchView === 'Upcoming';
  const historyView = matchView === 'Results';
  const tableView = matchView === 'Table';
  const activeTableLeague: Competition = tableLeagueChoice;
  useEffect(() => {
    resetHomeScroll(homeTabMemory.current, 'Table');
    if (activeSingleCompetition) setTableLeagueChoice(activeSingleCompetition);
    else setTableLeagueChoice((current) => (selectedLeagues.includes(current) ? current : selectedLeagues[0]));
  }, [activeSingleCompetition, competitionKey, selectedLeagues]);
  const recent = useRecentResults(native && !!snapshot, competitionView);
  const tableHasLive = useMemo(
    () =>
      (snapshot?.matches ?? []).some(
        (match) => (match.league ?? 'premierLeague') === activeTableLeague && isLive(match),
      ),
    [snapshot?.matches, activeTableLeague],
  );
  const standings = useStandings(view === 'home' && !ticker && tableView, activeTableLeague, tableHasLive);
  const viewStatus = competitionStatus(snapshot, competitionView);
  const viewResults = resultsStatus(recent.data, competitionView);
  const competitionMatches = useMemo(() => {
    return (allMatches ?? []).filter((m) => selectedLeagues.includes(m.league ?? 'premierLeague'));
  }, [allMatches, selectedLeagues]);
  const standingsMatches = useMemo(
    () =>
      mergeResults(
        recent.data.matches.filter((m) => m.status === 'fulltime'),
        allMatches ?? [],
      ),
    [recent.data.matches, allMatches],
  );
  const sourceMatches = useMemo(() => {
    const results = recent.data.matches.filter(
      (m) => m.status === 'fulltime' && selectedLeagues.includes(m.league ?? 'premierLeague'),
    );
    return mergeResults(results, competitionMatches);
  }, [recent.data.matches, competitionMatches, selectedLeagues]);
  const listError = historyView ? viewResults.error : viewStatus.error;
  const listFailureDetail =
    listError && (historyView || viewStatus.partial)
      ? historyView
        ? resultsFailureDetail(recent.data, competitionView)
        : failureDetail(snapshot, competitionView)
      : null;
  const listFailureSummary =
    listError && (historyView || viewStatus.partial)
      ? historyView
        ? resultsFailureSummary(recent.data, competitionView)
        : failureSummary(snapshot, competitionView)
      : null;
  // One memo so the object identity is stable for every consumer below: the announcement
  // effect and the visible-match map both key off it, and rebuilding it per render made
  // them re-run on unrelated state changes.
  const detailMatch = useMemo(() => {
    if (!selected) return null;
    const feed = mergeResults(recent.data.matches, allMatches ?? []);
    if (feed.some((m) => m.id === selected.id)) {
      return mergeResults([selected], feed).find((m) => m.id === selected.id) ?? selected;
    }
    // A finished result that leaves the feed is still a final result: it keeps its
    // plain status. Anything else (pre-match or live) was saved for later, not lost.
    const feedKnown =
      selected.status !== 'fulltime' && (allMatches != null || recent.data.updatedAt != null || isInProgress(selected));
    return feedKnown && !selected.scoreStale ? { ...selected, scoreStale: true } : selected;
  }, [selected, recent.data.matches, recent.data.updatedAt, allMatches]);
  const tickerOptions = useMemo(
    () =>
      tickerMatches(
        matchesView(competitionMatches, 'All', settings?.favorites ?? [], settings?.followedOnly),
        settings?.favorites ?? [],
        now.getTime(),
      ),
    [competitionMatches, settings?.favorites, settings?.followedOnly, now],
  );
  const scoreChanges = useMemo(() => projectScoreChanges(liveEventTracking, now.getTime()), [liveEventTracking, now]);
  const liveEventHighlights = settings?.liveEventHighlights !== false;
  const followedOnlyHighlights = !!settings?.followedOnlyHighlights;
  const globalShortcut = settings?.globalShortcut ?? 'Ctrl+Shift+M';
  globalShortcutRef.current = globalShortcut;
  const followsTickerFilter = (match: Match) => !settings?.followedOnly || followsTeam(match, settings.favorites);
  const pinnedMatch =
    tickerPinned && followsTickerFilter(tickerPinned)
      ? (allMatches?.find((match) => match.id === tickerPinned.id) ?? { ...tickerPinned, scoreStale: true })
      : null;
  const latestTransitionAt = liveEventTracking.transitions[liveEventTracking.transitions.length - 1]?.at ?? 0;
  const tickerSelection = useMemo(
    () =>
      selectLiveTickerMatch({
        ordered: tickerOptions,
        currentId: tickerBrowseId,
        pinnedId: pinnedMatch?.id ?? null,
        manualLockUntil: tickerManualLockUntil.current,
        transitions: liveEventTracking.transitions,
        favorites: settings?.favorites ?? [],
        now: Math.max(now.getTime(), latestTransitionAt),
      }),
    [
      tickerOptions,
      tickerBrowseId,
      pinnedMatch?.id,
      liveEventTracking.transitions,
      settings?.favorites,
      now,
      latestTransitionAt,
    ],
  );
  const tickerEventHoldMatch =
    tickerSelection.reason === 'event-hold' && tickerSelection.matchId
      ? (tickerOptions.find((match) => match.id === tickerSelection.matchId) ?? null)
      : null;
  const tickerMatch =
    pinnedMatch ??
    tickerEventHoldMatch ??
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
      tickerManualLockUntil.current = Date.now() + TICKER_EVENT_HOLD_MS;
      if (pinnedMatch) setTickerPinned(next);
      else setTickerBrowseId(next.id);
    }
  };
  const cancelHomeRestore = useCallback(() => {
    homeRestoreGeneration.current += 1;
    restoringHomeScroll.current = false;
  }, []);
  const rememberHome = useCallback(() => {
    if (restoringHomeScroll.current) return;
    const tab = matchViewRef.current;
    const list = root.current?.querySelector('.match-list');
    rememberHomeScroll(homeTabMemory.current, tab, list?.scrollTop ?? homeScrollFor(homeTabMemory.current, tab));
  }, []);
  const watchInTicker = useCallback(
    async (match: Match) => {
      rememberHome();
      if (await setTickerMode(true)) {
        setTickerPinned(match);
        setTickerBrowseId(null);
        root.current?.querySelector<HTMLElement>('[aria-label="Ticker mode"]')?.focus({ preventScroll: true });
      }
    },
    [rememberHome, setTickerMode],
  );
  const back = () => {
    pendingOpen.current = null;
    if (view === 'detail') setOpenedFromTicker(false);
    setView(view === 'settings' ? settingsReturn.current : 'home');
  };
  const openPanel = useCallback((panel: 'detail' | 'settings', apply: () => void) => {
    const request = Symbol();
    pendingOpen.current = request;
    const finish = () => {
      if (pendingOpen.current !== request) return;
      pendingOpen.current = null;
      if (panel === 'detail' && cachedMatchDetails) setMatchDetailsModule(cachedMatchDetails);
      else if (panel === 'settings' && cachedSettingsPanel) setSettingsPanelModule(cachedSettingsPanel);
      else {
        tickerExitFocus.current = null;
        const name = panel === 'detail' ? 'match details' : 'Settings';
        useApp.setState({ error: `Could not open ${name}. Restart MatchRadar and try again.` });
        return;
      }
      apply();
      setView(panel);
    };
    if (panel === 'detail' ? cachedMatchDetails : cachedSettingsPanel) finish();
    else void (panel === 'detail' ? preloadMatchDetails() : preloadSettingsPanel()).then(finish);
  }, []);
  const [settingsSection, setSettingsSection] = useState<'Teams' | 'Appearance' | 'Alerts' | 'App'>('Teams');
  const openSettings = useCallback(
    (section: 'Teams' | 'Appearance' | 'Alerts' | 'App' = 'Teams') => {
      setSettingsSection(section);
      if (!settingsRef.current) return;
      if (view === 'home') {
        rememberHome();
        restoreFocus.current = 'settings-control';
      }
      openPanel('settings', () => {
        settingsReturn.current = view === 'detail' ? 'detail' : 'home';
      });
    },
    [openPanel, rememberHome, view],
  );
  const openAlertSettings = useCallback(() => openSettings('Alerts'), [openSettings]);
  const openMatch = useCallback(
    (match: Match, returnTo = matchButtonId(match.id)) => {
      rememberHome();
      openPanel('detail', () => {
        restoreFocus.current = returnTo;
        setOpenedFromTicker(false);
        setSelected(match);
      });
    },
    [openPanel, rememberHome],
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
    if (!restoringHomeScroll.current) {
      const tab = matchViewRef.current;
      rememberHomeScroll(
        homeTabMemory.current,
        tab,
        root.current?.querySelector('.match-list')?.scrollTop ?? homeScrollFor(homeTabMemory.current, tab),
      );
    }
    void setTickerMode(false);
    if (target.match) {
      const match = target.match;
      openPanel('detail', () => {
        matchSessions.current.delete(match.id);
        setNotificationRequest(target.requestId);
        notificationFocus.current = target.requestId;
        restoreFocus.current = matchButtonId(match.id);
        setOpenedFromTicker(false);
        setSelected(match);
        void load();
      });
    } else {
      pendingOpen.current = null;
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
      if (recent.data.matches.some((m) => m.id === current.id)) return current;
      const missing =
        current.status !== 'fulltime' && (allMatches != null || recent.data.updatedAt != null || isInProgress(current));
      return missing && !current.scoreStale ? { ...current, scoreStale: true } : current;
    });
  }, [allMatches, recent.data.matches, recent.data.updatedAt]);
  useEffect(() => {
    if (view !== 'detail') setOpenSummaries((prev) => (Object.keys(prev).length ? {} : prev));
  }, [view]);
  useEffect(() => {
    if (!allMatches) return;
    const at = Date.now();
    setLiveEventTracking((current) => advanceLiveEvents(allMatches, current, at, { summaries: openSummaries }));
  }, [allMatches, now, openSummaries]);
  const openLiveMatchId = view === 'detail' ? (selected?.id ?? null) : null;
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // A single retry is not enough: a transient IPC failure here would leave
    // Rust polling at the wrong cadence (or with the wrong open match) until
    // the ticker/detail selection happens to change again. Keep retrying
    // with capped backoff for as long as this context is current.
    let retryDelayMs = 1_000;
    const attempt = () => {
      void invoke('set_poll_context', { tickerActive: ticker, openLiveMatchId }).catch(() => {
        if (disposed) return;
        retryTimer = setTimeout(attempt, retryDelayMs);
        retryDelayMs = Math.min(retryDelayMs * 2, 30_000);
      });
    };
    attempt();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [native, ticker, openLiveMatchId]);
  useEffect(() => {
    if (globalShortcut === 'Off') setShortcutUnavailable(false);
  }, [globalShortcut]);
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
      pendingOpen.current = null;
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
    const catchUp = () => {
      if (isAppVisible()) void load();
    };
    document.addEventListener('visibilitychange', catchUp);
    const listeners: Array<() => void> = [];
    const registrations = [
      listen('snapshot-updated', () => {
        if (isAppVisible()) void load();
      }),
      listen('open-settings', () => {
        if (!restoringHomeScroll.current) {
          const tab = matchViewRef.current;
          rememberHomeScroll(
            homeTabMemory.current,
            tab,
            root.current?.querySelector('.match-list')?.scrollTop ?? homeScrollFor(homeTabMemory.current, tab),
          );
        }
        openPanel('settings', () => {
          if (previousView.current !== 'settings')
            settingsReturn.current = previousView.current === 'detail' ? 'detail' : 'home';
          if (previousView.current === 'home') restoreFocus.current = 'settings-control';
        });
        void setTickerMode(false);
      }),
      listen('shortcut-unavailable', () => {
        invalidateShortcutCheck();
        setShortcutUnavailable(true);
        let shown = false;
        try {
          shown = localStorage.getItem(SHORTCUT_NOTICE_KEY) === '1';
          localStorage.setItem(SHORTCUT_NOTICE_KEY, '1');
        } catch {
          /* Storage unavailable: show the notice this session. */
        }
        if (!shown && !useApp.getState().error) useApp.setState({ error: shortcutMessage(globalShortcutRef.current) });
      }),
      listen('shortcut-available', () => {
        invalidateShortcutCheck();
        setShortcutUnavailable(false);
        if (isShortcutNotice(useApp.getState().error)) useApp.setState({ error: null });
      }),
      listen<boolean>('window-visibility', (event) => {
        visibilityReceived = true;
        const visible = Boolean(event.payload);
        setNativeVisible(visible);
        if (visible) void load();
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
    const readInitialState = () => {
      if (disposed) return;
      reconcileInitialVisibility();
      void checkShortcut(false).catch(() => {});
      void load();
    };
    const registrationDeadline = setTimeout(readInitialState, 2_000);
    void Promise.all(registrations)
      .catch(() => {
        if (!disposed) useApp.setState({ error: 'Could not subscribe to desktop updates.' });
      })
      .finally(() => {
        clearTimeout(registrationDeadline);
        readInitialState();
      });
    return () => {
      disposed = true;
      clearTimeout(registrationDeadline);
      invalidateShortcutCheck();
      document.removeEventListener('visibilitychange', catchUp);
      listeners.forEach((fn) => fn());
      listeners.length = 0;
    };
  }, [load, native, openPanel, setTickerMode, checkShortcut, invalidateShortcutCheck]);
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
      (
        document.getElementById(restoreFocus.current) ??
        root.current?.querySelector<HTMLElement>('.match-list .match-open') ??
        root.current?.querySelector<HTMLElement>('.fixture-tabs button[aria-pressed="true"]') ??
        document.getElementById('settings-control')
      )?.focus({ preventScroll: true });
    } else root.current?.querySelector<HTMLElement>('[data-view-heading]')?.focus();
  }, [ticker, view]);
  useEffect(() => {
    if (!isShortcutNotice(error)) return;
    const timer = setTimeout(() => {
      if (isShortcutNotice(useApp.getState().error)) useApp.setState({ error: null });
    }, 12_000);
    return () => clearTimeout(timer);
  }, [error]);
  useEffect(() => {
    cancelHomeRestore();
    resetHomeScroll(homeTabMemory.current, matchViewRef.current);
    if (view !== 'home') return;
    const list = root.current?.querySelector<HTMLElement>('.match-list');
    if (list) list.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competitionKey, settings?.followedOnly, settings?.fixtureGrouping, matchQuery]);
  useLayoutEffect(() => {
    if (view !== 'home' || ticker) return;
    const list = root.current?.querySelector<HTMLElement>('.match-list');
    if (!list) return;
    const target = homeScrollFor(homeTabMemory.current, matchView);
    const generation = ++homeRestoreGeneration.current;
    restoringHomeScroll.current = target > 0;
    list.scrollTop = target;
    if (!target || typeof requestAnimationFrame !== 'function') {
      restoringHomeScroll.current = false;
      return;
    }
    const cancel = restoreScroll(list, target, {
      settleFrames: 1,
      isCancelled: () => generation !== homeRestoreGeneration.current,
      onDone: () => {
        restoringHomeScroll.current = false;
      },
    });
    return () => {
      cancel();
      if (generation === homeRestoreGeneration.current) homeRestoreGeneration.current += 1;
      restoringHomeScroll.current = false;
    };
  }, [matchView, view, ticker]);
  useEffect(() => {
    setTickerPinned(null);
    setTickerBrowseId(null);
  }, [competitionKey, settings?.followedOnly]);
  useEffect(() => {
    const active = fixtureTabsRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [matchView, settings?.textSize]);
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

  const { byView, matches, groups, queryNeedle } = useFixtureViews(
    sourceMatches,
    settings,
    matchQuery,
    matchView,
    day,
    groupByCompetition,
  );
  const denseList = matches.length >= 32;
  const favoriteSet = useMemo(() => new Set(settings?.favorites ?? []), [settings?.favorites]);
  const highlightEligible = useCallback(
    (match: Match) =>
      !followedOnlyHighlights ||
      favoriteSet.has(match.home.id) ||
      favoriteSet.has(match.away.id) ||
      !!settings?.matchAlerts[match.id]?.enabled,
    [followedOnlyHighlights, favoriteSet, settings?.matchAlerts],
  );
  const liveFeedback = useMemo(() => {
    const matchesList = allMatches ?? [];
    if (!matchesList.length) return EMPTY_LIVE_FEEDBACK;
    const at = now.getTime();
    const latestScoreTransition = new Map<string, LiveTransition>();
    for (let i = liveEventTracking.transitions.length - 1; i >= 0; i -= 1) {
      const transition = liveEventTracking.transitions[i];
      if (!SCORE_TRANSITION_KINDS.has(transition.kind) || at - transition.at >= RECENT_ACTIVITY_MS) continue;
      if (!latestScoreTransition.has(transition.matchId)) latestScoreTransition.set(transition.matchId, transition);
    }
    let map: Map<
      string,
      { goalTransition: LiveTransition | null; recentActivity: RecentActivity | null; highlightEnabled: boolean }
    > | null = null;
    for (const match of matchesList) {
      if (!isInProgress(match)) continue;
      const eligible = highlightEligible(match);
      const goalTransition = eligible ? (latestScoreTransition.get(match.id) ?? null) : null;
      const recentActivity = eligible
        ? (recentMatchActivity(match, liveEventTracking, at, openSummaries[match.id] ?? null) ?? null)
        : null;
      const highlightEnabled = liveEventHighlights && eligible;
      if (!goalTransition && !recentActivity && highlightEnabled === liveEventHighlights) continue;
      if (!map) map = new Map();
      map.set(match.id, { goalTransition, recentActivity, highlightEnabled });
    }
    return map ?? EMPTY_LIVE_FEEDBACK;
  }, [allMatches, liveEventTracking, now, liveEventHighlights, highlightEligible, openSummaries]);
  const alertViews = useMemo(() => {
    const views = new Map<string, ReturnType<typeof matchAlertView>>();
    if (!settings) return views;
    for (const match of sourceMatches) views.set(match.id, matchAlertView(settings, match));
    return views;
  }, [settings, sourceMatches]);
  const cardView = (match: Match) => {
    const alert = alertViews.get(match.id);
    const liveInfo = liveFeedback.get(match.id);
    return {
      getSettings,
      homeFavorite: favoriteSet.has(match.home.id),
      awayFavorite: favoriteSet.has(match.away.id),
      timeFormat: settings?.timeFormat,
      reducedMotion: settings?.reducedMotion,
      alertVisualState: alert?.visualState ?? null,
      alertLabel: alert?.label ?? null,
      goalTransition: liveInfo?.goalTransition ?? undefined,
      recentActivity: liveInfo?.recentActivity ?? undefined,
      liveHighlightEnabled: liveInfo ? liveInfo.highlightEnabled : liveEventHighlights,
    };
  };
  useEffect(() => {
    const visible = new Map<string, Match>();
    if (ticker) {
      if (tickerMatch) visible.set(tickerMatch.id, tickerMatch);
    } else if (view === 'home' && !tableView) {
      for (const match of matches) visible.set(match.id, match);
    } else if (view === 'detail' && detailMatch) {
      visible.set(detailMatch.id, detailMatch);
    } else if (view === 'settings') {
      for (const match of byView.All) visible.set(match.id, match);
    }
    const announceable = isAppVisible();
    const announcements: string[] = [];
    const previousSequence = lastScoreSequence.current;
    for (const [id, change] of Object.entries(scoreChanges)) {
      if (change.seq <= previousSequence) continue;
      lastScoreSequence.current = Math.max(lastScoreSequence.current, change.seq);
      const match = visible.get(id);
      if (!announceable || !match || match.scoreStale) continue;
      if (match.homeScore == null || match.awayScore == null) continue;
      const minute = isLive(match) && match.detail ? `, ${match.detail}` : '';
      const correction = change.homeDelta < 0 || change.awayDelta < 0 ? 'Score corrected. ' : '';
      announcements.push(
        `${correction}${match.home.name} ${match.homeScore}–${match.awayScore} ${match.away.name}${minute}`,
      );
    }
    if (announcements.length) setScoreAnnouncement(announcements.join('. '));
  }, [scoreChanges, matches, byView, ticker, tickerMatch, view, detailMatch, tableView]);
  const viewCounts = useMemo(() => {
    if (!snapshot) return {};
    const counts: Partial<Record<MatchView, number>> = {};
    for (const name of VIEWS) {
      if (name === 'Table') continue;
      const count = byView[name].length;
      if (name === 'Live' && !count && viewStatus.scoreError) continue;
      if (name !== 'Results' || count || !viewResults.error || viewResults.updatedAt) counts[name] = count;
    }
    return counts;
  }, [byView, snapshot, viewResults.error, viewResults.updatedAt, viewStatus.scoreError]);
  const tabRangeFormatter = useMemo(() => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }), []);
  const viewTooltips = useMemo(() => {
    const windowDays = selectedLeagues.includes('championsLeague') ? 30 : 14;
    const tips: Partial<Record<MatchView, string>> = {};
    if (!snapshot) return tips;
    for (const name of VIEWS) {
      if (name === 'Table') {
        tips[name] = 'League standings';
        continue;
      }
      const list = byView[name];
      const count = viewCounts[name];
      if (count === undefined) {
        if (name === 'Results' && viewResults.error) tips[name] = 'Recent results unavailable';
        continue;
      }
      const countCopy = `${count} ${count === 1 ? 'match' : 'matches'}`;
      const times = list.map((match) => Date.parse(match.kickoff)).filter(Number.isFinite);
      const rangeCopy =
        times.length > 0
          ? (() => {
              const min = tabRangeFormatter.format(new Date(Math.min(...times)));
              const max = tabRangeFormatter.format(new Date(Math.max(...times)));
              return min === max ? min : `${min} – ${max}`;
            })()
          : null;
      const windowCopy =
        name === 'All'
          ? `Last 14 days to next ${windowDays} days`
          : name === 'Upcoming'
            ? `Next ${windowDays} days · scheduled only`
            : name === 'Results'
              ? 'Last 14 days'
              : 'In progress';
      tips[name] = [countCopy, rangeCopy, windowCopy].filter(Boolean).join(' · ');
    }
    return tips;
  }, [byView, snapshot, selectedLeagues, viewCounts, viewResults.error, tabRangeFormatter]);
  const live = liveCount(competitionMatches);
  const savedLive = competitionMatches.some((m) => isInProgress(m) && m.scoreStale);
  const confirmedLive = byView.Live.some((m) => isLive(m) && !m.scoreStale);
  const unchecked = snapshot?.leagueStatus
    ? selectedLeagues.some((league) => !snapshot.leagueStatus?.[competitionSlug(league)]?.updatedAt)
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
  const liveStatusUnavailable = !liveChecking && (!!viewStatus.scoreError || unchecked);
  const viewEmpty = matches.length === 0;
  const searchEmpty =
    !!queryNeedle &&
    viewEmpty &&
    !feedUnavailable &&
    !listError &&
    !fixturesUnconfirmed &&
    !(matchView === 'Live' && (liveChecking || liveStatusUnavailable));
  const followingEmpty = !!settings?.followedOnly && viewEmpty && !searchEmpty;
  const otherSearchCompetition: Competition | null = allCompetitionsSelected
    ? null
    : queryNeedle.length > 0
      ? (ALL_COMPETITIONS.find((league) => {
          if (selectedLeagues.includes(league)) return false;
          const leagueTeams = league === 'championsLeague' ? championsLeagueClubs : (domesticClubs[league] ?? []);
          return (
            leagueTeams.some((team) => clubMatchesSearch(team, queryNeedle)) || leagueMatchesQuery(league, queryNeedle)
          );
        }) ?? null)
      : null;
  // A club that plays in another competition is a dead end unless we say so.
  const searchElsewhere = searchEmpty && !settings?.followedOnly && otherSearchCompetition !== null;
  const searchInAll = searchEmpty && byView.All.length > 0 && matchView !== 'All';
  const searchCompetitionName = competitionSelectionSummary(competitionView);
  const upcomingEmpty = matchView === 'Upcoming' && viewEmpty && !searchEmpty;
  const abnormalUpcoming = competitionMatches.some(
    (match) => match.status === 'postponed' || match.status === 'cancelled' || match.status === 'unknown',
  );
  const windowLabel = selectedLeagues.includes('championsLeague') ? 30 : 14;
  const selectMatchView = (next: MatchView) => {
    pendingOpen.current = null;
    if (next === matchView) return;
    const list = root.current?.querySelector('.match-list');
    if (list && !restoringHomeScroll.current) rememberHomeScroll(homeTabMemory.current, matchView, list.scrollTop);
    cancelHomeRestore();
    setMatchView(next);
  };
  const showAllMatches = (event: MouseEvent<HTMLButtonElement>) => {
    recoveryFocus.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
    if (searchEmpty) {
      setMatchQuery('');
      return;
    }
    if (settings?.followedOnly) void save({ followedOnly: false });
    else selectMatchView('All');
  };
  const liveEmptyRecovery = (action: LiveEmptyRecoveryAction, event: MouseEvent<HTMLButtonElement>) => {
    recoveryFocus.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
    if (action === 'clear-search') {
      setMatchQuery('');
      return;
    }
    if (action === 'show-all-competitions') {
      void save({ competitionView: 'all' });
      return;
    }
    showAllMatches(event);
  };
  const waiting = historyView
    ? recent.loading && !matches.length
    : !matches.length &&
      ((matchView === 'All' && recent.loading) ||
        (!competitionMatches.length &&
          (loading ||
            (!!snapshot?.refreshing && !viewStatus.updatedAt && !viewStatus.fixtureUpdatedAt && !viewStatus.error))));
  const checkingFixtures = !historyView && !waiting && fixturesUnconfirmed && matchView !== 'Live';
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
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || compareSimultaneous(a, b))
      .slice(0, 5);
  }, [liveEmptyWithNext, competitionMatches, settings?.favorites, settings?.followedOnly, now]);
  const upNextDayLabel = useMemo(() => {
    if (!upNextMatches.length) return null;
    const dayGroups = groupFixtures(upNextMatches, [], day, 'fixtures');
    return dayGroups.length === 1
      ? dayGroups[0].label
      : `${dayGroups[0].label} – ${dayGroups[dayGroups.length - 1].label}`;
  }, [upNextMatches, day]);
  const upNextLeagues = useMemo(
    () =>
      groupByCompetition
        ? groupMatchesByLeague(upNextMatches)
        : [{ league: activeSingleCompetition ?? 'premierLeague', matches: upNextMatches }],
    [groupByCompetition, activeSingleCompetition, upNextMatches],
  );
  const hiddenLive = partitionHiddenLive({
    all: allMatches ?? [],
    inCompetitions: competitionMatches,
    followed: matchesView(competitionMatches, 'Live', settings?.favorites ?? [], settings?.followedOnly),
    visible: byView.Live,
  });
  const liveEmpty = liveEmptyState({
    checking: liveChecking,
    scoreError: liveStatusUnavailable,
    savedLive,
    live,
    followedOnly: !!settings?.followedOnly,
    view: matchView,
    competition: activeSingleCompetition ? competitionName(activeSingleCompetition) : 'live',
    both: multiCompetition,
    hiddenLiveByCompetition: hiddenLive.byCompetition,
    hiddenLiveByFollowing: hiddenLive.byFollowing,
    hiddenLiveBySearch: hiddenLive.bySearch,
    searchQuery: matchQuery,
    upcoming: upNextMatches,
    now,
  });
  const trimmedQuery = matchQuery.trim();
  const searchQueryEcho = trimmedQuery.length > 24 ? `${trimmedQuery.slice(0, 24)}…` : trimmedQuery;
  const emptyIcon = searchEmpty ? (
    <Search size={24} aria-hidden="true" />
  ) : liveEmpty || feedUnavailable || listError ? (
    <Radio size={24} aria-hidden="true" />
  ) : (
    <CalendarX size={24} aria-hidden="true" />
  );
  const emptyTitle = searchEmpty
    ? searchElsewhere
      ? `No ${searchCompetitionName} matches for “${searchQueryEcho}”`
      : `No matches for “${searchQueryEcho}”`
    : feedUnavailable
      ? 'Unable to load matches'
      : checkingFixtures
        ? activeSingleCompetition
          ? `Checking ${competitionName(activeSingleCompetition)} fixtures`
          : 'Checking fixtures'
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
    ? settings?.followedOnly
      ? 'Following only is on, so the search only looks at clubs you follow.'
      : searchElsewhere
        ? `This search only covers the ${searchCompetitionName}.`
        : 'Try another club name or clear the search filter.'
    : feedUnavailable
      ? (error ?? 'The widget’s saved fixtures could not be loaded. Try again in a moment.')
      : checkingFixtures
        ? 'Fixtures will appear when the first check completes.'
        : (liveEmpty?.message ??
          (listError
            ? historyView
              ? 'Could not update results. Any saved results remain available.'
              : viewStatus.partial
                ? `Available data was saved, but some updates could not be confirmed.${
                    listFailureDetail ? ` ${listFailureDetail}.` : ''
                  }`
                : 'Could not update the feed. Any saved fixtures remain available.'
            : followingEmpty
              ? settings?.favorites.length
                ? 'Your followed clubs have no matches in this competition window.'
                : 'Follow a club in Settings to see its matches here.'
              : upcomingEmpty
                ? `No ${competitionMatchesLabel} are scheduled in the next ${windowLabel} days.${
                    abnormalUpcoming ? ' Postponed and cancelled fixtures are listed under All.' : ''
                  }`
                : historyView
                  ? `No completed ${competitionMatchesLabel} were found recently.`
                  : `No ${competitionMatchesLabel} are available for the next ${windowLabel} days.`));
  const emptyAction = searchEmpty
    ? settings?.followedOnly
      ? 'search-all-clubs'
      : searchElsewhere
        ? 'switch-competition'
        : 'clear-search'
    : feedUnavailable
      ? !native && error === 'Match data is available in the desktop app.'
        ? null
        : 'retry'
      : checkingFixtures
        ? null
        : liveEmpty?.canShowAll
          ? 'show'
          : (liveEmpty && liveStatusUnavailable) || listError
            ? 'retry'
            : followingEmpty || upcomingEmpty
              ? 'show'
              : null;
  const orderedMatches = useMemo(
    () =>
      upNextMatches.length
        ? upNextLeagues.flatMap((league) => league.matches)
        : groups.flatMap((group) =>
            group.leagues.length ? group.leagues.flatMap((league) => league.matches) : group.matches,
          ),
    [groups, upNextLeagues, upNextMatches.length],
  );
  const selectedIndex = selected ? orderedMatches.findIndex((m) => m.id === selected.id) : -1;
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
  const listEndScope = historyView
    ? 'Recent results'
    : matches.some((match) => match.status === 'fulltime')
      ? `Next ${windowLabel} days and recent results`
      : `Next ${windowLabel} days`;
  const listEndLabel = `${listEndScope} · ${matches.length} ${matches.length === 1 ? 'match' : 'matches'}${
    settings?.followedOnly ? ' · followed clubs' : ''
  }`;
  const refreshSpinning = ticker
    ? busy
    : view === 'detail'
      ? busy || detailBusy
      : view === 'home' && tableView
        ? standings.loading
        : view === 'home' && historyView
          ? recent.loading
          : busy;
  const refreshBusy =
    refreshSpinning ||
    ((ticker || (view !== 'detail' && !(view === 'home' && (historyView || tableView)))) && refreshCooling);
  const refreshLabel =
    view === 'detail'
      ? 'Refresh match details and scores'
      : view === 'home' && tableView
        ? 'Refresh league table'
        : view === 'home' && historyView
          ? 'Refresh results'
          : 'Refresh fixtures and scores';
  const listShowsScores = view === 'home' && !tableView && !historyView && !upcomingView;
  const liveScores = liveScoreStatus(
    snapshot,
    ticker
      ? tickerMatch
        ? [tickerMatch]
        : []
      : listShowsScores
        ? matches
        : view === 'settings'
          ? competitionMatches
          : [],
  );
  const limitedUntil = rateLimitedUntil(snapshot);
  const viewingCompletedDetail = view === 'detail' && detailMatch?.status === 'fulltime';
  const standingsLeagueInfo = leagueInfo(activeTableLeague);
  type SectionSource = {
    name: string;
    scope?: string;
    detailName?: string;
    updatedAt?: string | null;
    error?: string | null;
    stale?: boolean;
    loading: boolean;
    freshWindowMs: number;
    tracksFeedRefresh: boolean;
  };
  const sectionSource: SectionSource | null =
    !ticker && view === 'detail'
      ? {
          name: 'Details',
          ...detailSource,
          loading: detailBusy,
          freshWindowMs: 15 * 60_000,
          tracksFeedRefresh: false,
        }
      : !ticker && view === 'home' && tableView
        ? {
            name: 'Standings',
            detailName: `${standingsLeagueInfo.name} standings`,
            updatedAt: standings.data?.updatedAt,
            error: standings.error,
            stale: standings.data?.stale,
            loading: standings.loading,
            freshWindowMs: 15 * 60_000,
            tracksFeedRefresh: false,
          }
        : !ticker && view === 'home' && historyView
          ? {
              name: 'Results',
              detailName: 'Recent results',
              ...viewResults,
              stale: !!viewResults.error,
              loading: recent.loading,
              freshWindowMs: 6 * 60 * 60_000,
              tracksFeedRefresh: false,
            }
          : !ticker && view === 'home' && upcomingView
            ? {
                name: 'Fixtures',
                detailName: 'Upcoming fixtures',
                updatedAt: viewStatus.fixtureUpdatedAt ?? viewStatus.updatedAt,
                error: viewStatus.fixtureError ?? (viewStatus.scoreError ? null : viewStatus.error),
                stale: !!viewStatus.fixtureError || (!viewStatus.scoreError && !!viewStatus.error),
                loading: !!snapshot?.refreshing,
                freshWindowMs: 6 * 60 * 60_000,
                tracksFeedRefresh: true,
              }
            : null;
  const effectiveError = sectionSource ? sectionSource.error : liveScores ? liveScores.error : viewStatus.error;
  const checkedAt = Date.now();
  const feedStatus = footerStatus(snapshot, competitionView, checkedAt, refreshFailed, liveScores, {
    loading,
    feedUnavailable,
    freshWindowMs: sectionSource?.freshWindowMs,
    section: sectionSource,
  });
  const effectiveTimestamp = feedStatus.retryAfter ?? feedStatus.timestamp;
  const feedRefreshFailed = (!sectionSource || sectionSource.tracksFeedRefresh) && refreshFailed;
  const statusLabel =
    !sectionSource && feedStatus.label === 'Updated' && view === 'home' ? 'Scores updated' : feedStatus.label;
  const livePolling =
    view === 'detail' && detailMatch
      ? isLive(detailMatch) && !detailMatch.scoreStale
      : !!liveScores && !liveScores.stale;
  const staleDuringLive = livePolling && feedStatus.ageMs !== null && feedStatus.ageMs > LIVE_SCORE_STALE_MS;
  const freshWindowMs = sectionSource?.freshWindowMs ?? DEFAULT_FRESH_WINDOW_MS;
  const connectionState =
    feedStatus.state === 'live' ||
    (feedStatus.state === 'refreshing' &&
      livePolling &&
      feedStatus.ageMs !== null &&
      feedStatus.ageMs <= LIVE_SCORE_STALE_MS &&
      !effectiveError)
      ? 'is-live'
      : feedStatus.state === 'stale' ||
          feedStatus.state === 'offline' ||
          feedStatus.state === 'error' ||
          (feedStatus.state === 'refreshing' && staleDuringLive)
        ? 'is-stale'
        : feedStatus.state === 'fresh' ||
            (feedStatus.state === 'refreshing' &&
              feedStatus.ageMs !== null &&
              feedStatus.ageMs < freshWindowMs &&
              !effectiveError)
          ? feedStatus.ageMs !== null && feedStatus.ageMs < RECENT_FRESH_MS
            ? 'is-fresh is-recent'
            : 'is-fresh'
          : '';
  const connectionMeaning = feedStatus.detail;
  const statusAbsolute = effectiveTimestamp
    ? `${dateLabel(effectiveTimestamp)} ${timeLabel(effectiveTimestamp)}`
    : undefined;
  const statusTime = effectiveTimestamp
    ? limitedUntil
      ? timeLabel(effectiveTimestamp)
      : relativeAge(effectiveTimestamp, checkedAt)
    : undefined;
  const statusTimeRecent =
    (feedStatus.tone === 'fresh' || feedStatus.tone === 'live') &&
    feedStatus.ageMs !== null &&
    feedStatus.ageMs < RECENT_FRESH_MS &&
    !limitedUntil;
  const doRefresh = async () => {
    setRefreshing(true);
    try {
      return await refresh();
    } finally {
      setRefreshing(false);
    }
  };
  const switchSearchCompetition = async (league: Competition) => {
    if (!(await save({ competitionView: league }))) return;
    // Keep the user in the search field with the query intact while the other
    // competition's fixtures load.
    scheduleFocus(() => matchSearchRef.current?.focus({ preventScroll: true }));
    void doRefresh();
  };
  const searchAllCompetitions = async () => {
    if (!(await save({ competitionView: 'all' }))) return;
    scheduleFocus(() => matchSearchRef.current?.focus({ preventScroll: true }));
    void doRefresh();
  };
  const searchAllClubs = async () => {
    if (!(await save({ followedOnly: false }))) return;
    scheduleFocus(() => matchSearchRef.current?.focus({ preventScroll: true }));
  };
  const refreshFeed = () => {
    if (!ticker && view === 'home' && matchView === 'All' && native) recent.retry();
    void doRefresh().then((ok) => {
      if (!ok || !mounted.current) return;
      if (refreshCooldownTimer.current) clearTimeout(refreshCooldownTimer.current);
      setRefreshCooling(true);
      refreshCooldownTimer.current = setTimeout(() => {
        refreshCooldownTimer.current = null;
        setRefreshCooling(false);
      }, 15_000);
    });
  };
  const refreshCurrent = () => {
    if (refreshBusy) return;
    if (ticker) {
      refreshFeed();
    } else if (view === 'detail') {
      detailRefresh.current?.refresh();
      void doRefresh();
    } else if (view === 'home' && tableView) {
      standings.retry();
    } else if (view === 'home' && historyView) {
      recent.retry();
    } else if (!refreshCooling) {
      refreshFeed();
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
  const retryStandings = (event: MouseEvent<HTMLButtonElement>) => {
    recoveryFocus.current = document.activeElement === event.currentTarget ? event.currentTarget : null;
    standings.retry();
  };
  useEffect(() => {
    if (view !== 'home') {
      recoveryFocus.current = null;
      return;
    }
    const trigger = recoveryFocus.current;
    if (!trigger || (tableView ? standings.loading : busy || (historyView && recent.loading))) return;
    recoveryFocus.current = null;
    if (document.activeElement !== trigger && document.activeElement !== document.body) return;
    if (trigger.isConnected) {
      trigger.focus({ preventScroll: true });
      return;
    }
    const list = root.current?.querySelector<HTMLElement>('.match-list');
    const target = tableView
      ? root.current?.querySelector<HTMLElement>('.footer-actions button[aria-label="Refresh"]')
      : matches.length
        ? list?.querySelector<HTMLElement>('.match-open')
        : !feedUnavailable && !listError
          ? root.current?.querySelector<HTMLElement>('.fixture-tabs button[aria-pressed="true"]')
          : null;
    target?.focus({ preventScroll: true });
  }, [
    busy,
    matches.length,
    matchView,
    view,
    listError,
    error,
    historyView,
    recent.loading,
    feedUnavailable,
    tableView,
    standings.loading,
    standings.error,
    standings.data?.stale,
  ]);
  const toggleTicker = async () => {
    pendingOpen.current = null;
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
    openPanel('detail', () => {
      restoreFocus.current = matchButtonId(match.id);
      setOpenedFromTicker(true);
      setSelected(match);
    });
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
    if (settings && event.ctrlKey && !event.altKey && !event.metaKey && ['=', '+', '-', '0'].includes(event.key)) {
      event.preventDefault();
      const current = Math.max(0, TEXT_SIZES.indexOf(settings.textSize ?? 100));
      const next =
        event.key === '0' ? 0 : Math.min(TEXT_SIZES.length - 1, Math.max(0, current + (event.key === '-' ? -1 : 1)));
      if (next !== current) void save({ textSize: TEXT_SIZES[next] });
      return;
    }
    if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLSelectElement)) {
      if (root.current?.querySelector('.alert-menu, .card-menu, .competition-menu')) {
        event.preventDefault();
        return;
      }
      if (pendingOpen.current) {
        event.preventDefault();
        pendingOpen.current = null;
      } else if (ticker) {
        event.preventDefault();
        void toggleTicker();
      } else if (view !== 'home') {
        event.preventDefault();
        back();
      } else if (queryNeedle) {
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
      scheduleFocus(() => root.current?.querySelector<HTMLInputElement>('.match-list input[type="search"]')?.focus());
    } else if (
      view === 'detail' &&
      (key === '[' ||
        key === ']' ||
        ((key === 'ArrowLeft' || key === 'ArrowRight') &&
          !(event.target instanceof Element && event.target.closest('[role="tablist"], [role="group"], summary'))))
    ) {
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
  const showOnboarding = !!settings && !tableView && (savingOnboarding || settings.onboardingCompleted === false);
  const onboardingSavedCopy = useMemo(() => {
    if (!onboardingSaved) return '';
    if (!onboardingSaved.length) return 'Setup done. Follow a club any time in Settings.';
    const clubName = (id: string) => {
      const saved = settings?.favoriteClubs?.[id];
      if (saved) return saved.name;
      for (const match of allMatches ?? []) {
        if (match.home.id === id) return match.home.name;
        if (match.away.id === id) return match.away.name;
      }
      return null;
    };
    const names = onboardingSaved.map(clubName).filter((name): name is string => !!name);
    const live = competitionMatches.filter((match) => isLive(match) && followsTeam(match, onboardingSaved)).length;
    const who = names.length === onboardingSaved.length ? nameList(names) : `${onboardingSaved.length} clubs`;
    return `Following ${who}${live ? ` · ${live} live now` : ''}`;
  }, [onboardingSaved, settings?.favoriteClubs, allMatches, competitionMatches]);
  useEffect(() => {
    setOnboardingSaved(null);
    onboardingSavedTrigger.current = null;
  }, [view, matchView]);
  useEffect(() => {
    if (showOnboarding || !onboardingSaved || !onboardingSavedTrigger.current) return;
    const trigger = onboardingSavedTrigger.current;
    onboardingSavedTrigger.current = null;
    if (document.activeElement === trigger || document.activeElement === document.body) {
      onboardingSavedRef.current?.focus();
    }
  }, [showOnboarding, onboardingSaved]);
  // One derivation for both the word and the state hook, so the ticker can never
  // wear a styling that contradicts the word it shows.
  const tickerFreshness: 'unavailable' | 'paused' | 'saved' | 'checking' | 'fresh' = feedUnavailable
    ? 'unavailable'
    : limitedUntil
      ? 'paused'
      : effectiveError || refreshFailed
        ? 'saved'
        : loading || fixturesUnconfirmed
          ? 'checking'
          : effectiveTimestamp && feedStatus.ageMs !== null && feedStatus.ageMs < freshWindowMs
            ? 'fresh'
            : 'saved';
  const tickerFreshnessLabel = {
    unavailable: 'Unavailable',
    paused: 'Paused',
    saved: 'Saved',
    checking: 'Checking…',
    fresh: 'Updated',
  }[tickerFreshness];
  const tickerFreshnessReadout = {
    label: tickerFreshnessLabel,
    time: statusTime === 'just now' ? 'now' : statusTime,
    at: effectiveTimestamp ?? undefined,
    state: tickerFreshness,
    title: [
      statusLabel,
      statusAbsolute,
      effectiveError,
      limitedUntil ? `ESPN is rate limiting requests until ${timeLabel(limitedUntil)}` : undefined,
    ]
      .filter(Boolean)
      .join(' · '),
    refreshing: refreshSpinning,
    refreshDisabled: refreshBusy,
    onRefresh: refreshCurrent,
  };
  const MatchDetailsComponent = matchDetailsModule?.MatchDetails ?? null;
  const SettingsPanelComponent = settingsPanelModule?.SettingsPanel ?? null;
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
      data-text-size={ticker ? 100 : (settings?.textSize ?? textSizeHint)}
      style={
        {
          '--panel-opacity': panelOpacity / 100,
          '--text-scale': ticker ? 1 : (settings?.textSize ?? textSizeHint) / 100,
        } as CSSProperties
      }
    >
      <header
        className="header"
        data-tauri-drag-region
        onMouseDown={(event) => {
          // Tauri starts a native drag (and attempts double-click maximize) on
          // the second mousedown of a drag region, so the DOM dblclick cannot
          // be relied on in WebView2. Handle detail === 2 here instead and
          // stop it reaching Tauri's document-level handler; single clicks
          // still drag. Buttons keep their own clicks and never start a drag.
          if (event.detail !== 2) return;
          if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea')) return;
          event.preventDefault();
          event.stopPropagation();
          void toggleTicker();
        }}
      >
        <div className="brand" data-tauri-drag-region>
          <span className="brand-icon" data-tauri-drag-region>
            <img
              src="/logo.png"
              alt=""
              width={64}
              height={64}
              draggable={false}
              aria-hidden="true"
              decoding="async"
              data-tauri-drag-region
            />
          </span>
          <div data-tauri-drag-region>
            <h1 data-tauri-drag-region>matchradar</h1>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="icon-button"
            title={
              settings?.alwaysOnTop
                ? 'Pinned on top · click to unpin'
                : 'Pin on top · keep the widget above other windows'
            }
            disabled={!settings}
            onClick={() => settings && void save({ alwaysOnTop: !settings.alwaysOnTop })}
            aria-label="Always on top"
            aria-pressed={!!settings?.alwaysOnTop}
          >
            {settings?.alwaysOnTop ? <Pin size={14} aria-hidden="true" /> : <PinOff size={14} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button"
            title={ticker ? 'Expand the full widget' : 'Collapse to a slim match ticker'}
            onClick={() => void toggleTicker()}
            aria-label="Ticker mode"
            aria-pressed={ticker}
          >
            {ticker ? <Maximize2 size={14} aria-hidden="true" /> : <Minimize2 size={14} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button hide-tray"
            title={
              native
                ? shortcutUnavailable || globalShortcut === 'Off'
                  ? 'Hide to system tray · use the tray icon to reopen'
                  : `Hide to system tray · ${globalShortcut} reopens`
                : 'Hide to tray is available in the desktop app'
            }
            disabled={!native}
            onClick={hideWindow}
            aria-label="Hide to tray"
          >
            <Minus size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      {ticker ? (
        <TickerView
          match={tickerMatch}
          checking={loading || fixturesUnconfirmed}
          followedOnly={settings?.followedOnly}
          feedError={tickerMatch ? null : feedUnavailable ? (error ?? 'Could not load matches.') : viewStatus.error}
          freshness={tickerFreshnessReadout}
          homeFavorite={!!settings && !!tickerMatch && settings.favorites.includes(tickerMatch.home.id)}
          awayFavorite={!!settings && !!tickerMatch && settings.favorites.includes(tickerMatch.away.id)}
          goalTransition={tickerMatch ? (liveFeedback.get(tickerMatch.id)?.goalTransition ?? null) : null}
          recentActivity={tickerMatch ? (liveFeedback.get(tickerMatch.id)?.recentActivity ?? null) : null}
          liveHighlightEnabled={
            tickerMatch
              ? (liveFeedback.get(tickerMatch.id)?.highlightEnabled ?? liveEventHighlights)
              : liveEventHighlights
          }
          reducedMotion={settings?.reducedMotion ?? false}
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
        SettingsPanelComponent ? (
          <SettingsPanelComponent
            settings={settings}
            matches={allMatches ?? []}
            save={save}
            back={back}
            backLabel={settingsReturn.current === 'detail' ? 'Back to match' : 'Back to matches'}
            shortcutUnavailable={shortcutUnavailable}
            retryShortcut={() => checkShortcut(true)}
            initialSection={settingsSection}
          />
        ) : (
          <SkeletonRows rows={6} label="Loading settings" />
        )
      ) : view === 'detail' && selected && settings ? (
        MatchDetailsComponent ? (
          <MatchDetailsComponent
            ref={detailRefresh}
            onBusyChange={setDetailBusy}
            onSummaryStatus={setDetailSource}
            onSummaryData={handleOpenSummary}
            sessions={matchSessions.current}
            key={`${selected.id}:${notificationRequest}`}
            match={detailMatch ?? selected}
            settings={settings}
            goalTransition={liveFeedback.get((detailMatch ?? selected).id)?.goalTransition ?? null}
            liveHighlightEnabled={
              liveFeedback.get((detailMatch ?? selected).id)?.highlightEnabled ?? liveEventHighlights
            }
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
          <SkeletonRows rows={3} label="Loading match details" variant="detail" />
        )
      ) : (
        <>
          <nav
            ref={(node) => {
              fixtureTabsRef.current = node;
              return wheelScrollX(node);
            }}
            className="centre-tabs fixture-tabs chip-strip"
            aria-label="Fixture views"
          >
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
                  title={viewTooltips[name]}
                  tabIndex={matchView === name ? 0 : -1}
                  onClick={() => selectMatchView(name)}
                  onKeyDown={(event) => {
                    const current = VIEWS.indexOf(name);
                    const next =
                      event.key === 'ArrowRight'
                        ? (current + 1) % VIEWS.length
                        : event.key === 'ArrowLeft'
                          ? (current + VIEWS.length - 1) % VIEWS.length
                          : event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? VIEWS.length - 1
                              : undefined;
                    if (next === undefined) return;
                    event.preventDefault();
                    selectMatchView(VIEWS[next]);
                    fixtureTabsRef.current?.querySelectorAll<HTMLElement>('button')[next]?.focus();
                  }}
                >
                  {showLiveDot && <i className="dot tab-live-dot" aria-hidden="true" />}
                  <span className="tab-label" data-label={name}>
                    <span>{name}</span>
                  </span>
                  {(count !== undefined ||
                    (name === 'Results' && viewResults.error) ||
                    (name === 'Live' && viewStatus.scoreError)) && (
                    <span className={'tab-count' + (count === 0 ? ' is-zero' : '')} aria-hidden="true">
                      {count ?? '—'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div
            className={'match-list' + (denseList ? ' is-dense' : '')}
            onScroll={(event) => {
              if (!restoringHomeScroll.current)
                rememberHomeScroll(homeTabMemory.current, matchView, event.currentTarget.scrollTop);
            }}
            onWheel={cancelHomeRestore}
            onPointerOver={() => void preloadMatchDetails()}
            onPointerDown={() => {
              cancelHomeRestore();
              void preloadMatchDetails();
            }}
            onFocus={() => void preloadMatchDetails()}
            onTouchStart={cancelHomeRestore}
          >
            {!tableView && !showOnboarding && settings && (
              <div className="filter-strip">
                <CompetitionPicker
                  value={competitionView}
                  onChange={(value) => void save({ competitionView: value })}
                  disabled={!settings}
                  compact
                />
                <label className="match-search">
                  <Search size={14} aria-hidden="true" />
                  <input
                    ref={matchSearchRef}
                    type="search"
                    aria-label="Search matches"
                    title="Filters rows and tab counts by club, code or competition"
                    placeholder="Search"
                    value={matchQuery}
                    onChange={(event) => setMatchQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        if (queryNeedle) setMatchQuery('');
                        else matchSearchRef.current?.blur();
                      }
                    }}
                  />
                  {!queryNeedle && (
                    <kbd className="search-shortcut" aria-hidden="true">
                      /
                    </kbd>
                  )}
                </label>
                <button
                  className="following-filter"
                  aria-label="Following only"
                  title="Show only followed clubs in rows and tab counts"
                  aria-pressed={!!settings?.followedOnly}
                  disabled={!settings}
                  onClick={() => void save({ followedOnly: !settings?.followedOnly })}
                >
                  <Star size={14} fill={settings?.followedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
                  <span className="following-label">Following</span>
                </button>
              </div>
            )}
            {showOnboarding && (
              <OnboardingCard
                settings={settings}
                saving={savingOnboarding}
                onComplete={async (patch, trigger) => {
                  setSavingOnboarding(true);
                  const savedFavorites = patch.favorites ?? [];
                  const saved = await save(patch);
                  setSavingOnboarding(false);
                  if (!saved) return;
                  setMatchView('All');
                  onboardingSavedTrigger.current = trigger;
                  setOnboardingSaved(savedFavorites);
                }}
              />
            )}
            {!showOnboarding && onboardingSaved && (
              <div className="notice" role="status" tabIndex={-1} ref={onboardingSavedRef}>
                <span>{onboardingSavedCopy}</span>{' '}
                {!!onboardingSaved.length && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      void save({ followedOnly: true });
                      setOnboardingSaved(null);
                    }}
                  >
                    Show followed clubs
                  </button>
                )}
              </div>
            )}
            {tableView ? (
              <StandingsTable
                tableLeague={activeTableLeague}
                onSelectLeague={(league) => {
                  resetHomeScroll(homeTabMemory.current, 'Table');
                  setTableLeagueChoice(league);
                }}
                homeLeague={activeSingleCompetition}
                matches={standingsMatches}
                table={standings.data}
                loading={standings.loading}
                error={standings.error}
                onRetry={retryStandings}
                settings={settings}
                onToggleFollow={toggleFollowTeam}
                onOpenMatch={openMatch}
                expandedId={tableExpandedClub?.league === activeTableLeague ? tableExpandedClub.id : null}
                onToggleExpanded={(id) =>
                  setTableExpandedClub((current) =>
                    current?.league === activeTableLeague && current.id === id
                      ? null
                      : { league: activeTableLeague, id },
                  )
                }
              />
            ) : (
              <>
                {listError && !!matches.length && (
                  <div
                    className="offline-banner"
                    role="status"
                    title={[listFailureDetail, listError].filter(Boolean).join(' · ') || undefined}
                  >
                    <span>
                      {historyView
                        ? 'Results update failed · cached results retained'
                        : viewStatus.partial
                          ? 'Partial update · some data may be stale'
                          : 'Update failed · saved data is unchanged'}
                      {listFailureSummary && ` · ${listFailureSummary}`}
                    </span>
                    <button onClick={retryFeed} disabled={historyView ? recent.loading : busy}>
                      Retry
                    </button>
                  </div>
                )}
                {waiting ? (
                  <SkeletonRows rows={6} label="Loading fixtures" />
                ) : !matches.length ? (
                  liveEmpty && liveEmptyWithNext ? (
                    <LiveEmptyState
                      state={liveEmpty}
                      onRecovery={liveEmptyRecovery}
                      onViewAllUpcoming={() => selectMatchView('Upcoming')}
                      upcomingDayLabel={upNextDayLabel}
                    >
                      {settings && upNextMatches.length > 0
                        ? upNextLeagues.map((leagueGroup) => (
                            <div className="empty-up-next-league" key={leagueGroup.league ?? 'default'}>
                              {groupByCompetition && (
                                <div className="competition-group-title">
                                  <span>
                                    <CompetitionMark league={leagueGroup.league} />
                                    {competitionName(leagueGroup.league)}
                                  </span>
                                </div>
                              )}
                              {leagueGroup.matches.map((match) => (
                                <MatchCard
                                  key={match.id}
                                  match={match}
                                  {...cardView(match)}
                                  onOpen={openMatch}
                                  onWatch={watchInTicker}
                                  onOpenAlertSettings={openAlertSettings}
                                  showCompetition={tagCompetition}
                                  showDate
                                />
                              ))}
                            </div>
                          ))
                        : undefined}
                    </LiveEmptyState>
                  ) : liveEmpty && matchView === 'Live' && hiddenLive.bySearch > 0 && liveEmpty.kind === 'filtered' ? (
                    <>
                      <LiveEmptyState state={liveEmpty} onRecovery={liveEmptyRecovery} />
                      {searchInAll && (
                        <div className="empty-actions">
                          <button type="button" className="outline-button" onClick={() => selectMatchView('All')}>
                            Show in All
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div
                      className={'empty' + (feedUnavailable || listError ? ' is-warning' : '')}
                      role={feedUnavailable ? 'alert' : undefined}
                    >
                      {emptyIcon}
                      <h2>{emptyTitle}</h2>
                      {emptyMessage && <p>{emptyMessage}</p>}
                      {searchEmpty ? (
                        <div className="empty-actions">
                          {searchInAll && (
                            <button type="button" className="outline-button" onClick={() => selectMatchView('All')}>
                              Show in All
                            </button>
                          )}
                          {settings?.followedOnly ? (
                            <>
                              <button type="button" className="outline-button" onClick={() => void searchAllClubs()}>
                                <Star size={14} aria-hidden="true" />
                                Search all clubs
                              </button>
                              <button type="button" className="text-button" onClick={showAllMatches}>
                                Clear search
                              </button>
                            </>
                          ) : otherSearchCompetition ? (
                            <>
                              <button
                                type="button"
                                className="outline-button"
                                onClick={() => void switchSearchCompetition(otherSearchCompetition)}
                              >
                                <Search size={14} aria-hidden="true" />
                                Search {competitionName(otherSearchCompetition)}
                              </button>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => void searchAllCompetitions()}
                              >
                                Search all competitions
                              </button>
                              <button type="button" className="text-button" onClick={showAllMatches}>
                                Clear search
                              </button>
                            </>
                          ) : !searchInAll ? (
                            <button type="button" className="outline-button" onClick={showAllMatches}>
                              Clear search
                            </button>
                          ) : (
                            <button type="button" className="text-button" onClick={showAllMatches}>
                              Clear search
                            </button>
                          )}
                        </div>
                      ) : emptyAction === 'show' ? (
                        <>
                          <button type="button" className="outline-button" onClick={showAllMatches}>
                            Show all matches
                          </button>
                          {followingEmpty && (
                            <button type="button" className="outline-button" onClick={() => openSettings('Teams')}>
                              Follow clubs
                            </button>
                          )}
                        </>
                      ) : emptyAction === 'retry' ? (
                        <button
                          type="button"
                          className="outline-button"
                          onClick={retryFeed}
                          disabled={historyView ? recent.loading : busy}
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                          Retry
                        </button>
                      ) : null}
                    </div>
                  )
                ) : (
                  settings &&
                  groups.map(({ key, label, matches: items, leagues }, groupIndex) => {
                    const completed = key.startsWith('completed-');
                    const previous = groups[groupIndex - 1];
                    const startsResults =
                      matchView === 'All' && completed && previous && !previous.key.startsWith('completed-');
                    const firstLeague = items[0]?.league ?? 'premierLeague';
                    const bandLeague =
                      tagCompetition && items.every((m) => (m.league ?? 'premierLeague') === firstLeague)
                        ? firstLeague
                        : null;
                    const duplicateDayLabel = !historyView && completed && previous?.label === label;
                    return (
                      <section key={key} aria-labelledby={'date-group-' + key}>
                        <h2
                          id={'date-group-' + key}
                          className={
                            'group-title ' + (key === 'live' && items.some((m) => !m.scoreStale) ? 'live-group' : '')
                          }
                        >
                          <span>
                            {completed && <span className="sr-only">Results, </span>}
                            {startsResults && (
                              <span className="results-prefix" aria-hidden="true">
                                Results
                              </span>
                            )}
                            {duplicateDayLabel ? 'Earlier today' : label}
                          </span>
                          {bandLeague && (
                            <span className="group-competition">
                              <span className="sr-only">, </span>
                              <CompetitionMark league={bandLeague} />
                              <span>{competitionName(bandLeague)}</span>
                            </span>
                          )}
                        </h2>
                        {(() => {
                          const card = (match: Match, index: number) => (
                            <MatchCard
                              key={match.id}
                              dense={denseList}
                              initiallyVisible={groupIndex === 0 && index < 16}
                              match={match}
                              {...cardView(match)}
                              onOpen={openMatch}
                              onWatch={watchInTicker}
                              onOpenAlertSettings={openAlertSettings}
                              showCompetition={tagCompetition && !bandLeague}
                              hideRoutineFt={historyView && tagCompetition}
                              scoreChange={
                                scoreChanges[match.id] && now.getTime() - scoreChanges[match.id].at < SCORE_CHANGE_MS
                                  ? scoreChanges[match.id]
                                  : undefined
                              }
                            />
                          );
                          if (!leagues.length) {
                            return items.map(card);
                          }
                          return leagues.map((leagueGroup) => (
                            <section className="competition-group" key={leagueGroup.league}>
                              <h3 className="competition-group-title">
                                <span>
                                  <CompetitionMark league={leagueGroup.league} />
                                  {competitionName(leagueGroup.league)}
                                </span>
                              </h3>
                              {leagueGroup.matches.map(card)}
                            </section>
                          ));
                        })()}
                      </section>
                    );
                  })
                )}
                {listComplete && <p className="list-end">{listEndLabel}</p>}
              </>
            )}
          </div>
        </>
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
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {!ticker && (
        <footer>
          <div
            className="connection-info"
            title={[
              connectionMeaning,
              sectionSource?.detailName ?? statusLabel,
              statusAbsolute,
              !sectionSource && view === 'home' && matchView === 'All' && viewStatus.fixtureUpdatedAt
                ? `Fixtures updated ${relativeAge(viewStatus.fixtureUpdatedAt, checkedAt)}`
                : undefined,
              !sectionSource && view === 'home' && matchView === 'All' && viewResults.updatedAt
                ? `Results updated ${relativeAge(viewResults.updatedAt, checkedAt)}`
                : undefined,
              effectiveError,
              feedRefreshFailed ? `Refresh to try again · ${refreshLabel.toLowerCase()}` : undefined,
              viewingCompletedDetail
                ? 'Completed match · refresh manually to re-sync'
                : livePolling
                  ? 'Live scores refresh automatically during play.'
                  : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            <span className={`connection ${connectionState}`} data-tone={feedStatus.tone} aria-hidden="true" />
            <div className="status-copy">
              <span role="status">{statusLabel}</span>{' '}
              {statusTime && !statusTimeRecent && !statusLabel.endsWith('…') && (
                <time dateTime={effectiveTimestamp ?? undefined}>{statusTime}</time>
              )}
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
              onPointerDown={() => void preloadSettingsPanel()}
              onFocus={() => void preloadSettingsPanel()}
              onClick={() => (view === 'settings' ? back() : openSettings())}
              disabled={!settings}
              aria-label="Settings"
              aria-pressed={view === 'settings'}
            >
              <Settings size={14} aria-hidden="true" />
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
              aria-disabled={refreshBusy}
              aria-label="Refresh"
              aria-busy={refreshSpinning}
            >
              <RefreshCw size={14} className={refreshSpinning ? 'spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-score-announcer>
        {scoreAnnouncement}
      </div>
    </main>
  );
}
