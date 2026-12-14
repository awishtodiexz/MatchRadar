import Bell from 'lucide-react/icons/bell';
import BellOff from 'lucide-react/icons/bell-off';
import BellRing from 'lucide-react/icons/bell-ring';
import ClipboardCopy from 'lucide-react/icons/clipboard-copy';
import MoreHorizontal from 'lucide-react/icons/more-horizontal';
import Minimize2 from 'lucide-react/icons/minimize-2';
import PanelRightOpen from 'lucide-react/icons/panel-right-open';
import X from 'lucide-react/icons/x';
import Star from 'lucide-react/icons/star';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { useApp } from '../store';
import { useRowVisibility } from '../useRowVisibility';
import { isInProgress, isKickoffDelayed, isLive, scoreStatusLabel } from '../fixtures';
import type { Match, Settings, Team } from '../types';
import { leagueInfo } from '../leagues';
import { Badge, CompetitionMark, RedCardMark } from './WidgetUi';
import {
  aggregateLabel,
  matchButtonId,
  redCardSummary,
  relativeDay,
  resultLabel,
  resultWinner,
  shootoutResult,
  shortTieLeg,
  timeLabel,
} from '../presentation';
import { awaitingKickoffUpdate, countdownLabel, shortCountdown, useSharedNow } from '../countdown';
import { LiveMatchClock, needsClockTick, resolveMatchClock } from '../matchClock';
import type { LiveEventKind, LiveTransition, RecentActivity } from '../liveEvents';
import './MatchAlerts.css';
// A damaged saved kickoff must not make the alert controls throw. Fall back to
// now for the (display-only) subscription expiry; Rust clamps it to the fixture.
const alertExpiry = (kickoff: string) => {
  const parsed = Date.parse(kickoff);
  return new Date((Number.isFinite(parsed) ? parsed : Date.now()) + 30 * 86400000).toISOString();
};
const alertsClosed = (match: Match) => match.status === 'fulltime' || match.status === 'cancelled';

const SCORE_CUE_MS = 240;
const COPY_NOTE_MS = 6000;
const closedStatusWord = (status: Match['status']) =>
  status === 'suspended'
    ? 'Suspended'
    : status === 'postponed'
      ? 'Postponed'
      : status === 'cancelled'
        ? 'Cancelled'
        : null;

// Which event each global switch owns, and whether an "On" override can bypass it.
// The native planner gives a per-match override the say over reminder, kick-off and
// goal alerts, but the final whistle always needs the Full-time result switch. One
// table keeps the popover's copy and the delivery rules from drifting apart.
type AlertKind = {
  /** Wording used in the club-default sentence. */
  word: string;
  /** Wording used in the per-event summary. */
  label: string;
  enabled: boolean;
  overrideBypasses: boolean;
};

function alertKinds(settings: Settings): AlertKind[] {
  return [
    {
      word: `${settings.reminderMinutes}m reminder`,
      label: `Kick-off reminder (${settings.reminderMinutes} min before)`,
      enabled: settings.reminders,
      overrideBypasses: true,
    },
    {
      word: 'kick-off',
      label: 'Kick-off',
      enabled: settings.starts,
      overrideBypasses: true,
    },
    { word: 'goals', label: 'Goals', enabled: settings.goals, overrideBypasses: true },
    {
      word: 'half-time',
      label: 'Half-time score',
      enabled: settings.halfTime !== false,
      overrideBypasses: true,
    },
    {
      word: 'full-time',
      label: 'Full-time result',
      enabled: !!settings.fullTime,
      overrideBypasses: false,
    },
    {
      word: 'red cards',
      label: 'Red cards',
      enabled: !!settings.redCards,
      overrideBypasses: false,
    },
  ];
}

type AlertResolution = {
  /** Wording of the events that will reach the user for this fixture. */
  notifying: string[];
  /** Wording of the events that stay silent because their switch is off. */
  silent: string[];
  /** One sentence answering the question for this fixture. */
  verdict: string;
};

/**
 * Answers "will this match notify me?" the way the native planner decides it: the
 * per-match override replaces the club default, and the global switches then pick
 * which events survive. An unmatched fixture never alerts, whatever the switches say.
 */
function alertResolution(settings: Settings, match: Match): AlertResolution {
  const override = settings.matchAlerts[match.id];
  const followed = settings.favorites.includes(match.home.id) || settings.favorites.includes(match.away.id);
  const eligible = override ? override.enabled : followed;
  const resolved = alertKinds(settings).map((kind) => ({
    label: kind.label,
    on: eligible && (kind.enabled || (kind.overrideBypasses && !!override?.enabled)),
  }));
  const notifying = resolved.filter((row) => row.on).map((row) => row.label);
  const silent = resolved.filter((row) => !row.on).map((row) => row.label);
  const verdict = notifying.length
    ? `Will notify you about: ${notifying.join(', ')}.`
    : override && !override.enabled
      ? 'Muted for this match: nothing will notify you.'
      : !followed && !override
        ? 'No club is followed and no override is set: nothing will notify you.'
        : 'Every alert switch is off in Settings: nothing will notify you.';
  return { notifying, silent, verdict };
}

