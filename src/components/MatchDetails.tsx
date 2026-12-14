import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import ArrowLeft from 'lucide-react/icons/arrow-left';
import ChevronDown from 'lucide-react/icons/chevron-down';
import ChevronLeft from 'lucide-react/icons/chevron-left';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Minimize2 from 'lucide-react/icons/minimize-2';
import { MatchCentreView } from './MatchCentre';
import type { Match, Settings, Team } from '../types';
import { isKickoffDelayed, isLive, scoreStatusLabel } from '../fixtures';
import { Badge, CompetitionMark, RedCardMark } from './WidgetUi';
import {
  aggregateLabel,
  dateLabel,
  formatMinute,
  isForfeit,
  relativeDay,
  resultLabel,
  resultWinner,
  redCardSummary,
  shootoutResult,
  timeLabel,
  timeParts,
  shortPlayerName,
} from '../presentation';
import { MatchAlertsButton } from './MatchCard';
import { ScoreLine } from './ScoreLine';
import { goalScorers } from './MatchOverview';
import { useMatchSummary, type MatchSummary } from '../useMatchSummary';
import { LiveMatchClock, resolveMatchClock, type MatchClockState, type MatchPhase } from '../matchClock';
import type { LiveTransition } from '../liveEvents';
import { countdownLabel, timezoneLabel, useNow } from '../countdown';
import { teamCode } from '../teams';
import { createMatchMemory, getMatchScroll, rememberMatchSession, restoreScroll, setMatchScroll } from '../matchMemory';
import type { MatchMemory, MatchSection } from '../matchMemory';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ordinal = (n: number) =>
  `${n}${(n % 100 >= 11 && n % 100 <= 13) || n % 10 > 3 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10]}`;

function Countdown({ kickoff }: { kickoff: string }) {
  const now = useNow(15000);
  const label = countdownLabel(kickoff, now);
  const tz = timezoneLabel(now);
  return label ? (
    <>
      <span className="countdown" aria-live="off">
        {label}
      </span>
      {' · '}
      <span className="tz-badge" title={`Times shown in your local time zone (${zone})`}>
        {tz === 'Local' ? 'Local time' : `Local time · ${tz}`}
      </span>
    </>
  ) : (
    <time dateTime={kickoff}>{dateLabel(kickoff)}</time>
  );
}

function TablePill({ team, standings }: { team: Team; standings?: MatchSummary['standings'] }) {
  const row = standings?.find((s) => s.teamId === team.id);
  if (!row || !Number.isInteger(row.rank) || row.rank < 1 || !Number.isInteger(row.points)) return null;
  const played =
    row.played != null && Number.isInteger(row.played)
      ? ` from ${row.played} ${row.played === 1 ? 'match' : 'matches'}`
      : '';
  const points = `${row.points} ${row.points === 1 ? 'point' : 'points'}`;
  return (
    <span className="table-pill" title={`${ordinal(row.rank)} in the table · ${points}${played}`}>
      {ordinal(row.rank)} · {row.points} {row.points === 1 ? 'pt' : 'pts'}
    </span>
  );
}

export interface MatchDetailsHandle {
  refresh: () => void;
}

const STOPPED_PHASE_WORDS: Partial<Record<MatchPhase, string>> = {
  suspended: 'Suspended',
  abandoned: 'Abandoned',
};
const MAX_UNCOLLAPSED_SCORERS_PER_SIDE = 3;
const COLLAPSED_SCORERS_PER_SIDE = 2;
const scorerLabel = (name: string) => shortPlayerName(name);

