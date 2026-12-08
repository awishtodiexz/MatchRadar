import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import Maximize2 from 'lucide-react/icons/maximize-2';
import Minus from 'lucide-react/icons/minus';
import Pin from 'lucide-react/icons/pin';
import PinOff from 'lucide-react/icons/pin-off';
import RectangleHorizontal from 'lucide-react/icons/rectangle-horizontal';
import Radio from 'lucide-react/icons/radio';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Search from 'lucide-react/icons/search';
import Settings from 'lucide-react/icons/settings';
import Star from 'lucide-react/icons/star';
import X from 'lucide-react/icons/x';
import { compareSimultaneous, groupFixtures, isInProgress, isLive } from './fixtures';
import {
  competitionName,
  competitionSlug,
  competitionStatus,
  failureDetail,
  liveScoreStatus,
  rateLimitedUntil,
  resultsFailureDetail,
  resultsStatus,
  updateStatus,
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
import { liveEmptyState } from './emptyState';
import type { MatchView } from './matchViews';
import { TEXT_SIZES } from './types';
import type { Competition, Match, Team, TextSize } from './types';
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
import { championsLeagueClubs, clubMatchesSearch, domesticClubs, searchText } from './teams';
import { isAppVisible, setNativeVisible } from './windowVisibility';
import type { MatchDetailsHandle } from './components/MatchDetails';
import type { MatchMemory } from './matchMemory';
import './matches-list.css';
import { wheelScrollX } from './wheelScrollX';

const VIEWS = ['All', 'Live', 'Upcoming', 'Results', 'Table'] as const;
const SHORTCUT_NOTICE_KEY = 'matchradar.shortcutNoticeShown';
const SHORTCUT_MESSAGE =
  'Ctrl+Shift+M is used by another app, so the MatchRadar shortcut is off. Open the widget from the tray icon instead.';
const followsTeam = (match: Match, favorites: string[]) =>
  favorites.includes(match.home.id) || favorites.includes(match.away.id);
const matchesClubQuery = (match: Match, query: string) =>
  clubMatchesSearch(match.home, query) ||
  clubMatchesSearch(match.away, query) ||
  searchText(match.competition).includes(query);
const groupMatchesByLeague = (matches: Match[]) =>
  ALL_COMPETITIONS.map((league) => ({
    league,
    matches: matches.filter((match) => (match.league ?? 'premierLeague') === league),
  })).filter((group) => group.matches.length > 0);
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
  const [detailSource, setDetailSource] = useState<{
    updatedAt: string | null;
    error: string | null;
    stale: boolean;
  } | null>(null);
  const root = useRef<HTMLElement>(null);
  const fixtureTabsRef = useRef<HTMLElement | null>(null);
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
  const rawMatches = snapshot?.matches;
  const allMatches = useMemo(() => {
    if (!rawMatches) return;
    let rows = rawMatches;
    for (const [index, match] of rawMatches.entries()) {
      if (!isLive(match) || match.scoreStale || !match.scoreUpdatedAt) continue;
      if (now.getTime() - Date.parse(match.scoreUpdatedAt) <= 150_000) continue;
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
  const attachList = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const target = homeScroll.current;
    node.scrollTop = target;
    if (target > 0 && node.scrollTop !== target) {
      requestAnimationFrame(() => {
        if (node.isConnected) node.scrollTop = target;
      });
    }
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
    (match: Match, returnTo = matchButtonId(match.id)) => {
      rememberHome();
      restoreFocus.current = returnTo;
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
        if (isAppVisible()) void load();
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
        setShortcutUnavailable(true);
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
  }, [competitionKey, matchView, settings?.followedOnly, settings?.fixtureGrouping, matchQuery]);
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

  const queryNeedle = searchText(matchQuery);
  const matchingFixtures = useMemo(() => {
    const rows = matchesView(sourceMatches, 'All', settings?.favorites ?? [], settings?.followedOnly);
    return queryNeedle ? rows.filter((match) => matchesClubQuery(match, queryNeedle)) : rows;
  }, [sourceMatches, settings?.favorites, settings?.followedOnly, queryNeedle]);
  const byView = useMemo(
    () => ({
      All: matchingFixtures,
      Live: matchesView(matchingFixtures, 'Live', []),
      Upcoming: matchesView(matchingFixtures, 'Upcoming', []),
      Results: matchesView(matchingFixtures, 'Results', []),
      Table: [],
    }),
    [matchingFixtures],
  );
  const viewMatches = byView[matchView];
  const matches = viewMatches;
  useEffect(() => {
    const visible = new Map<string, Match>();
    if (ticker) {
      if (tickerMatch) visible.set(tickerMatch.id, tickerMatch);
    } else if (view === 'home' && !tableView) {
      for (const match of matches) visible.set(match.id, match);
    } else if (view === 'detail' && detailMatch) {
      visible.set(detailMatch.id, detailMatch);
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
  }, [scoreChanges, matches, ticker, tickerMatch, view, detailMatch, tableView]);
  const groups = useMemo(() => {
    const byLeague = groupByCompetition && new Set(matches.map((match) => match.league ?? 'premierLeague')).size > 1;
    return groupFixtures(matches, [], day, historyView ? 'results' : 'fixtures').map((group) => ({
      ...group,
      leagues: byLeague ? groupMatchesByLeague(group.matches) : [],
    }));
  }, [matches, day, historyView, groupByCompetition]);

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
  const live = competitionMatches.filter(isInProgress).length;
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
  const viewEmpty = viewMatches.length === 0;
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
            leagueTeams.some((team) => clubMatchesSearch(team, queryNeedle)) ||
            searchText(competitionName(league)).includes(queryNeedle)
          );
        }) ?? null)
      : null;
  // A club that plays in another competition is a dead end unless we say so.
  const searchElsewhere = searchEmpty && !settings?.followedOnly && otherSearchCompetition !== null;
  const searchCompetitionName = competitionSelectionSummary(competitionView);
  const upcomingEmpty = matchView === 'Upcoming' && viewEmpty && !searchEmpty;
  const abnormalUpcoming = competitionMatches.some(
    (match) => match.status === 'postponed' || match.status === 'cancelled' || match.status === 'unknown',
  );
  const windowLabel = selectedLeagues.includes('championsLeague') ? 30 : 14;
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
  const liveEmpty = liveEmptyState({
    checking: liveChecking,
    scoreError: liveStatusUnavailable,
    savedLive,
    live,
    followedOnly: !!settings?.followedOnly,
    view: matchView,
    competition: activeSingleCompetition ? competitionName(activeSingleCompetition) : 'live',
    both: multiCompetition,
    next: null,
  });
  const emptyTitle = searchEmpty
    ? searchElsewhere
      ? `No ${searchCompetitionName} matches for “${matchQuery.trim()}”`
      : 'No matches for this filter'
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
  const status = updateStatus(snapshot, competitionView, now.getTime(), refreshFailed, liveScores);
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
  const effectiveTimestamp = limitedUntil ?? (sectionSource ? sectionSource.updatedAt : status.timestamp);
  const sectionPrefix = sectionSource?.scope ? `${sectionSource.scope} · ` : '';
  const feedRefreshFailed = (!sectionSource || sectionSource.tracksFeedRefresh) && refreshFailed;
  const statusLabel = feedUnavailable
    ? 'Matches unavailable'
    : limitedUntil
      ? 'Paused until'
      : !sectionSource
        ? status.label === 'Updated' && view === 'home'
          ? 'Scores updated'
          : status.label
        : sectionSource.loading
          ? `Updating ${sectionSource.scope ? `${sectionSource.scope} ` : ''}${sectionSource.name.toLowerCase()}…`
          : effectiveError || sectionSource.stale
            ? sectionSource.updatedAt
              ? `${sectionPrefix}Saved ${sectionSource.name.toLowerCase()}`
              : `${sectionPrefix}${sectionSource.name} unavailable`
            : feedRefreshFailed
              ? sectionSource.updatedAt
                ? `${sectionPrefix}Refresh failed · saved ${sectionSource.name.toLowerCase()}`
                : `${sectionPrefix}Refresh failed`
              : sectionSource.updatedAt
                ? `${sectionPrefix}${sectionSource.name} updated`
                : `${sectionPrefix}Checking ${sectionSource.name.toLowerCase()}…`;
  const livePolling =
    view === 'detail' && detailMatch
      ? isLive(detailMatch) && !detailMatch.scoreStale
      : !!liveScores && !liveScores.stale;
  const liveConnection = livePolling && (liveScores ?? viewStatus).updatedAt && !limitedUntil && !effectiveError;
  const rawStatusAge = effectiveTimestamp ? now.getTime() - Date.parse(effectiveTimestamp) : Number.POSITIVE_INFINITY;
  // On-demand responses (Table, Match Detail) arrive between 30-second `now` ticks,
  // producing a slightly negative delta even though the payload was just fetched.
  const statusAge = Number.isFinite(rawStatusAge) ? Math.max(0, rawStatusAge) : Number.POSITIVE_INFINITY;
  const staleDuringLive = livePolling && Number.isFinite(statusAge) && statusAge > 150_000;
  const freshWindowMs = sectionSource?.freshWindowMs ?? 35 * 60_000;
  const RECENT_FRESH_MS = 5 * 60_000;
  const connectionState =
    feedUnavailable ||
    limitedUntil ||
    feedRefreshFailed ||
    effectiveError ||
    (sectionSource ?? liveScores)?.stale ||
    staleDuringLive
      ? 'is-stale'
      : liveConnection
        ? 'is-live'
        : statusAge < freshWindowMs
          ? statusAge < RECENT_FRESH_MS
            ? 'is-fresh is-recent'
            : 'is-fresh'
          : '';
  const connectionMeaning =
    connectionState === 'is-live'
      ? 'Live feed connected'
      : connectionState === 'is-stale'
        ? feedUnavailable
          ? 'Feed unavailable'
          : limitedUntil
            ? 'Feed paused'
            : 'Saved data'
        : connectionState === 'is-fresh is-recent'
          ? 'Up to date'
          : connectionState === 'is-fresh'
            ? 'Cached data'
            : undefined;
  const statusAbsolute = effectiveTimestamp
    ? `${dateLabel(effectiveTimestamp)} ${timeLabel(effectiveTimestamp)}`
    : undefined;
  const statusTime = effectiveTimestamp
    ? limitedUntil
      ? timeLabel(effectiveTimestamp)
      : relativeAge(effectiveTimestamp, now.getTime())
    : undefined;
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
    requestAnimationFrame(() => matchSearchRef.current?.focus({ preventScroll: true }));
    void doRefresh();
  };
  const searchAllClubs = async () => {
    if (!(await save({ followedOnly: false }))) return;
    requestAnimationFrame(() => matchSearchRef.current?.focus({ preventScroll: true }));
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
    if (settings && event.ctrlKey && !event.altKey && !event.metaKey && ['=', '+', '-', '0'].includes(event.key)) {
      event.preventDefault();
      const current = TEXT_SIZES.indexOf(settings.textSize ?? 100);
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
      requestAnimationFrame(() =>
        root.current?.querySelector<HTMLInputElement>('.match-list input[type="search"]')?.focus(),
      );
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
  const needsClock = (match: Match, showClock: boolean) => {
    if (match.status !== 'scheduled') return false;
    if (showClock) return true;
    const kickoff = Date.parse(match.kickoff);
    return Number.isFinite(kickoff) && Math.abs(kickoff - now.getTime()) < 10 * 60_000;
  };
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
          : effectiveTimestamp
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
            {settings?.alwaysOnTop ? (
              <Pin size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <PinOff size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          <button
            className="icon-button"
            title={ticker ? 'Expand the full widget' : 'Collapse to a slim match ticker'}
            onClick={() => void toggleTicker()}
            aria-label="Ticker mode"
            aria-pressed={ticker}
          >
            {ticker ? (
              <Maximize2 size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <RectangleHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          <button
            className="icon-button hide-tray"
            title={
              native
                ? shortcutUnavailable
                  ? 'Hide to system tray · use the tray icon to reopen'
                  : 'Hide to system tray · Ctrl+Shift+M reopens'
                : 'Hide to tray is available in the desktop app'
            }
            disabled={!native}
            onClick={hideWindow}
            aria-label="Hide to tray"
          >
            <Minus size={15} strokeWidth={1.75} aria-hidden="true" />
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
          shortcutUnavailable={shortcutUnavailable}
        />
      ) : view === 'detail' && selected && settings ? (
        <MatchDetails
          ref={detailRefresh}
          onBusyChange={setDetailBusy}
          onSummaryStatus={setDetailSource}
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
                  onClick={() => selectMatchView(name)}
                >
                  {showLiveDot && <i className="dot tab-live-dot" aria-hidden="true" />}
                  <span className="tab-label" data-label={name}>
                    <span>{name}</span>
                  </span>
                  {((count !== undefined && (name !== 'Live' || count > 0)) ||
                    (name === 'Results' && viewResults.error) ||
                    (name === 'Live' && viewStatus.scoreError)) && (
                    <span className="tab-count" aria-hidden="true">
                      {count ?? '—'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className={'match-list' + (matches.length >= 80 ? ' is-dense' : '')} ref={attachList}>
            {!tableView && !showOnboarding && (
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
                    title="Filters rows and tab counts by club, code or competition"
                    placeholder="Search"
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
                  {!matchQuery && (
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
                  <Star size={11} fill={settings?.followedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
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
                onSelectLeague={setTableLeagueChoice}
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
                  <div className="offline-banner" role="status" title={listError}>
                    <span>
                      {historyView
                        ? 'Results update failed · cached results retained'
                        : viewStatus.partial
                          ? 'Partial update · some data may be stale'
                          : 'Update failed · saved data is unchanged'}
                      {listFailureDetail && ` · ${listFailureDetail}`}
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
                  (() => {
                    const compactLiveEmpty = !!liveEmpty && upNextMatches.length > 0;
                    return (
                      <div
                        className={
                          'empty' +
                          (feedUnavailable || listError ? ' is-warning' : '') +
                          (compactLiveEmpty ? ' is-live-quiet' : '')
                        }
                        role={feedUnavailable ? 'alert' : undefined}
                      >
                        {compactLiveEmpty ? (
                          <div className="empty-live-intro">
                            <Radio size={15} aria-hidden="true" />
                            <h2>{emptyTitle}</h2>
                          </div>
                        ) : (
                          <>
                            <Radio size={25} aria-hidden="true" />
                            <h2>{emptyTitle}</h2>
                            {emptyMessage && <p>{emptyMessage}</p>}
                          </>
                        )}
                        {settings && upNextMatches.length > 0 && (
                          <div className="empty-up-next">
                            <div className="empty-up-next-head">
                              <h3>Up next</h3>
                              {upNextDayLabel && <span className="empty-up-next-date">{upNextDayLabel}</span>}
                            </div>
                            <div className="empty-up-next-matches">
                              {upNextLeagues.map((leagueGroup) => (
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
                                      settings={settings}
                                      now={now}
                                      onOpen={openMatch}
                                      onWatch={watchInTicker}
                                      showCompetition={tagCompetition}
                                      showDate
                                    />
                                  ))}
                                </div>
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
                        {emptyAction === 'search-all-clubs' ? (
                          <div className="empty-actions">
                            <button className="outline-button" onClick={() => void searchAllClubs()}>
                              <Star size={14} aria-hidden="true" />
                              Search all clubs
                            </button>
                            <button className="text-button" onClick={showAllMatches}>
                              Clear search
                            </button>
                          </div>
                        ) : emptyAction === 'switch-competition' && otherSearchCompetition ? (
                          <div className="empty-actions">
                            <button
                              className="outline-button"
                              onClick={() => void switchSearchCompetition(otherSearchCompetition)}
                            >
                              <Search size={14} aria-hidden="true" />
                              Search {competitionName(otherSearchCompetition)}
                            </button>
                            <button className="text-button" onClick={showAllMatches}>
                              Clear search
                            </button>
                          </div>
                        ) : emptyAction === 'clear-search' ? (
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
                            <RefreshCw size={14} aria-hidden="true" />
                            Retry
                          </button>
                        ) : null}
                      </div>
                    );
                  })()
                ) : (
                  settings &&
                  groups.map(({ key, label, matches: items, leagues }, groupIndex) => {
                    const showResultsDivider =
                      matchView === 'All' &&
                      key.startsWith('completed-') &&
                      groupIndex > 0 &&
                      !groups[groupIndex - 1].key.startsWith('completed-');
                    return (
                      <Fragment key={key}>
                        {showResultsDivider && (
                          <div className="list-section-divider" role="separator" aria-label="Previous results">
                            <span>Previous results</span>
                          </div>
                        )}
                        <section aria-labelledby={'date-group-' + key}>
                          <h2
                            id={'date-group-' + key}
                            className={
                              'group-title ' + (key === 'live' && items.some((m) => !m.scoreStale) ? 'live-group' : '')
                            }
                          >
                            <span>
                              {key.startsWith('completed-') && <span className="sr-only">Results, </span>}
                              {label}
                            </span>
                          </h2>
                          {(() => {
                            const card = (match: Match) => (
                              <MatchCard
                                key={match.id}
                                match={match}
                                settings={settings}
                                now={needsClock(match, true) ? now : undefined}
                                onOpen={openMatch}
                                onWatch={watchInTicker}
                                showCompetition={tagCompetition}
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
                      </Fragment>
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
                ? `Fixtures updated ${relativeAge(viewStatus.fixtureUpdatedAt, now.getTime())}`
                : undefined,
              !sectionSource && view === 'home' && matchView === 'All' && viewResults.updatedAt
                ? `Results updated ${relativeAge(viewResults.updatedAt, now.getTime())}`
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
            <span className={`connection ${connectionState}`} aria-hidden="true" />
            <div className="status-copy">
              <span role="status">{statusLabel}</span>{' '}
              {statusTime && <time dateTime={effectiveTimestamp ?? undefined}>{statusTime}</time>}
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
              <Settings size={15} strokeWidth={1.75} aria-hidden="true" />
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
              <RefreshCw size={15} strokeWidth={1.75} className={refreshSpinning ? 'spin' : ''} aria-hidden="true" />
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