function defaultAlertDescription(settings: Settings, match: Match) {
  const followed = [match.home, match.away].filter((team) => settings.favorites.includes(team.id));
  const defaultTypes = alertKinds(settings)
    .filter((kind) => kind.enabled)
    .map((kind) => kind.word);
  if (followed.length === 0) return 'No club is followed, so club-default alerts are off.';
  if (defaultTypes.length === 0) return 'Club alerts are off in Settings.';
  const clubs = followed.map((team) => team.name).join(' & ');
  return `Club alerts for ${clubs}: ${defaultTypes.join(', ')}.`;
}

const GOAL_KINDS: ReadonlySet<LiveEventKind> = new Set(['goal', 'own-goal', 'penalty-scored']);
const CORRECTION_KINDS: ReadonlySet<LiveEventKind> = new Set(['goal-disallowed', 'score-correction']);
const MatchTeams = memo(function MatchTeams({
  match,
  homeFavorite,
  awayFavorite,
  winner,
  loser,
  tieContext,
  tieTitle,
  homeScoring = false,
  awayScoring = false,
  homeCorrected = false,
  awayCorrected = false,
}: {
  match: Match;
  homeFavorite: boolean;
  awayFavorite: boolean;
  winner: string | null;
  loser: string | null;
  tieContext?: string;
  tieTitle?: string;
  homeScoring?: boolean;
  awayScoring?: boolean;
  homeCorrected?: boolean;
  awayCorrected?: boolean;
}) {
  return (
    <span className="teams">
      {(['home', 'away'] as const).map((side) => {
        const team = match[side];
        const favorite = side === 'home' ? homeFavorite : awayFavorite;
        const scoring = side === 'home' ? homeScoring : awayScoring;
        const corrected = side === 'home' ? homeCorrected : awayCorrected;
        return (
          <span
            className={
              'team-line' +
              (team.id === winner ? ' is-winner' : '') +
              (team.id === loser ? ' is-beaten' : '') +
              (scoring ? ' is-scoring-team' : '') +
              (corrected ? ' is-score-corrected' : '') +
              (favorite ? ' is-followed' : '')
            }
            key={team.id}
          >
            <Badge team={team} decorative={false} />
            <span className="team-name" title={team.name}>
              {team.name}
            </span>
            {favorite && <Star aria-hidden="true" className="fav" size={12} fill="currentColor" />}
            {isInProgress(match) && <RedCardMark match={match} side={side} />}
          </span>
        );
      })}
      {tieContext && (
        <small className="tie-tag" title={tieTitle ?? tieContext}>
          {tieContext}
        </small>
      )}
    </span>
  );
});

function CompetitionTag({ league = 'premierLeague' }: { league?: Match['league'] }) {
  const { name } = leagueInfo(league);
  return (
    <small className="competition-tag" aria-hidden="true" title={name}>
      <CompetitionMark league={league} iconOnly />
    </small>
  );
}

function ScheduledKickoffTimeView({
  kickoff,
  delayed,
  now,
  showCompetition = false,
  showDate = false,
  league,
  timeFormat,
}: {
  kickoff: string;
  delayed: boolean;
  now: Date;
  showCompetition?: boolean;
  showDate?: boolean;
  league?: Match['league'];
  timeFormat?: Settings['timeFormat'];
}) {
  const kickoffTime = timeLabel(kickoff, timeFormat);
  const kickoffParts = /^(\d{1,2}:\d{2})\s+([AP]\.?M\.?)$/i.exec(kickoffTime);
  const awaitingUpdate = delayed || awaitingKickoffUpdate(kickoff, now);
  const today = new Date(kickoff).toDateString() === (now ?? new Date()).toDateString();
  const countdown = today && !awaitingUpdate ? shortCountdown(kickoff, now) : null;
  const dateSub = showDate && !today && !awaitingUpdate ? relativeDay(kickoff, now) : null;
  return (
    <>
      <span>
        {kickoffParts ? (
          <>
            {kickoffParts[1]} <span className="meridiem">{kickoffParts[2]}</span>
          </>
        ) : (
          kickoffTime
        )}
      </span>
      {showCompetition && <CompetitionTag league={league} />}
      {countdown && (
        <small className="kickoff-countdown" title={countdownLabel(kickoff, now) ?? undefined}>
          {countdown === 'Soon' || countdown === '…' ? countdown : `in ${countdown}`}
        </small>
      )}
      {dateSub && <small className="kickoff-date">{dateSub}</small>}
      {awaitingUpdate && <small>{delayed ? 'Delayed' : 'Awaiting update'}</small>}
    </>
  );
}

// Without an explicit `now` (the list path), the kick-off time subscribes to
// the shared 30s clock itself, so the memoized MatchCard above it never
// re-renders on a tick — only this leaf recomputes its countdown text.
function LiveScheduledKickoffTime(props: Omit<Parameters<typeof ScheduledKickoffTimeView>[0], 'now'>) {
  const now = useSharedNow();
  return <ScheduledKickoffTimeView {...props} now={now} />;
}

function ScheduledKickoffTime(props: Omit<Parameters<typeof ScheduledKickoffTimeView>[0], 'now'> & { now?: Date }) {
  return props.now ? <ScheduledKickoffTimeView {...props} now={props.now} /> : <LiveScheduledKickoffTime {...props} />;
}

