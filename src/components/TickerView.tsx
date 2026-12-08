import type { Match } from '../types';
import { Badge, RedCardMark } from './WidgetUi';
import { ScoreLine } from './ScoreLine';
import { redCardSummary, relativeDay, resultLabel, shootoutResult, timeLabel } from '../presentation';
import { teamCode } from '../teams';
import { isInProgress } from '../fixtures';
import ChevronLeft from 'lucide-react/icons/chevron-left';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Pin from 'lucide-react/icons/pin';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import { awaitingKickoffUpdate } from '../countdown';
import { leagueInfo } from '../leagues';
import './TickerFreshness.css';

type TickerFreshness = {
  label: string;
  time?: string;
  at?: string;
  state?: string;
  title?: string;
  refreshing?: boolean;
  refreshDisabled?: boolean;
  onRefresh?: () => void;
};

/** The badge names the match's own competition, from the same catalog the picker and
 *  the standings switcher read. A La Liga fixture must never wear the PL badge, which
 *  is what a "not the Champions League" test produced. */
const competitionCode = (league: Match['league']) => leagueInfo(league).short;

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
}) {
  if (!match)
    return (
      <section className="ticker" aria-label="Match ticker" data-tauri-drag-region>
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
            <RefreshCw size={12} className={freshness.refreshing ? 'spin' : ''} aria-hidden="true" />
            Retry
          </button>
        )}
      </section>
    );
  const home = teamCode(match.home) || match.home.name;
  const away = teamCode(match.away) || match.away.name;
  const labelled = (name: string, shown: string) => (shown === name ? name : `${name} (${shown})`);
  const score = `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}`;
  const live = match.status === 'live' || match.status === 'halftime';
  const shootout = shootoutResult(match);
  const redCards = redCardSummary(match);
  const centre =
    match.status === 'scheduled' ? (
      <>
        <strong className="ticker-score">{timeLabel(match.kickoff)}</strong>
        <span className="ticker-meta">
          {match.scoreStale ? 'Saved · ' : ''}
          {awaitingKickoffUpdate(match.kickoff) ? 'Awaiting update' : relativeDay(match.kickoff)}
        </span>
      </>
    ) : isInProgress(match) ? (
      <>
        <strong className="ticker-score">
          <ScoreLine home={match.homeScore} away={match.awayScore} />
        </strong>
        <span className="ticker-meta">
          {live && !match.scoreStale && <i className="dot" />}
          {match.scoreStale ? 'Saved · ' : ''}
          {match.status === 'halftime' ? 'HT' : (match.detail || match.status).toUpperCase()}
        </span>
      </>
    ) : match.status === 'fulltime' ? (
      <>
        <strong className="ticker-score">
          <ScoreLine home={match.homeScore} away={match.awayScore} />
        </strong>
        {shootout ? (
          <span className="ticker-meta">
            {match.scoreStale ? 'Saved · ' : ''}PEN {shootout.tally}
          </span>
        ) : (
          <span className="ticker-meta">
            {match.scoreStale ? 'Saved · ' : ''}
            {resultLabel(match)}
          </span>
        )}
      </>
    ) : (
      <>
        <strong className="ticker-score">{match.homeScore != null || match.awayScore != null ? score : '–'}</strong>
        <span className="ticker-meta">
          {match.scoreStale ? 'Saved · ' : ''}
          {(match.detail || match.status).toUpperCase()}
        </span>
      </>
    );
  const showCount = (navigation?.total ?? 0) > 1 && navigation?.index !== undefined;
  const pinned = !!navigation?.pinned;
  const freshnessState = freshness?.state ? ` is-${freshness.state.replace(/^is-/, '')}` : '';
  return (
    <section className="ticker" aria-label="Match ticker" data-tauri-drag-region>
      <div className="ticker-stage">
        <button
          className={'ticker-card' + (homeFavorite || awayFavorite ? ' has-followed' : '')}
          onClick={onOpen ?? onExpand}
          onContextMenu={(event) => {
            if (!navigation?.onTogglePin) return;
            event.preventDefault();
            navigation.onTogglePin();
          }}
          title={onOpen ? 'Open this match in MatchRadar' : 'Expand MatchRadar'}
        >
          <span className={'ticker-team home' + (homeFavorite ? ' is-followed' : '')}>
            <Badge team={match.home} fallback={false} />
            <span>{home}</span>
            {homeFavorite && <Star size={10} className="ticker-fav" aria-hidden="true" />}
            <RedCardMark match={match} side="home" />
          </span>
          <span className={'ticker-centre' + (live && !match.scoreStale ? ' is-live' : '')}>{centre}</span>
          <span className={'ticker-team away' + (awayFavorite ? ' is-followed' : '')}>
            <RedCardMark match={match} side="away" />
            <span>{away}</span>
            {awayFavorite && <Star size={10} className="ticker-fav" aria-hidden="true" />}
            <Badge team={match.away} fallback={false} />
          </span>
          <span className="sr-only">
            {`. ${
              `${labelled(match.home.name, home)} versus ${labelled(match.away.name, away)}, ` +
              (match.status === 'scheduled'
                ? `kick-off ${timeLabel(match.kickoff)}`
                : match.homeScore != null || match.awayScore != null
                  ? `score ${score}, ${match.detail || match.status}`
                  : `status ${match.detail || match.status}`) +
              (shootout ? `, ${shootout.outcome}` : '') +
              (redCards ? `, ${redCards}` : '') +
              (homeFavorite || awayFavorite ? ', followed club' : '') +
              (match.scoreStale ? ', saved score' : '') +
              (onOpen ? '. Open this match' : '. Expand MatchRadar')
            }`}
          </span>
        </button>
        {navigation && (
          <div className="ticker-nav-end">
            {freshness && (
              <span className={'ticker-freshness' + freshnessState} title={freshness.title} role="status">
                <span className="ticker-freshness-label">{freshness.label}</span>
                {freshness.time && <time dateTime={freshness.at}>{freshness.time}</time>}
                <span className="ticker-competition">{competitionCode(match.league)}</span>
              </span>
            )}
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
            {freshness?.onRefresh && (
              <button
                type="button"
                className="ticker-step ticker-refresh"
                aria-label="Refresh scores"
                title={freshness.refreshDisabled ? 'Updating or cooling down' : 'Refresh scores'}
                disabled={freshness.refreshDisabled}
                aria-busy={freshness.refreshing || undefined}
                onClick={freshness.onRefresh}
              >
                <RefreshCw size={13} className={freshness.refreshing ? 'spin' : ''} aria-hidden="true" />
              </button>
            )}
            {navigation.onTogglePin && (
              <button
                type="button"
                className={'ticker-step ticker-pin' + (pinned ? ' is-pinned' : '')}
                aria-pressed={pinned}
                title={
                  pinned
                    ? 'Pinned. MatchRadar stops changing the visible match on its own; press again to follow live matches.'
                    : 'Pin the visible match so updates stop replacing it'
                }
                onClick={navigation.onTogglePin}
              >
                <Pin size={11} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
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
}
