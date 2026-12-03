import type { Match } from '../types';
import { Badge } from './WidgetUi';
import { ScoreLine } from './ScoreLine';
import { relativeDay, resultLabel, shootoutResult, timeLabel } from '../presentation';
import { teamCode } from '../teams';
import { isInProgress } from '../fixtures';
import ChevronLeft from 'lucide-react/icons/chevron-left';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Lock from 'lucide-react/icons/lock';
import Unlock from 'lucide-react/icons/unlock';
import { awaitingKickoffUpdate } from '../countdown';

export function TickerView({
  match,
  followedOnly,
  checking,
  feedError,
  onExpand,
  onOpen,
  navigation,
}: {
  match: Match | null;
  followedOnly?: boolean;
  checking?: boolean;
  feedError?: string | null;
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
        <p className="ticker-empty" role={feedError ? 'alert' : undefined}>
          {feedError ??
            (checking
              ? 'Checking matches…'
              : followedOnly
                ? 'No recent, live or upcoming matches for followed clubs'
                : 'No recent, live or upcoming matches')}
        </p>
        <button className="ticker-card ticker-card-empty" onClick={onExpand} title="Expand MatchRadar">
          Open MatchRadar
        </button>
      </section>
    );
  const home = teamCode(match.home) || match.home.name;
  const away = teamCode(match.away) || match.away.name;
  const labelled = (name: string, shown: string) => (shown === name ? name : `${name} (${shown})`);
  const score = `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}`;
  const live = match.status === 'live' || match.status === 'halftime';
  const shootout = shootoutResult(match);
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
          {match.scoreStale ? 'SAVED · ' : ''}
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
  return (
    <section className="ticker" aria-label="Match ticker" data-tauri-drag-region>
      <div className="ticker-stage">
        <button
          className="ticker-card"
          onClick={onOpen ?? onExpand}
          onContextMenu={(event) => {
            if (!navigation?.onTogglePin) return;
            event.preventDefault();
            navigation.onTogglePin();
          }}
          title={onOpen ? 'Open this match in MatchRadar' : 'Expand MatchRadar'}
        >
          <span className="ticker-team home">
            <Badge team={match.home} fallback={false} />
            <span>{home}</span>
          </span>
          <span className={'ticker-centre' + (live && !match.scoreStale ? ' is-live' : '')}>{centre}</span>
          <span className="ticker-team away">
            <span>{away}</span>
            <Badge team={match.away} fallback={false} />
          </span>
          <span className="sr-only">
            {`. ${
              `${labelled(match.home.name, home)} versus ${labelled(match.away.name, away)}, ` +
              (match.status === 'scheduled'
                ? `kickoff ${timeLabel(match.kickoff)}`
                : match.homeScore != null || match.awayScore != null
                  ? `score ${score}, ${match.detail || match.status}`
                  : `status ${match.detail || match.status}`) +
              (shootout ? `, ${shootout.outcome}` : '') +
              (match.scoreStale ? ', saved score' : '') +
              (onOpen ? '. Open this match' : '. Expand MatchRadar')
            }`}
          </span>
        </button>
        {navigation && (
          <div className="ticker-nav-end">
            <span className="ticker-competition">{match.competition}</span>
            <button
              className="ticker-step"
              aria-label="Previous ticker match"
              title="Previous match"
              disabled={!navigation.canCycle}
              onClick={navigation.onPrevious}
            >
              <ChevronLeft size={14} />
            </button>
            {showCount && (
              <span className="ticker-pos" aria-label={`Match ${navigation.index! + 1} of ${navigation.total}`}>
                {navigation.index! + 1}/{navigation.total}
              </span>
            )}
            <button
              className="ticker-step"
              aria-label="Next ticker match"
              title="Next match"
              disabled={!navigation.canCycle}
              onClick={navigation.onNext}
            >
              <ChevronRight size={14} />
            </button>
            {navigation.onTogglePin && (
              <button
                className={'ticker-step ticker-pin' + (navigation.pinned ? ' is-pinned' : '')}
                aria-label="Lock ticker match"
                aria-pressed={!!navigation.pinned}
                title={navigation.pinned ? 'Unlock · automatically follow live matches' : 'Keep this match on screen'}
                onClick={navigation.onTogglePin}
              >
                {navigation.pinned ? <Lock size={11} /> : <Unlock size={11} />}
                <span>Lock</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