function ScoreMark({ down }: { down: boolean }) {
  return (
    <span className={'score-mark' + (down ? ' is-down' : '')} aria-hidden="true">
      <svg width="5" height="5" viewBox="0 0 6 6" focusable="false">
        <path d={down ? 'M0 0h6L3 6z' : 'M3 0l3 6H0z'} />
      </svg>
    </span>
  );
}

export const MatchCard = memo(function MatchCard({
  match,
  dense = false,
  initiallyVisible = false,
  settings,
  getSettings,
  homeFavorite: homeFavoriteProp,
  awayFavorite: awayFavoriteProp,
  timeFormat: timeFormatProp,
  reducedMotion: reducedMotionProp,
  alertVisualState,
  alertLabel,
  onOpen,
  onWatch,
  onOpenAlertSettings,
  showCompetition = false,
  showDate = false,
  now,
  scoreChange,
  showClock = true,
  hideRoutineFt = false,
  recentActivity = null,
  goalTransition = null,
  liveHighlightEnabled = true,
}: {
  match: Match;
  /** Legacy whole-settings path (tests/details-style callers). The list passes primitives instead. */
  settings?: Settings;
  dense?: boolean;
  initiallyVisible?: boolean;
  /** Resolves the current settings only when a menu/popover actually opens. */
  getSettings?: () => Settings;
  homeFavorite?: boolean;
  awayFavorite?: boolean;
  timeFormat?: Settings['timeFormat'];
  reducedMotion?: boolean;
  alertVisualState?: AlertVisualState | null;
  alertLabel?: string | null;
  onOpen: (match: Match) => void;
  onWatch?: (match: Match) => void;
  /** Deep-link to Settings → Alerts (the alert menus otherwise dead-end). */
  onOpenAlertSettings?: () => void;
  showCompetition?: boolean;
  showDate?: boolean;
  now?: Date;
  scoreChange?: { home: boolean; away: boolean; seq?: number; homeDelta?: number; awayDelta?: number };
  showClock?: boolean;
  hideRoutineFt?: boolean;
  recentActivity?: RecentActivity | null;
  /** Active goal/disallowed/correction transition for this match, when one is in its highlight window. */
  goalTransition?: LiveTransition | null;
  /** When false, goal emphasis and the GOAL badge are suppressed; the score stays accurate. */
  liveHighlightEnabled?: boolean;
}) {
  const detailId = useId();
  const openButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; returnTo: 'open' | 'more' } | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const { watch, visible } = useRowVisibility(dense, initiallyVisible);
  const detailed = visible || !!menu || alertsOpen;
  const [alertAnnouncement, setAlertAnnouncement] = useState('');
  const alerts = alertsClosed(match)
    ? null
    : settings
      ? matchAlertState(settings, match)
      : alertVisualState != null
        ? { visualState: alertVisualState, label: alertLabel ?? '' }
        : null;
  const liveSettings = (): Settings => getSettings?.() ?? settings!;
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cueSeq, setCueSeq] = useState<number | null>(null);
  const cue = useRef({ timer: null as ReturnType<typeof setTimeout> | null });
  const scheduled = match.status === 'scheduled';
  const live = isLive(match);
  const liveClass = live && !match.scoreStale ? ' is-live' : '';
  const homeFavorite = homeFavoriteProp ?? settings?.favorites.includes(match.home.id) ?? false;
  const awayFavorite = awayFavoriteProp ?? settings?.favorites.includes(match.away.id) ?? false;
  const timeFormat = timeFormatProp ?? settings?.timeFormat;
  const reducedMotion = reducedMotionProp ?? settings?.reducedMotion ?? false;
  const kickoffTime = scheduled ? timeLabel(match.kickoff, timeFormat) : '';
  const awaitingUpdate = scheduled && awaitingKickoffUpdate(match.kickoff, now);
  const homeDelta = scoreChange ? (scoreChange.homeDelta ?? (scoreChange.home ? 1 : 0)) : 0;
  const awayDelta = scoreChange ? (scoreChange.awayDelta ?? (scoreChange.away ? 1 : 0)) : 0;
  const rising = homeDelta + awayDelta > 0;
  const shootout = shootoutResult(match);
  const aggShort = aggregateLabel(match.aggregate, 'short');
  const tieContext = [match.leg, aggShort].filter(Boolean).join(' · ');
  const compactTieContext = [shortTieLeg(match.leg), aggShort].filter(Boolean).join(' · ');
  const detailText = match.detail?.trim();
  const specificDetail = detailText && detailText.toLowerCase() !== match.status ? detailText : null;
  const closedWord = closedStatusWord(match.status);
  const inProgress = isInProgress(match);
  const visibleScoreChange = scoreChange && (inProgress || homeDelta + awayDelta < 0) ? scoreChange : undefined;
  const clock = scheduled ? null : resolveMatchClock(match, now?.getTime());
  const formatDisplayClock = (display: string, phase?: string) => {
    if (phase === 'abandoned' && specificDetail === 'Abandoned') return 'Abandoned';
    if (display && match.detail?.includes('′') && display.endsWith("'")) return `${display.slice(0, -1)}′`;
    return display;
  };
  const formattedClockDisplay = clock ? formatDisplayClock(clock.display, clock.phase) : '';
  const stateWord = clock
    ? clock.phase === 'suspended'
      ? 'Suspended'
      : clock.isLive || inProgress
        ? clock.isEstimated || clock.isStoppage || clock.isPaused || clock.isStale
          ? clock.ariaLabel
          : formattedClockDisplay || clock.ariaLabel
        : (specificDetail ?? closedWord ?? (formattedClockDisplay || match.detail || match.status))
    : (specificDetail ?? closedWord ?? (match.detail || match.status));
  const latest =
    goalTransition && (!recentActivity || goalTransition.at >= recentActivity.at) ? goalTransition : recentActivity;
  const highlightEnabled = liveHighlightEnabled !== false && inProgress && !match.scoreStale;
  const highlightSource =
    inProgress && !match.scoreStale && latest && (!('isRecentTransition' in latest) || latest.isRecentTransition)
      ? latest
      : null;
  const goalSide = highlightSource && GOAL_KINDS.has(highlightSource.kind) ? highlightSource.side : undefined;
  const correctionSide =
    highlightSource && CORRECTION_KINDS.has(highlightSource.kind) ? highlightSource.side : undefined;
  const homeScoring =
    highlightEnabled &&
    (goalSide === 'home' ||
      (goalSide === undefined && correctionSide === undefined && scoreChange != null && homeDelta > 0));
  const awayScoring =
    highlightEnabled &&
    (goalSide === 'away' ||
      (goalSide === undefined && correctionSide === undefined && scoreChange != null && awayDelta > 0));
  const homeCorrected =
    highlightEnabled &&
    (correctionSide === 'home' ||
      (correctionSide === undefined && goalSide === undefined && scoreChange != null && homeDelta < 0));
  const awayCorrected =
    highlightEnabled &&
    (correctionSide === 'away' ||
      (correctionSide === undefined && goalSide === undefined && scoreChange != null && awayDelta < 0));
  const goalActive = highlightEnabled && (homeScoring || awayScoring);
  const correctionActive = highlightEnabled && (homeCorrected || awayCorrected);
  const redCards = inProgress ? redCardSummary(match) : '';
  const scoreStatus = scoreStatusLabel(match);
  const cardDetail =
    (scheduled
      ? `Kick-off ${kickoffTime}${isKickoffDelayed(match) ? ', delayed' : awaitingUpdate ? ', awaiting match update' : ''}`
      : scoreStatus === 'Pending'
        ? clock!.ariaLabel
        : `${match.homeScore ?? '–'} to ${match.awayScore ?? '–'}, ${stateWord}${match.scoreStale && !stateWord.toLowerCase().startsWith('saved') ? ' (saved)' : ''}`) +
    (showCompetition ? `, ${leagueInfo(match.league ?? 'premierLeague').name}` : '') +
    (tieContext ? `, ${tieContext}` : '') +
    (shootout ? `, ${shootout.outcome}` : '') +
    (redCards ? `, ${redCards}` : '') +
    (visibleScoreChange ? (homeDelta + awayDelta > 0 ? ', score just changed' : ', score corrected') : '');
  const winner = resultWinner(match);
  const winnerId = winner === 'home' ? match.home.id : winner === 'away' ? match.away.id : null;
  const loser = winner ? match[winner === 'home' ? 'away' : 'home'].id : null;
  const compactStatus =
    specificDetail ??
    (match.status === 'suspended'
      ? 'SUSP'
      : match.status === 'postponed'
        ? 'PPD'
        : match.status === 'cancelled'
          ? 'CANC'
          : match.detail || match.status);
  const seenChange = useRef<number | null>(visibleScoreChange?.seq ?? null);
  useEffect(() => {
    const seq = visibleScoreChange?.seq ?? null;
    if (seq == null || seenChange.current === seq) return;
    seenChange.current = seq;
    if (homeDelta + awayDelta <= 0) return;
    if (reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setCueSeq(seq);
    if (cue.current.timer) clearTimeout(cue.current.timer);
    cue.current.timer = setTimeout(() => setCueSeq(null), SCORE_CUE_MS);
  }, [match.id, visibleScoreChange?.seq, homeDelta, awayDelta, reducedMotion]);
  useEffect(
    () => () => {
      if (cue.current.timer) clearTimeout(cue.current.timer);
      if (noteTimer.current) clearTimeout(noteTimer.current);
    },
    [],
  );
  const copyMatch = async () => {
    const label = scheduled ? 'Fixture' : 'Score';
    const failed = {
      tone: 'error' as const,
      // Match details has no copy action, so do not send the user there as a
      // fallback; the card menu itself is the retry path once focus returns.
      text: `${label} not copied — clipboard unavailable.`,
    };
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(scoreLine(match));
      setNote({ tone: 'ok', text: `${label} copied.` });
    } catch {
      setNote(failed);
    }
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), COPY_NOTE_MS);
  };
  const openMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    const card = openButton.current?.getBoundingClientRect();
    setMenu(
      event.clientX || event.clientY
        ? { x: event.clientX, y: event.clientY, returnTo: 'open' }
        : { x: (card?.left ?? 0) + 24, y: (card?.bottom ?? 0) - 8, returnTo: 'open' },
    );
  };
  const openMoreMenu = () => {
    const anchor = moreButton.current?.getBoundingClientRect();
    setMenu({
      x: (anchor?.right ?? 0) - 180,
      y: (anchor?.bottom ?? 0) + 4,
      returnTo: 'more',
    });
  };
  const open = () => onOpen(match);
  return (
    <article
      ref={watch}
      className={
        'match-row match-card' +
        (scheduled && !showClock ? ' no-clock' : '') +
        (visibleScoreChange ? ' score-changed' : '') +
        (goalActive ? ' is-goal-active' : '') +
        (correctionActive ? ' is-correction-active' : '')
      }
      data-match-id={match.id}
      data-status={match.status}
      aria-labelledby={matchButtonId(match.id)}
      onContextMenu={openMenu}
    >
      <button
        ref={openButton}
        id={matchButtonId(match.id)}
        className="match-open"
        onClick={open}
        aria-label={dense ? `Match details: ${match.home.name} versus ${match.away.name}` : undefined}
        aria-describedby={detailId}
        title={
          visibleScoreChange
            ? `${rising ? 'Score just changed' : 'Score just corrected'} · view match details`
            : 'View match details'
        }
      >
        {!dense && <span className="sr-only">Match details: </span>}
        {!detailed ? (
          <>
            <span className={'fixture-time' + liveClass}>
              <span className={scheduled ? undefined : 'match-clock'}>
                {scheduled ? kickoffTime : formattedClockDisplay || compactStatus}
              </span>
              {showCompetition && <small className="competition-tag" aria-hidden="true" />}
              {scoreStatus && !scheduled && <small className="saved-tag">{scoreStatus}</small>}
            </span>
            <span className="teams plain-teams">{`${match.home.name}\n${match.away.name}`}</span>
          </>
        ) : (
          <>
            {(showClock || !scheduled) && (
              <span
                className={
                  'fixture-time' +
                  liveClass +
                  (clock?.isEstimated ? ' is-estimated' : '') +
                  (!scheduled && !live && match.status !== 'fulltime' && compactStatus.length > 8 ? ' is-long' : '')
                }
              >
                {scheduled ? (
                  <ScheduledKickoffTime
                    kickoff={match.kickoff}
                    delayed={isKickoffDelayed(match)}
                    now={now}
                    showCompetition={showCompetition}
                    showDate={showDate}
                    league={match.league}
                    timeFormat={timeFormat}
                  />
                ) : (
                  (() => {
                    const renderClock = (clockState: NonNullable<typeof clock>) => (
                      <>
                        {!(
                          hideRoutineFt &&
                          match.status === 'fulltime' &&
                          resultLabel(match) === 'FT' &&
                          !shootout &&
                          !match.scoreStale
                        ) && (
                          <span
                            className={'match-clock' + (clockState.isEstimated ? ' is-estimated' : '')}
                            title={clockState.tooltip ?? (specificDetail ? undefined : (closedWord ?? undefined))}
                          >
                            {formatDisplayClock(clockState.display, clockState.phase) || compactStatus}
                          </span>
                        )}
                        {shootout && <small title={shootout.outcome}>{shootout.tally}</small>}
                        {scoreStatus && (
                          <small className="saved-tag" title={clockState.tooltip}>
                            {scoreStatus}
                          </small>
                        )}
                        {showCompetition && <CompetitionTag league={match.league} />}
                      </>
                    );
                    return needsClockTick(match, now?.getTime()) ? (
                      <LiveMatchClock match={match}>{renderClock}</LiveMatchClock>
                    ) : (
                      renderClock(clock!)
                    );
                  })()
                )}
              </span>
            )}
            <MatchTeams
              match={match}
              homeFavorite={homeFavorite}
              awayFavorite={awayFavorite}
              winner={winnerId}
              loser={loser}
              tieContext={compactTieContext || undefined}
              tieTitle={tieContext || undefined}
              homeScoring={homeScoring}
              awayScoring={awayScoring}
              homeCorrected={homeCorrected}
              awayCorrected={awayCorrected}
            />
          </>
        )}
        {!scheduled && (
          <span className={'match-state' + liveClass}>
            <span className="scores">
              <strong
                key={`home-${cueSeq ?? 'static'}`}
                className={
                  [
                    match.home.id === loser && 'is-beaten',
                    visibleScoreChange?.home && 'just-changed',
                    cueSeq != null && visibleScoreChange?.home && rising && 'score-cue',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                data-score-cue={cueSeq != null && visibleScoreChange?.home && rising ? cueSeq : undefined}
              >
                {match.homeScore ?? '–'}
                {visibleScoreChange?.home && <ScoreMark down={homeDelta < 0} />}
              </strong>
              <strong
                key={`away-${cueSeq ?? 'static'}`}
                className={
                  [
                    match.away.id === loser && 'is-beaten',
                    visibleScoreChange?.away && 'just-changed',
                    cueSeq != null && visibleScoreChange?.away && rising && 'score-cue',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                data-score-cue={cueSeq != null && visibleScoreChange?.away && rising ? cueSeq : undefined}
              >
                {match.awayScore ?? '–'}
                {visibleScoreChange?.away && <ScoreMark down={awayDelta < 0} />}
              </strong>
            </span>
          </span>
        )}
      </button>
      <span id={detailId} className="sr-only">
        {cardDetail}
        {highlightSource && `, ${highlightSource.label}`}
      </span>
      <div className="match-row-actions">
        <button
          ref={moreButton}
          type="button"
          className="icon-button card-more"
          data-alert-state={alerts?.visualState}
          aria-label={`More actions: ${match.home.name} versus ${match.away.name}${alerts ? `, match alerts ${alerts.label}` : ''}`}
          aria-haspopup="menu"
          aria-expanded={!!menu || alertsOpen}
          title={alerts ? `More actions · match alerts: ${alerts.label}` : 'More actions (follow club, copy score)'}
          onClick={openMoreMenu}
        >
          {detailed && alerts && alerts.visualState !== 'off' && (
            <AlertIcon state={alerts.visualState} size={14} className="card-alert-state" />
          )}
          {detailed && <MoreHorizontal size={14} className="card-more-dots" />}
        </button>
        {alerts && (detailed || alertAnnouncement) && (
          <span className="sr-only" role="status" aria-live="polite">
            {alertAnnouncement}
          </span>
        )}
        {alerts && alertsOpen && (
          <MatchAlerts
            match={match}
            settings={liveSettings()}
            trigger={moreButton}
            open={alertsOpen}
            setOpen={setAlertsOpen}
            onAnnounce={setAlertAnnouncement}
            onOpenAlertSettings={onOpenAlertSettings}
          />
        )}
      </div>
      {(detailed || note) && (
        <span className="match-note" role="status" aria-live="polite" data-tone={note?.tone}>
          {note?.text}
        </span>
      )}
      {menu && (
        <CardMenu
          match={match}
          settings={liveSettings()}
          at={menu}
          onOpen={open}
          onCopy={() => void copyMatch()}
          onAlerts={alerts ? () => setAlertsOpen(true) : undefined}
          onWatch={onWatch ? () => onWatch(match) : undefined}
          close={(refocus) => {
            const target = menu.returnTo;
            setMenu(null);
            if (refocus) (target === 'more' ? moreButton.current : openButton.current)?.focus();
          }}
        />
      )}
    </article>
  );
});

const scoreLine = (match: Match) => {
  if (match.status === 'scheduled')
    return `${match.home.name} v ${match.away.name}, ${match.competition}, kick-off ${timeLabel(match.kickoff)}`;
  const liveClock = isLive(match) ? resolveMatchClock(match) : null;
  const outcome =
    shootoutResult(match)?.outcome ??
    (match.status === 'fulltime'
      ? resultLabel(match)
      : liveClock
        ? liveClock.isEstimated && liveClock.display
          ? `${liveClock.display} (est.)`
          : liveClock.display || 'live'
        : match.detail || match.status);
  return `${match.home.name} ${match.homeScore ?? '–'}–${match.awayScore ?? '–'} ${match.away.name} (${outcome}), ${match.competition}`;
};

/** Context menu shortcuts for one card: open, follow either club, copy the score. */
function CardMenu({
  match,
  settings,
  at,
  onOpen,
  onCopy,
  onAlerts,
  onWatch,
  close,
}: {
  match: Match;
  settings: Settings;
  at: { x: number; y: number };
  onOpen: () => void;
  onCopy: () => void;
  onAlerts?: () => void;
  onWatch?: () => void;
  close: (refocus: boolean) => void;
}) {
  const save = useApp((state) => state.save);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: at.y, left: at.x });
  useLayoutEffect(() => {
    const bounds = menu.current?.getBoundingClientRect();
    if (!bounds) return;
    setPosition({
      top: Math.max(8, Math.min(at.y, window.innerHeight - bounds.height - 8)),
      left: Math.max(8, Math.min(at.x, window.innerWidth - bounds.width - 8)),
    });
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [at]);
  const latestClose = useRef(close);
  useEffect(() => {
    latestClose.current = close;
  }, [close]);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) latestClose.current(false);
    };
    const dismissed = () => latestClose.current(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('focusin', outside);
    window.addEventListener('blur', dismissed);
    window.addEventListener('scroll', dismissed, true);
    window.addEventListener('resize', dismissed);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('blur', dismissed);
      window.removeEventListener('scroll', dismissed, true);
      window.removeEventListener('resize', dismissed);
    };
  }, []);
  const run = (action: () => void) => () => {
    close(true);
    action();
  };
  const follow = (team: Team) => {
    const following = settings.favorites.includes(team.id);
    const nextFavorites = following
      ? settings.favorites.filter((id) => id !== team.id)
      : [...settings.favorites, team.id];
    const nextClubs = { ...(settings.favoriteClubs ?? {}) };
    if (following) delete nextClubs[team.id];
    else nextClubs[team.id] = team;
    void save({ favorites: nextFavorites, favoriteClubs: nextClubs });
  };
  const items = [
    { label: 'Open match details', icon: <PanelRightOpen size={14} />, action: onOpen },
    ...(onAlerts
      ? [
          {
            label: 'Match alerts',
            icon: <AlertIcon state={matchAlertState(settings, match).visualState} size={14} />,
            action: onAlerts,
          },
        ]
      : []),
    ...(onWatch
      ? [{ label: 'Watch in ticker', icon: <Minimize2 size={14} aria-hidden="true" />, action: onWatch }]
      : []),
    ...[match.home, match.away].map((team) => ({
      label: `${settings.favorites.includes(team.id) ? 'Unfollow' : 'Follow'} ${team.name}`,
      icon: <Star size={14} fill={settings.favorites.includes(team.id) ? 'currentColor' : 'none'} aria-hidden="true" />,
      action: () => follow(team),
    })),
    {
      label: match.status === 'scheduled' ? 'Copy fixture' : 'Copy score',
      icon: <ClipboardCopy size={14} aria-hidden="true" />,
      action: onCopy,
    },
  ];
  return (
    <div
      ref={menu}
      className="card-menu"
      role="menu"
      aria-label={`${match.home.name} versus ${match.away.name}`}
      style={position}
      onKeyDown={(event) => {
        const entries = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const index = entries.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        } else if (event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          close(false);
          const order = [
            ...document.querySelectorAll<HTMLElement>('button:not([disabled]), select, input, [tabindex="0"]'),
          ];
          const index = entries[0] ? order.indexOf(entries[0]) : -1;
          const target =
            index === -1
              ? menu.current?.closest('.match-card')?.querySelector<HTMLElement>('.card-more, .match-open')
              : event.shiftKey
                ? order[Math.max(0, index - 1)]
                : order[index + entries.length];
          target?.focus({ preventScroll: true });
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          entries[(index + (event.key === 'ArrowDown' ? 1 : entries.length - 1)) % entries.length]?.focus();
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          entries[event.key === 'Home' ? 0 : entries.length - 1]?.focus();
        }
      }}
    >
      {items.map((item) => (
        <button key={item.label} type="button" role="menuitem" tabIndex={-1} onClick={run(item.action)}>
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

type AlertVisualState = 'on' | 'muted' | 'team-active' | 'off';

/** Primitive per-card alert view for the list path; null when a card has no alert controls. */
export function matchAlertView(
  settings: Settings,
  match: Match,
): { visualState: AlertVisualState; label: string } | null {
  if (alertsClosed(match)) return null;
  const { visualState, label } = matchAlertState(settings, match);
  return { visualState, label };
}

function AlertOption({
  label,
  description,
  selected,
  onClick,
}: {
  label: string;
  description: string;
  selected: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <div className="alert-option">
      <button type="button" aria-pressed={selected} aria-describedby={id} onClick={onClick}>
        <strong>{label}</strong>
      </button>
      <small id={id}>{description}</small>
    </div>
  );
}

function matchAlertState(settings: Settings, match: Match) {
  const preference = settings.matchAlerts[match.id];
  const state = preference ? (preference.enabled ? 'on' : 'muted') : 'team';
  const resolution = alertResolution(settings, match);
  const visualState: AlertVisualState =
    state === 'team' ? (resolution.notifying.length > 0 ? 'team-active' : 'off') : state;
  const label = { on: 'On', muted: 'Muted', 'team-active': 'Active via followed club', off: 'Off (club default)' }[
    visualState
  ];
  return { state, resolution, visualState, label };
}

function AlertIcon({ state, size, className }: { state: AlertVisualState; size: number; className?: string }) {
  if (state === 'on') return <BellRing size={size} className={className} fill="currentColor" />;
  if (state === 'muted') return <BellOff size={size} className={className} />;
  return (
    <Bell
      size={size}
      className={className}
      fill={state === 'team-active' ? 'currentColor' : 'none'}
      aria-hidden="true"
    />
  );
}

export function MatchAlertsButton({ match, settings }: { match: Match; settings: Settings }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (alertsClosed(match)) return null;
  const { visualState, label } = matchAlertState(settings, match);
  return (
    <div className="alert-control">
      <button
        ref={trigger}
        className="icon-button alert-trigger"
        data-alert-state={visualState}
        aria-label={`Match alerts: ${match.home.name} versus ${match.away.name}, ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Match alerts: ${label}`}
        onClick={() => setOpen((value) => !value)}
      >
        <AlertIcon state={visualState} size={16} />
      </button>
      <MatchAlerts match={match} settings={settings} trigger={trigger} open={open} setOpen={setOpen} />
    </div>
  );
}

/** Alert settings for one match. Must render beside its trigger: a press outside their shared parent closes it. */
function MatchAlerts({
  match,
  settings,
  trigger,
  open,
  setOpen,
  onAnnounce,
  onOpenAlertSettings,
}: {
  match: Match;
  settings: Settings;
  trigger: RefObject<HTMLButtonElement | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** When the host owns the live region (list cards), it announces even though this popover unmounts on close. */
  onAnnounce?: (message: string) => void;
  /** Jumps to the alert section of Settings; omitted where the host has no settings screen. */
  onOpenAlertSettings?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight?: number }>({ top: 0, left: 0 });
  const menuId = useId();
  const verdictId = useId();
  const { state, resolution } = matchAlertState(settings, match);
  const latestSave = useRef<Promise<boolean> | null>(null);
  const [feedback, setFeedback] = useState('');
  const [announcement, setAnnouncement] = useState('');
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !menu.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const bounds = menu.current.getBoundingClientRect();
      // Measure against the scrolling list, not the window: the footer and the
      // error banner sit below it and a popover must never cover their buttons.
      const floor = (trigger.current.closest('.match-list')?.getBoundingClientRect().bottom ?? window.innerHeight) - 12;
      const below = anchor.bottom + 6;
      const belowRoom = floor - below;
      const aboveRoom = anchor.top - 18;
      // A taller menu no longer always fits beside the bell. Prefer the roomier side,
      // but when neither side can hold it use the viewport itself so every action stays visible.
      const openAbove = belowRoom < 160 && aboveRoom > belowRoom;
      const natural = menu.current.scrollHeight;
      const viewportRoom = window.innerHeight - 24;
      const height = Math.min(natural, viewportRoom);
      const sideRoom = openAbove ? aboveRoom : belowRoom;
      const preferredTop = openAbove ? anchor.top - height - 6 : below;
      const top =
        natural <= sideRoom ? preferredTop : Math.max(12, Math.min(preferredTop, window.innerHeight - height - 12));
      const alignedLeft = Math.max(12, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 12));
      const overlapsTrigger = top < anchor.bottom && top + height > anchor.top;
      const leftClearingTrigger = anchor.left - bounds.width - 6;
      const rightClearingLeft = anchor.right + 6;
      const left = overlapsTrigger
        ? leftClearingTrigger >= 12
          ? Math.min(alignedLeft, leftClearingTrigger)
          : rightClearingLeft + bounds.width <= window.innerWidth - 12
            ? rightClearingLeft
            : alignedLeft
        : alignedLeft;
      setPosition({
        top: Math.max(12, top),
        left,
        maxHeight: natural > viewportRoom ? viewportRoom : undefined,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, feedback, trigger]);
  useEffect(() => {
    if (!open) {
      setFeedback('');
      return;
    }
    heading.current?.focus({ preventScroll: true });
    const close = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !trigger.current?.parentElement?.contains(event.target)) setOpen(false);
    };
    const focus = (event: FocusEvent) => {
      if (!(event.target instanceof Node) || !trigger.current?.parentElement?.contains(event.target)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key);
    };
  }, [open, setOpen, trigger]);
  const persist = async (matchAlerts: Settings['matchAlerts'], statusLabel: string) => {
    const dialog = menu.current;
    setFeedback('Saving…');
    const request = useApp.getState().save({ matchAlerts });
    latestSave.current = request;
    const saved = await request;
    if (latestSave.current !== request || menu.current !== dialog) return;
    if (saved) {
      if (onAnnounce) onAnnounce(`Match alerts: ${statusLabel}.`);
      else setAnnouncement(`Match alerts: ${statusLabel}.`);
      setOpen(false);
      trigger.current?.focus();
    } else {
      setFeedback('Could not save alert preference. Please try again.');
    }
  };
  const change = (enabled: boolean) => {
    void persist(
      { ...settings.matchAlerts, [match.id]: { enabled, expiresAt: alertExpiry(match.kickoff) } },
      enabled ? 'On' : 'Muted',
    );
  };
  const reset = () => {
    const next = { ...settings.matchAlerts };
    delete next[match.id];
    void persist(next, 'Club default');
  };
  return (
    <>
      {!onAnnounce && (
        <span className="sr-only" role="status" aria-live="polite">
          {announcement}
        </span>
      )}
      {open && (
        <div
          ref={menu}
          className="alert-menu"
          style={position}
          role="dialog"
          aria-labelledby={menuId}
          aria-describedby={verdictId}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            }
          }}
        >
          <div className="alert-menu-head">
            <h3 id={menuId} ref={heading} tabIndex={-1}>
              Match alerts
            </h3>
            <button
              type="button"
              className="icon-button"
              aria-label="Close match alerts"
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <p className="field-note">
            {match.home.name} vs {match.away.name}
          </p>
          <p className="alert-verdict" id={verdictId}>
            {resolution.verdict}
          </p>
          {match.status === 'postponed' && <p className="field-note">Postponed — alerts resume if rescheduled.</p>}
          {match.scoreStale && <p className="field-note">Alerts pause while the score is unconfirmed.</p>}
          {resolution.silent.length > 0 && resolution.notifying.length > 0 && (
            <p className="alert-silent">
              Silent here: {resolution.silent.join(', ')} —{' '}
              {resolution.silent.length === 1 ? 'that switch is' : 'those switches are'} off in Settings.
              {onOpenAlertSettings && (
                <button type="button" className="text-button" onClick={onOpenAlertSettings}>
                  Open alert settings
                </button>
              )}
            </p>
          )}
          <div className="alert-options">
            <AlertOption
              label="Club default"
              description={defaultAlertDescription(settings, match)}
              selected={state === 'team'}
              onClick={reset}
            />
            <AlertOption
              label="On"
              description={
                settings.fullTime
                  ? 'Always alert for this match, including full-time.'
                  : 'Always alert for this match. Full-time needs the Full-time result setting.'
              }
              selected={state === 'on'}
              onClick={() => change(true)}
            />
            <AlertOption
              label="Muted"
              description="No alerts, even for a followed club."
              selected={state === 'muted'}
              onClick={() => change(false)}
            />
          </div>
          {feedback && (
            <p className="alert-feedback" role="status">
              {feedback}
            </p>
          )}
        </div>
      )}
    </>
  );
}