export function MatchDetails({
  match,
  settings,
  back,
  ref,
  onBusyChange,
  onSummaryStatus,
  onSummaryData,
  sessions,
  onReturnToTicker,
  canPrevious = false,
  canNext = false,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
  goalTransition,
  liveHighlightEnabled = true,
}: {
  match: Match;
  settings: Settings;
  back: () => void;
  ref?: Ref<MatchDetailsHandle>;
  onBusyChange?: (busy: boolean) => void;
  onSummaryStatus?: (source: { updatedAt: string | null; stale: boolean; error: string | null } | null) => void;
  onSummaryData?: (matchId: string, summary: MatchSummary | null) => void;
  sessions?: Map<string, MatchMemory>;
  onReturnToTicker?: () => void;
  canPrevious?: boolean;
  canNext?: boolean;
  previousLabel?: string;
  nextLabel?: string;
  onPrevious?: () => void;
  onNext?: () => void;
  goalTransition?: LiveTransition | null;
  liveHighlightEnabled?: boolean;
}) {
  const [memory] = useState(() => sessions?.get(match.id) ?? createMatchMemory());
  useEffect(() => {
    if (sessions) rememberMatchSession(sessions, match.id, memory);
  }, [sessions, match.id, memory]);
  const [section, setSection] = useState(memory.view.section);
  const [collapsed, setCollapsed] = useState(false);
  const [expandedScorersMatchId, setExpandedScorersMatchId] = useState<string | null>(null);
  const scorersExpanded = expandedScorersMatchId === match.id;
  const body = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const restoredSection = useRef<MatchSection | null>(null);
  const suppressScrollSave = useRef(false);
  const restoreRef = useRef<{
    section: MatchSection;
    cancel: () => void;
  } | null>(null);
  const pendingScorerToggleRef = useRef<{ top: number; height: number } | null>(null);
  const syncCollapsed = useCallback((activeSection: MatchSection) => {
    const element = body.current;
    if (!element) return;
    if (activeSection !== 'Overview') {
      setCollapsed(false);
      return;
    }
    setCollapsed((prev) => {
      if (element.scrollTop <= 0) return false;
      const heroHeight = hero.current?.offsetHeight || 96;
      const enter = Math.max(36, Math.min(48, Math.round(heroHeight * 0.45)));
      const leave = Math.max(18, enter - 14);
      return prev ? element.scrollTop >= leave : element.scrollTop >= enter;
    });
  }, []);
  const cancelRestore = useCallback(
    (saveCurrent = false) => {
      const active = restoreRef.current;
      if (active) {
        active.cancel();
        restoreRef.current = null;
        if (saveCurrent && body.current) setMatchScroll(memory, active.section, body.current.scrollTop);
      }
      suppressScrollSave.current = false;
    },
    [memory],
  );
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const interrupt = () => cancelRestore(true);
    element.addEventListener('wheel', interrupt, { passive: true });
    element.addEventListener('touchstart', interrupt, { passive: true });
    return () => {
      element.removeEventListener('wheel', interrupt);
      element.removeEventListener('touchstart', interrupt);
    };
  }, [cancelRestore]);
  useEffect(
    () => () => {
      cancelRestore();
      if (sessions) rememberMatchSession(sessions, match.id, memory);
    },
    [sessions, match.id, memory, cancelRestore],
  );
  const live = isLive(match);
  const summary = useMatchSummary(match.id, live, match.status === 'fulltime', match.kickoff, { status: match.status });
  const transitionBaselineRef = useRef<{ seq: number | null; primed: boolean }>({ seq: null, primed: false });
  const [activeFlash, setActiveFlash] = useState<{ seq: number; kind: 'goal' | 'correction'; label: string } | null>(
    null,
  );
  useEffect(() => {
    const baseline = transitionBaselineRef.current;
    if (!baseline.primed) {
      baseline.primed = true;
      baseline.seq = goalTransition?.seq ?? null;
      return;
    }
    if (!goalTransition || goalTransition.matchId !== match.id) return;
    if (goalTransition.seq === baseline.seq) return;
    baseline.seq = goalTransition.seq;
    if (liveHighlightEnabled === false) return;
    if (
      goalTransition.kind === 'goal' ||
      goalTransition.kind === 'own-goal' ||
      goalTransition.kind === 'penalty-scored'
    ) {
      setActiveFlash({ seq: goalTransition.seq, kind: 'goal', label: 'GOAL' });
    } else if (goalTransition.kind === 'goal-disallowed') {
      setActiveFlash({ seq: goalTransition.seq, kind: 'correction', label: 'NO GOAL' });
    } else if (goalTransition.kind === 'score-correction') {
      setActiveFlash({ seq: goalTransition.seq, kind: 'correction', label: 'CORRECTED' });
    }
  }, [goalTransition, liveHighlightEnabled, match.id]);
  useEffect(() => {
    if (!activeFlash) return;
    const seq = activeFlash.seq;
    const timer = window.setTimeout(() => {
      setActiveFlash((current) => (current?.seq === seq ? null : current));
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [activeFlash]);
  useLayoutEffect(() => {
    let raf: number | undefined;
    const pending = pendingScorerToggleRef.current;
    if (pending && body.current && hero.current && pending.top > 0) {
      const delta = hero.current.offsetHeight - pending.height;
      if (delta) {
        const nextTop = Math.max(0, pending.top + delta);
        if (body.current.scrollTop !== nextTop) {
          suppressScrollSave.current = true;
          body.current.scrollTop = nextTop;
          setMatchScroll(memory, section, nextTop);
          raf = requestAnimationFrame(() => {
            suppressScrollSave.current = false;
          });
        }
      }
    }
    pendingScorerToggleRef.current = null;
    syncCollapsed(section);
    return () => {
      if (raf !== undefined) {
        cancelAnimationFrame(raf);
        suppressScrollSave.current = false;
      }
    };
  }, [scorersExpanded, memory, section, syncCollapsed]);
  useLayoutEffect(() => {
    cancelRestore();
    if (restoredSection.current === section || (summary.loading && !summary.data) || !body.current) return;
    const saved = getMatchScroll(memory, section);
    if (!summary.data && saved > 0) return;
    restoredSection.current = section;
    const active: { section: MatchSection; cancel: () => void } = { section, cancel: () => {} };
    restoreRef.current = active;
    active.cancel = restoreScroll(body.current, saved, {
      onAttempt: () => {
        suppressScrollSave.current = true;
        syncCollapsed(section);
      },
      onDone: () => {
        if (restoreRef.current === active) restoreRef.current = null;
        suppressScrollSave.current = false;
      },
    });
  }, [section, summary.loading, summary.data, memory, syncCollapsed, cancelRestore]);
  useImperativeHandle(ref, () => ({ refresh: summary.refresh }));
  useEffect(() => {
    onBusyChange?.(summary.loading || summary.refreshing);
    return () => onBusyChange?.(false);
  }, [summary.loading, summary.refreshing, onBusyChange]);
  useEffect(() => {
    onSummaryStatus?.({
      updatedAt: summary.data?.updatedAt ?? null,
      stale: !!summary.data?.stale,
      error: summary.error,
    });
    return () => onSummaryStatus?.(null);
  }, [summary.data?.updatedAt, summary.data?.stale, summary.error, onSummaryStatus]);
  const onSummaryDataRef = useRef(onSummaryData);
  onSummaryDataRef.current = onSummaryData;
  useEffect(() => {
    onSummaryData?.(match.id, summary.data);
  }, [match.id, summary.data, onSummaryData]);
  useEffect(
    () => () => {
      onSummaryDataRef.current?.(match.id, null);
    },
    [match.id],
  );
  const scheduled = match.status === 'scheduled';
  const status = live
    ? match.status === 'halftime'
      ? 'HALF-TIME'
      : `LIVE ${match.detail || ''}`.trim()
    : match.status === 'fulltime'
      ? { FT: 'FULL-TIME', AET: 'AFTER EXTRA TIME', PEN: 'AFTER PENALTIES', FF: 'FORFEIT' }[resultLabel(match)]
      : scheduled
        ? isKickoffDelayed(match)
          ? 'Kick-off delayed'
          : `Kick-off · ${relativeDay(match.kickoff)}`
        : (match.detail || match.status).toUpperCase();
  const scoreStatus = scoreStatusLabel(match);
  const statusSuffix = scoreStatus ? ` · ${scoreStatus}` : '';
  const statusText = status + statusSuffix;
  const clockDisplay = (clockState: MatchClockState, compact = false) => {
    if (match.status === 'fulltime' || match.status === 'scheduled') return statusText;
    if (!clockState.display || ['scheduled', 'postponed', 'cancelled', 'unknown'].includes(clockState.phase)) {
      return statusText;
    }
    const stoppedWord = STOPPED_PHASE_WORDS[clockState.phase];
    const label = stoppedWord
      ? compact
        ? stoppedWord
        : stoppedWord.toUpperCase()
      : !compact
        ? clockState.isPlaying
          ? `LIVE ${clockState.display}`
          : clockState.phase === 'halftime'
            ? 'HALF-TIME'
            : clockState.display
        : clockState.display;
    return label + statusSuffix;
  };
  const flashClass = activeFlash ? (activeFlash.kind === 'goal' ? ' is-goal-flash' : ' is-correction-flash') : '';
  const awaitingScore = match.homeScore == null && match.awayScore == null;
  const showKickoff =
    scheduled ||
    (awaitingScore && (match.status === 'postponed' || match.status === 'cancelled' || match.status === 'unknown'));
  const score = showKickoff
    ? timeLabel(match.kickoff, settings.timeFormat)
    : `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}`;
  const [clock, meridiem] = timeParts(score);
  const context = [match.leg, aggregateLabel(match.aggregate, 'long')].filter(Boolean).join(' · ');
  const winner = resultWinner(match);
  const shootout = shootoutResult(match);
  const redCards = redCardSummary(match);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const scorers = playing ? goalScorers(summary.data) : [];
  const groupedScorers = (teamId: string) => {
    const map = new Map<string, string[]>();
    for (const scorer of scorers.filter((s) => s.teamId === teamId)) {
      const list = map.get(scorer.name) ?? [];
      const min = scorer.minute ? formatMinute(scorer.minute) : '';
      const tag = `${scorer.penalty ? ' (pen)' : ''}${scorer.ownGoal ? ' (OG)' : ''}`;
      list.push(`${min}${tag}`.trim());
      map.set(scorer.name, list);
    }
    return [...map.entries()];
  };
  const homeScorers = groupedScorers(match.home.id);
  const awayScorers = groupedScorers(match.away.id);
  const hasHeroScorers = homeScorers.length > 0 || awayScorers.length > 0;
  const collapsibleScorers = Math.max(homeScorers.length, awayScorers.length) > MAX_UNCOLLAPSED_SCORERS_PER_SIDE;
  const visibleHomeScorers =
    collapsibleScorers && !scorersExpanded ? homeScorers.slice(0, COLLAPSED_SCORERS_PER_SIDE) : homeScorers;
  const visibleAwayScorers =
    collapsibleScorers && !scorersExpanded ? awayScorers.slice(0, COLLAPSED_SCORERS_PER_SIDE) : awayScorers;
  const hiddenHomeScorers = collapsibleScorers ? homeScorers.slice(COLLAPSED_SCORERS_PER_SIDE) : [];
  const hiddenAwayScorers = collapsibleScorers ? awayScorers.slice(COLLAPSED_SCORERS_PER_SIDE) : [];
  const hiddenScorers = [...hiddenHomeScorers, ...hiddenAwayScorers];
  const hiddenScorerSide =
    hiddenHomeScorers.length > 0 && hiddenAwayScorers.length === 0
      ? ' is-home'
      : hiddenAwayScorers.length > 0 && hiddenHomeScorers.length === 0
        ? ' is-away'
        : '';
  const hiddenScorersSummary = hiddenScorers
    .map(([name, mins]) => `${name} ${mins.filter(Boolean).join(', ')}`.trim())
    .join(' · ');
  const showExpandedHero = section === 'Overview';
  const showMiniScore = !showExpandedHero || collapsed;
  const staticClock = resolveMatchClock(match);
  const miniStatusLabel =
    shootout?.outcome ??
    (!['scheduled', 'fulltime', 'unknown', 'postponed', 'cancelled'].includes(staticClock.phase) && staticClock.display
      ? staticClock.ariaLabel
      : statusText);
  return (
    <>
      <div className="detail-route">
        <h2 className="sr-only" data-view-heading tabIndex={-1}>
          Match details
        </h2>
        <div className="detail-route-left">
          <button className="back-link" onClick={back} aria-label="Back to matches" title="Back to matches (Esc)">
            <ArrowLeft size={16} aria-hidden="true" />
            Matches
          </button>
          {onReturnToTicker && (
            <button
              type="button"
              className="back-link ticker-return"
              onClick={onReturnToTicker}
              aria-label="Return to ticker"
              title="Return to slim ticker mode"
            >
              <Minimize2 size={14} aria-hidden="true" />
              Ticker
            </button>
          )}
        </div>
        {showMiniScore ? (
          <div
            className={'mini-score' + flashClass}
            aria-label={`${match.home.name} ${score} ${match.away.name}, ${miniStatusLabel}${context ? `, ${context}` : ''}${redCards ? `, ${redCards}` : ''}`}
          >
            {activeFlash && <span className="goal-flash-badge">{activeFlash.label}</span>}
            <span className="mini-side home">
              <Badge team={match.home} fallback={false} />
              <span className="mini-code">{teamCode(match.home)}</span>
              <RedCardMark match={match} side="home" />
            </span>
            <div className="mini-center">
              <strong className={showKickoff ? 'is-time' : undefined}>
                {showKickoff ? score : <ScoreLine home={match.homeScore} away={match.awayScore} />}
              </strong>
              <LiveMatchClock match={match}>
                {(clockState) => (
                  <small
                    data-playing={(clockState.isPlaying && !shootout && !match.scoreStale) || undefined}
                    className={clockState.isEstimated ? 'is-estimated' : undefined}
                    title={clockState.tooltip}
                  >
                    {shootout
                      ? `PEN ${shootout.tally}`
                      : match.status === 'fulltime'
                        ? resultLabel(match) + statusSuffix
                        : match.status === 'scheduled'
                          ? relativeDay(match.kickoff) + statusSuffix
                          : clockDisplay(clockState, true)}
                  </small>
                )}
              </LiveMatchClock>
            </div>
            <span className="mini-side away">
              <RedCardMark match={match} side="away" />
              <span className="mini-code">{teamCode(match.away)}</span>
              <Badge team={match.away} fallback={false} />
            </span>
          </div>
        ) : (
          <div className="detail-league">
            <CompetitionMark league={match.league} />
            <span>{match.competition}</span>
          </div>
        )}
        <div className="detail-route-actions">
          {(onPrevious || onNext) && (
            <div className="detail-steppers" role="group" aria-label="Step between matches">
              <button
                type="button"
                className="icon-button detail-step"
                aria-label={previousLabel ? `Previous match: ${previousLabel}` : 'Previous match'}
                title={previousLabel ? `Previous: ${previousLabel} ([)` : 'Previous match ([)'}
                disabled={!canPrevious}
                onClick={onPrevious}
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button detail-step"
                aria-label={nextLabel ? `Next match: ${nextLabel}` : 'Next match'}
                title={nextLabel ? `Next: ${nextLabel} (])` : 'Next match (])'}
                disabled={!canNext}
                onClick={onNext}
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <MatchAlertsButton match={match} settings={settings} />
        </div>
      </div>
      <div
        className="detail-body"
        ref={body}
        onScroll={(event) => {
          if (!suppressScrollSave.current) setMatchScroll(memory, section, event.currentTarget.scrollTop);
          syncCollapsed(section);
        }}
      >
        {showExpandedHero && (
          <div ref={hero} className={'detail-hero' + (live ? ' is-live' : '') + flashClass}>
            {activeFlash && <span className="goal-flash-badge">{activeFlash.label}</span>}
            <div className="versus">
              <div className={winner === 'away' ? 'is-beaten' : undefined}>
                <span className="crest-ring">
                  <Badge team={match.home} />
                  <RedCardMark match={match} side="home" />
                </span>
                <span className="versus-name">
                  <b title={`${match.home.name} · home`}>{match.home.name}</b>
                </span>
                <small className="sr-only">Home</small>
                {scheduled && <TablePill team={match.home} standings={summary.data?.standings} />}
              </div>
              <div className="detail-score">
                <span className={showKickoff ? 'is-time' : 'is-score'}>
                  {showKickoff ? (
                    <>
                      {clock}
                      {meridiem && <small>{meridiem}</small>}
                    </>
                  ) : (
                    <ScoreLine
                      home={match.homeScore}
                      away={match.awayScore}
                      shootout={match.status === 'fulltime' ? match.shootout : undefined}
                    />
                  )}
                </span>
                <LiveMatchClock match={match}>
                  {(clockState) => (
                    <small
                      className={
                        'detail-status ' +
                        match.status +
                        (match.scoreStale ? ' saved' : '') +
                        (clockState.isEstimated ? ' is-estimated' : '')
                      }
                      title={clockState.tooltip}
                      aria-label={clockState.isEstimated ? clockState.ariaLabel : undefined}
                    >
                      {clockState.isPlaying && <i className="dot" aria-hidden="true" />}
                      <span>{clockDisplay(clockState)}</span>
                    </small>
                  )}
                </LiveMatchClock>
                {redCards && <span className="sr-only">{redCards}</span>}
              </div>
              <div className={winner === 'home' ? 'is-beaten' : undefined}>
                <span className="crest-ring">
                  <Badge team={match.away} />
                  <RedCardMark match={match} side="away" />
                </span>
                <span className="versus-name">
                  <b title={`${match.away.name} · away`}>{match.away.name}</b>
                </span>
                <small className="sr-only">Away</small>
                {scheduled && <TablePill team={match.away} standings={summary.data?.standings} />}
              </div>
            </div>
            {hasHeroScorers && (
              <div className="hero-scorers" aria-label="Goalscorers">
                <ul className="hero-scorers-side home" aria-label={`${match.home.name} goalscorers`}>
                  {visibleHomeScorers.map(([name, mins]) => (
                    <li key={name}>
                      <span className="scorer-name" title={name}>
                        {scorerLabel(name)}
                      </span>
                      {mins.some(Boolean) && <small className="scorer-mins">{mins.filter(Boolean).join(', ')}</small>}
                    </li>
                  ))}
                </ul>
                <ul className="hero-scorers-side away" aria-label={`${match.away.name} goalscorers`}>
                  {visibleAwayScorers.map(([name, mins]) => (
                    <li key={name}>
                      <span className="scorer-name" title={name}>
                        {scorerLabel(name)}
                      </span>
                      {mins.some(Boolean) && <small className="scorer-mins">{mins.filter(Boolean).join(', ')}</small>}
                    </li>
                  ))}
                </ul>
                {collapsibleScorers && (
                  <button
                    type="button"
                    className={'hero-scorers-toggle' + hiddenScorerSide}
                    aria-expanded={scorersExpanded}
                    title={scorersExpanded ? 'Collapse scorer list' : hiddenScorersSummary}
                    onClick={() => {
                      pendingScorerToggleRef.current = {
                        top: body.current?.scrollTop ?? 0,
                        height: hero.current?.offsetHeight ?? 0,
                      };
                      setExpandedScorersMatchId(scorersExpanded ? null : match.id);
                    }}
                  >
                    {scorersExpanded
                      ? 'Fewer scorers'
                      : `+${hiddenScorers.length} more ${hiddenScorers.length === 1 ? 'scorer' : 'scorers'}`}
                    <ChevronDown size={12} className="hero-scorers-chevron" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            <p className="detail-date">
              {scheduled && !isKickoffDelayed(match) ? (
                <Countdown kickoff={match.kickoff} />
              ) : (
                <time dateTime={match.kickoff}>
                  {dateLabel(match.kickoff)}
                  {showKickoff ? '' : ` · ${timeLabel(match.kickoff, settings.timeFormat)}`}
                </time>
              )}
              {context && <> · {context}</>}
              {shootout && (
                <>
                  <br />
                  <strong>{shootout.outcome}</strong>
                </>
              )}
            </p>
          </div>
        )}
        <MatchCentreView
          key={match.id}
          match={match}
          summary={summary}
          scrollContainerRef={body}
          memory={memory}
          temperatureUnit={settings.temperatureUnit ?? 'celsius'}
          heroShowsScorers={hasHeroScorers && showExpandedHero}
          onSectionChange={(next) => {
            if (next === section) return;
            suppressScrollSave.current = true;
            if (body.current) setMatchScroll(memory, section, body.current.scrollTop);
            memory.view.section = next;
            if (sessions) rememberMatchSession(sessions, match.id, memory);
            setSection(next);
          }}
        />
      </div>
    </>
  );
}
