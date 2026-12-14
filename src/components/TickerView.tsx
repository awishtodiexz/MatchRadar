import { useEffect, useRef, useState } from 'react';
import type { Match } from '../types';
import type { LiveTransition, RecentActivity } from '../liveEvents';
import { LiveMatchClock } from '../matchClock';
import type { MatchClockState } from '../matchClock';
import { Badge, RedCardMark } from './WidgetUi';
import { ScoreLine } from './ScoreLine';
import { formatMinute, redCardSummary, relativeDay, resultLabel, shootoutResult, timeLabel } from '../presentation';
import { teamCode } from '../teams';
import { isInProgress, isKickoffDelayed, scoreStatusLabel } from '../fixtures';
import ChevronLeft from 'lucide-react/icons/chevron-left';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Pin from 'lucide-react/icons/pin';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import { awaitingKickoffUpdate } from '../countdown';
import { leagueInfo } from '../leagues';
import './TickerFreshness.css';

type TickerFreshnessState =
  | 'fresh'
  | 'live'
  | 'checking'
  | 'loading'
  | 'refreshing'
  | 'saved'
  | 'stale'
  | 'offline'
  | 'paused'
  | 'unavailable'
  | 'error';

export interface TickerFreshness {
  label: string;
  time?: string;
  at?: string;
  state?: TickerFreshnessState | string;
  title?: string;
  refreshing?: boolean;
  refreshDisabled?: boolean;
  onRefresh?: () => void;
}

const competitionCode = (league: Match['league']) => leagueInfo(league).short;

type CueSource = Pick<LiveTransition, 'kind' | 'side' | 'player' | 'minute' | 'label'>;

const GOAL_KINDS: ReadonlySet<string> = new Set(['goal', 'own-goal', 'penalty-scored']);
const CORRECTION_KINDS: ReadonlySet<string> = new Set(['goal-disallowed', 'score-correction']);
const CARD_KINDS: ReadonlySet<string> = new Set(['red-card', 'second-yellow-card', 'bench-dismissal']);

function cueFor(source: CueSource): { text: string; className: string; isCard: boolean } {
  const minute = source.minute?.trim() ? formatMinute(source.minute) : '';
  const player = source.player?.trim() || undefined;
  const detail = [player, minute].filter(Boolean).join(' ');
  const withDetail = (base: string) => (detail ? `${base} · ${detail}` : base);
  if (GOAL_KINDS.has(source.kind)) return { text: withDetail('GOAL'), className: 'is-goal', isCard: false };
  if (source.kind === 'goal-disallowed')
    return { text: withDetail('NO GOAL'), className: 'is-correction', isCard: false };
  if (source.kind === 'score-correction')
    return { text: withDetail('CORRECTED'), className: 'is-correction', isCard: false };
  if (CARD_KINDS.has(source.kind)) return { text: withDetail('RED'), className: 'is-red-card', isCard: true };
  if (source.kind === 'shootout') return { text: 'PEN', className: 'is-phase', isCard: false };
  const label = (source.label || source.kind).trim();
  return { text: label, className: 'is-phase', isCard: false };
}

export function TickerView({
  match,
  followedOnly,
  checking,
  feedError,
  freshness,
  homeFavorite = false,
  awayFavorite = false,
  onExpand,
  onOpen,
  navigation,
  goalTransition = null,
  recentActivity = null,
  liveHighlightEnabled = true,
  reducedMotion = false,
}: {
  match: Match | null;
  followedOnly?: boolean;
  checking?: boolean;
  feedError?: string | null;
  freshness?: TickerFreshness;
  homeFavorite?: boolean;
  awayFavorite?: boolean;
  onExpand: () => void;
  onOpen?: () => void;
  navigation?: {
    canCycle: boolean;
    index?: number;
    total?: number;
    pinned?: boolean;
    onTogglePin?: () => void;
    onPrevious: () => void;
    onNext: () => void;
  };
  goalTransition?: LiveTransition | null;
  recentActivity?: RecentActivity | null;
  liveHighlightEnabled?: boolean;
  reducedMotion?: boolean;
}) {
  const seenTransitionSeqRef = useRef<number | null>(null);
  const [pulseSeq, setPulseSeq] = useState<number | null>(null);
  const [isEntering, setIsEntering] = useState(false);
  const previousMatchIdRef = useRef<string | null>(match?.id ?? null);

  useEffect(() => {
    if (seenTransitionSeqRef.current === null) {
      seenTransitionSeqRef.current = goalTransition ? goalTransition.seq : Number.NEGATIVE_INFINITY;
      return;
    }
    const seq = goalTransition?.seq;
    if (seq == null) return;
    if (seq !== seenTransitionSeqRef.current && seq > seenTransitionSeqRef.current) {
      seenTransitionSeqRef.current = seq;
      if (liveHighlightEnabled !== false && !reducedMotion) {
        setPulseSeq(seq);
        const timer = window.setTimeout(() => setPulseSeq((current) => (current === seq ? null : current)), 1200);
        return () => window.clearTimeout(timer);
      }
    } else if (seq > seenTransitionSeqRef.current) {
      seenTransitionSeqRef.current = seq;
    }
  }, [goalTransition, liveHighlightEnabled, reducedMotion]);

  useEffect(() => {
    const previousId = previousMatchIdRef.current;
    if (match && previousId !== null && previousId !== match.id) {
      previousMatchIdRef.current = match.id;
      if (!reducedMotion) {
        setIsEntering(true);
        const timer = window.setTimeout(() => setIsEntering(false), 220);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    if (match) previousMatchIdRef.current = match.id;
  }, [match, reducedMotion]);

  if (!match)
    return (
      <section
        className={'ticker' + (reducedMotion ? ' is-reduced-motion' : '')}
        aria-label="Match ticker"
        data-tauri-drag-region
        aria-busy={checking || freshness?.refreshing || undefined}
      >
        <p className="ticker-empty" role={feedError ? 'alert' : 'status'}>
          {feedError ??
            (checking
              ? 'Checking matches…'
              : followedOnly
                ? 'No recent, live or upcoming matches for followed clubs'
                : 'No recent, live or upcoming matches')}
        </p>
        <button className="ticker-card ticker-card-empty" onClick={onExpand} title="Expand MatchRadar">
          Expand MatchRadar
        </button>
        {feedError && freshness?.onRefresh && (
          <button
            type="button"
            className="ticker-retry"
            onClick={freshness.onRefresh}
            disabled={freshness.refreshDisabled}
            aria-busy={freshness.refreshing || undefined}
          >
            <RefreshCw size={14} className={freshness.refreshing ? 'spin' : ''} aria-hidden="true" />
            Retry
          </button>
        )}
      </section>
    );

  return (
    <LiveMatchClock match={match}>
      {(clock: MatchClockState) => {
        const home = teamCode(match.home) || match.home.name;
        const away = teamCode(match.away) || match.away.name;
        const labelled = (name: string, shown: string) => (shown === name ? name : `${name} (${shown})`);
        const score = `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}`;
        const live = clock.isLive && !match.scoreStale;
        const shootout = shootoutResult(match);
        const redCards = redCardSummary(match);
        const transitionForMatch = goalTransition && goalTransition.matchId === match.id ? goalTransition : null;
        const cueSource: CueSource | null =
          liveHighlightEnabled === false
            ? null
            : transitionForMatch && recentActivity
              ? recentActivity.at > transitionForMatch.at
                ? recentActivity
                : transitionForMatch
              : (transitionForMatch ?? recentActivity);
        const cue = cueSource ? cueFor(cueSource) : null;
        const pulseActive =
          cueSource === transitionForMatch &&
          !reducedMotion &&
          liveHighlightEnabled !== false &&
          pulseSeq !== null &&
          transitionForMatch !== null &&
          pulseSeq === transitionForMatch.seq &&
          (GOAL_KINDS.has(transitionForMatch.kind) || CORRECTION_KINDS.has(transitionForMatch.kind));
        const scoreClass = 'ticker-score' + (pulseActive ? ' is-score-pulse' : '');
        const sideHighlight = (side: 'home' | 'away') => {
          if (!cueSource || cueSource.side !== side) return '';
          if (GOAL_KINDS.has(cueSource.kind)) return ' is-scoring-team';
          if (CORRECTION_KINDS.has(cueSource.kind)) return ' is-score-corrected';
          return '';
        };
        const cueSpan = (fallback: React.ReactNode) =>
          cue ? (
            <span
              className={`ticker-meta ticker-live-cue ${cue.className}`}
              title={[...new Set([cue.text, clock.tooltip].filter(Boolean))].join(' · ') || undefined}
            >
              {cue.isCard && <i className="ticker-red-pip" aria-hidden="true" />}
              <span className="ticker-cue-text">{cue.text}</span>
            </span>
          ) : (
            fallback
          );
        const scoreStatus = scoreStatusLabel(match);
        const statusPrefix = scoreStatus ? `${scoreStatus} · ` : '';
        const centre =
          match.status === 'scheduled' ? (
            <>
              <strong className={scoreClass}>{timeLabel(match.kickoff)}</strong>
              <span className="ticker-meta" title={clock.tooltip}>
                {statusPrefix}
                {isKickoffDelayed(match)
                  ? 'Delayed'
                  : awaitingKickoffUpdate(match.kickoff)
                    ? 'Awaiting update'
                    : relativeDay(match.kickoff)}
              </span>
            </>
          ) : isInProgress(match) ? (
            <>
              <strong className={scoreClass}>
                <ScoreLine home={match.homeScore} away={match.awayScore} />
              </strong>
              {cueSpan(
                <span className={'ticker-meta' + (clock.isEstimated ? ' is-estimated' : '')} title={clock.tooltip}>
                  {clock.isPlaying && <i className="dot" />}
                  {statusPrefix}
                  {clock.display || (match.detail || match.status).toUpperCase()}
                </span>,
              )}
            </>
          ) : match.status === 'fulltime' ? (
            <>
              <strong className={scoreClass}>
                <ScoreLine home={match.homeScore} away={match.awayScore} />
              </strong>
              {cue ? (
                cueSpan(<></>)
              ) : shootout ? (
                <span className="ticker-meta" title={clock.tooltip}>
                  {statusPrefix}PEN {shootout.tally}
                </span>
              ) : (
                <span className="ticker-meta" title={clock.tooltip}>
                  {statusPrefix}
                  {resultLabel(match)}
                </span>
              )}
            </>
          ) : (
            <>
              <strong className={scoreClass}>{match.homeScore != null || match.awayScore != null ? score : '–'}</strong>
              {cueSpan(
                <span className="ticker-meta" title={clock.tooltip}>
                  {statusPrefix}
                  {clock.display === 'ABD' ? 'ABD' : (match.detail || match.status).toUpperCase()}
                </span>,
              )}
            </>
          );
        const showCount = (navigation?.total ?? 0) > 1 && navigation?.index !== undefined;
        const pinned = !!navigation?.pinned;
        const freshnessState = freshness?.state ? ` is-${freshness.state.replace(/^is-/, '')}` : '';
        const entering = isEntering && !reducedMotion;
        return (
          <section
            className={'ticker' + (reducedMotion ? ' is-reduced-motion' : '')}
            aria-label="Match ticker"
            data-tauri-drag-region
          >
            <div className="ticker-stage">
              <button
                className={
                  'ticker-card' +
                  (homeFavorite || awayFavorite ? ' has-followed' : '') +
                  (entering ? ' is-entering' : '') +
                  (reducedMotion ? ' is-reduced-motion' : '')
                }
                onClick={onOpen ?? onExpand}
                onContextMenu={(event) => {
                  if (!navigation?.onTogglePin) return;
                  event.preventDefault();
                  navigation.onTogglePin();
                }}
                title={onOpen ? 'Open this match in MatchRadar' : 'Expand MatchRadar'}
              >
                <span className={'ticker-team home' + (homeFavorite ? ' is-followed' : '') + sideHighlight('home')}>
                  <Badge team={match.home} fallback={false} />
                  <span>{home}</span>
                  {homeFavorite && <Star size={12} className="ticker-fav" aria-hidden="true" />}
                  <RedCardMark match={match} side="home" />
                </span>
                <span className={'ticker-centre' + (live ? ' is-live' : '')}>{centre}</span>
                <span className={'ticker-team away' + (awayFavorite ? ' is-followed' : '') + sideHighlight('away')}>
                  <RedCardMark match={match} side="away" />
                  <span>{away}</span>
                  {awayFavorite && <Star size={12} className="ticker-fav" aria-hidden="true" />}
                  <Badge team={match.away} fallback={false} />
                </span>
                <span className="sr-only">
                  {`. ${
                    `${labelled(match.home.name, home)} versus ${labelled(match.away.name, away)}, ` +
                    (match.status === 'scheduled'
                      ? `kick-off ${timeLabel(match.kickoff)}${isKickoffDelayed(match) ? ', delayed' : ''}`
                      : scoreStatus === 'Pending'
                        ? clock.ariaLabel
                        : isInProgress(match)
                          ? `score ${score}, ${clock.ariaLabel.replace(/^Saved score,\s*/, '')}`
                          : match.homeScore != null || match.awayScore != null
                            ? `score ${score}, ${match.detail || match.status}`
                            : `status ${match.detail || match.status}`) +
                    (cue && match.status !== 'scheduled' ? `, ${cue.text}` : '') +
                    (shootout ? `, ${shootout.outcome}` : '') +
                    (redCards ? `, ${redCards}` : '') +
                    (homeFavorite || awayFavorite ? ', followed club' : '') +
                    (scoreStatus === 'Saved' ? ', saved score' : '') +
                    (onOpen ? '. Open this match' : '. Expand MatchRadar')
                  }`}
                </span>
              </button>
              {(navigation || freshness) && (
                <div className="ticker-nav-end">
                  {freshness && (
                    <span className={'ticker-freshness' + freshnessState} title={freshness.title} role="status">
                      <span className="ticker-freshness-label">{freshness.label}</span>
                      {freshness.time && <time dateTime={freshness.at}>{freshness.time}</time>}
                      <span className="ticker-competition">{competitionCode(match.league)}</span>
                    </span>
                  )}
                  {navigation && (
                    <>
                      <button
                        className="ticker-step"
                        aria-label="Previous ticker match"
                        title="Previous match"
                        disabled={!navigation.canCycle}
                        onClick={navigation.onPrevious}
                      >
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      {showCount && (
                        <span className="ticker-pos">
                          <span aria-hidden="true">
                            {navigation.index! + 1}/{navigation.total}
                          </span>
                          <span className="sr-only">
                            Match {navigation.index! + 1} of {navigation.total}
                          </span>
                        </span>
                      )}
                      <button
                        className="ticker-step"
                        aria-label="Next ticker match"
                        title="Next match"
                        disabled={!navigation.canCycle}
                        onClick={navigation.onNext}
                      >
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </>
                  )}
                  {freshness?.onRefresh && (
                    <button
                      type="button"
                      className="ticker-step ticker-refresh"
                      aria-label="Refresh scores"
                      title={
                        freshness.refreshing
                          ? 'Updating scores…'
                          : freshness.refreshDisabled
                            ? 'Refresh unavailable right now'
                            : 'Refresh scores'
                      }
                      disabled={freshness.refreshDisabled}
                      aria-busy={freshness.refreshing || undefined}
                      onClick={freshness.onRefresh}
                    >
                      <RefreshCw size={14} className={freshness.refreshing ? 'spin' : ''} aria-hidden="true" />
                    </button>
                  )}
                  {navigation?.onTogglePin && (
                    <button
                      type="button"
                      className={'ticker-step ticker-pin' + (pinned ? ' is-pinned' : '')}
                      aria-pressed={pinned}
                      title={
                        pinned
                          ? 'Pinned. MatchRadar stops changing the visible match on its own; press again to follow live matches.'
                          : 'Pin the visible match so updates stop replacing it'
                      }
                      onClick={navigation!.onTogglePin}
                    >
                      <Pin size={12} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
                      <span aria-hidden="true">{pinned ? 'Pinned' : 'Pin'}</span>
                      <span className="sr-only">
                        {pinned ? 'Pinned: updates keep this match on screen' : 'Pin this match on screen'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      }}
    </LiveMatchClock>
  );
}
