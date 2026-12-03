import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import ArrowLeft from 'lucide-react/icons/arrow-left';
import ChevronLeft from 'lucide-react/icons/chevron-left';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Minimize2 from 'lucide-react/icons/minimize-2';
import Star from 'lucide-react/icons/star';
import { useApp } from '../store';
import { MatchCentreView } from './MatchCentre';
import type { Match, Settings, Team } from '../types';
import { isLive } from '../fixtures';
import { Badge, CompetitionMark } from './WidgetUi';
import {
  dateLabel,
  formatMinute,
  isForfeit,
  relativeDay,
  resultLabel,
  resultWinner,
  shootoutResult,
  timeLabel,
  timeParts,
} from '../presentation';
import { MatchAlertsButton } from './MatchCard';
import { ScoreLine } from './ScoreLine';
import { goalScorers } from './MatchOverview';
import { useMatchSummary, type MatchSummary } from '../useMatchSummary';
import { countdownLabel, timezoneLabel, useNow } from '../countdown';
import { teamCode } from '../teams';
import { createMatchMemory } from '../matchMemory';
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

export function MatchDetails({
  match,
  settings,
  back,
  ref,
  onBusyChange,
  onSummaryStatus,
  sessions,
  onReturnToTicker,
  canPrevious = false,
  canNext = false,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
}: {
  match: Match;
  settings: Settings;
  back: () => void;
  ref?: Ref<MatchDetailsHandle>;
  onBusyChange?: (busy: boolean) => void;
  onSummaryStatus?: (source: { updatedAt: string | null; stale: boolean; error: string | null } | null) => void;
  sessions?: Map<string, MatchMemory>;
  onReturnToTicker?: () => void;
  canPrevious?: boolean;
  canNext?: boolean;
  previousLabel?: string;
  nextLabel?: string;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  const save = useApp((state) => state.save);
  const [memory] = useState(() => sessions?.get(match.id) ?? createMatchMemory());
  useEffect(() => {
    sessions?.set(match.id, memory);
  }, [sessions, match.id, memory]);
  const [section, setSection] = useState(memory.view.section);
  const [collapsed, setCollapsed] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const restoredSection = useRef<MatchSection | null>(null);
  const suppressScrollSave = useRef(false);
  const heroScrollHeight = () => {
    const element = body.current;
    const heroEl = hero.current;
    if (!element || !heroEl) return 0;
    return (
      Math.ceil(heroEl.getBoundingClientRect().bottom - element.getBoundingClientRect().top + element.scrollTop) + 2
    );
  };
  const collapseOffset = () => {
    const heroHeight = hero.current?.offsetHeight ?? 96;
    return Math.max(32, Math.min(44, Math.round(heroHeight * 0.45)));
  };
  const syncCollapsed = () => {
    const element = body.current;
    if (!element) return;
    setCollapsed(element.scrollTop > 0 && element.scrollTop >= collapseOffset());
  };
  const live = isLive(match);
  const summary = useMatchSummary(match.id, live, match.status === 'fulltime');
  useLayoutEffect(() => {
    if (restoredSection.current === section || (summary.loading && !summary.data) || !body.current) return;
    if (!summary.data && (memory.scroll[section] ?? 0) > 0) return;
    const saved = memory.scroll[section] ?? 0;
    if (body.current.scrollTop !== saved) {
      suppressScrollSave.current = true;
      body.current.scrollTop = saved;
      requestAnimationFrame(() => {
        suppressScrollSave.current = false;
      });
    } else {
      suppressScrollSave.current = false;
    }
    memory.scroll[section] = body.current.scrollTop;
    restoredSection.current = section;
    syncCollapsed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, summary.loading, summary.data, memory.scroll]);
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
  const scheduled = match.status === 'scheduled';
  const status = live
    ? match.status === 'halftime'
      ? 'HALF-TIME'
      : `LIVE ${match.detail || ''}`.trim()
    : match.status === 'fulltime'
      ? { FT: 'FULL-TIME', AET: 'AFTER EXTRA TIME', PEN: 'AFTER PENALTIES', FF: 'FORFEIT' }[resultLabel(match)]
      : scheduled
        ? `Kick-off · ${relativeDay(match.kickoff)}`
        : (match.detail || match.status).toUpperCase();
  const statusText = match.scoreStale ? `${status} · Saved` : status;
  const awaitingScore = match.homeScore == null && match.awayScore == null;
  const showKickoff =
    scheduled ||
    (awaitingScore && (match.status === 'postponed' || match.status === 'cancelled' || match.status === 'unknown'));
  const score = showKickoff ? timeLabel(match.kickoff) : `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}`;
  const [clock, meridiem] = timeParts(score);
  const context = [match.leg, match.aggregate && `Aggregate ${match.aggregate}`].filter(Boolean).join(' · ');
  const winner = resultWinner(match);
  const shootout = shootoutResult(match);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const scorers = playing ? goalScorers(summary.data) : [];
  const groupedScorers = (teamId: string) => {
    const map = new Map<string, string[]>();
    for (const scorer of scorers.filter((s) => s.teamId === teamId)) {
      const list = map.get(scorer.name) ?? [];
      const min = scorer.minute ? formatMinute(scorer.minute) : '';
      const tag = `${scorer.penalty ? ' (P)' : ''}${scorer.ownGoal ? ' (OG)' : ''}`;
      list.push(`${min}${tag}`.trim());
      map.set(scorer.name, list);
    }
    return [...map.entries()];
  };
  const homeScorers = groupedScorers(match.home.id);
  const awayScorers = groupedScorers(match.away.id);
  const hasHeroScorers = homeScorers.length > 0 || awayScorers.length > 0;
  return (
    <>
      <div className="detail-route">
        <div className="detail-route-left">
          <button className="back-link" onClick={back} aria-label="Back to matches" title="Back to matches (Esc)">
            <ArrowLeft size={16} />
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
              <Minimize2 size={13} />
              Ticker
            </button>
          )}
        </div>
        <h2 className="sr-only" data-view-heading tabIndex={-1}>
          Match details
        </h2>
        {collapsed ? (
          <div
            className="mini-score"
            aria-label={`${match.home.name} ${score} ${match.away.name}, ${shootout?.outcome ?? statusText}`}
          >
            <span className="mini-side home">
              <Badge team={match.home} fallback={false} />
              <span className="mini-code">{teamCode(match.home)}</span>
            </span>
            <div className="mini-center">
              <strong className={showKickoff ? 'is-time' : undefined}>
                {showKickoff ? score : <ScoreLine home={match.homeScore} away={match.awayScore} />}
              </strong>
              <small>
                {shootout
                  ? `PEN ${shootout.tally}`
                  : match.status === 'fulltime'
                    ? match.scoreStale
                      ? `${resultLabel(match)} · Saved`
                      : resultLabel(match)
                    : statusText}
              </small>
            </div>
            <span className="mini-side away">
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
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="icon-button detail-step"
                aria-label={nextLabel ? `Next match: ${nextLabel}` : 'Next match'}
                title={nextLabel ? `Next: ${nextLabel} (])` : 'Next match (])'}
                disabled={!canNext}
                onClick={onNext}
              >
                <ChevronRight size={15} />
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
          if (!suppressScrollSave.current) memory.scroll[section] = event.currentTarget.scrollTop;
          syncCollapsed();
        }}
      >
        <div ref={hero} className={'detail-hero' + (live ? ' is-live' : '')}>
          <div className="versus">
            <div className={winner === 'away' ? 'is-beaten' : undefined}>
              <span className="crest-ring">
                <Badge team={match.home} />
                <FollowTeam team={match.home} settings={settings} save={save} />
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
                  <ScoreLine home={match.homeScore} away={match.awayScore} />
                )}
              </span>
              <small className={'detail-status ' + match.status + (match.scoreStale ? ' saved' : '')}>
                {live && !match.scoreStale && <i className="dot" />}
                {statusText}
              </small>
            </div>
            <div className={winner === 'home' ? 'is-beaten' : undefined}>
              <span className="crest-ring">
                <Badge team={match.away} />
                <FollowTeam team={match.away} settings={settings} save={save} />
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
                {homeScorers.map(([name, mins]) => (
                  <li key={name}>
                    <span className="scorer-name" title={name}>
                      {name}
                    </span>
                    {mins.some(Boolean) && <small className="scorer-mins">{mins.filter(Boolean).join(', ')}</small>}
                  </li>
                ))}
              </ul>
              <ul className="hero-scorers-side away" aria-label={`${match.away.name} goalscorers`}>
                {awayScorers.map(([name, mins]) => (
                  <li key={name}>
                    <span className="scorer-name" title={name}>
                      {name}
                    </span>
                    {mins.some(Boolean) && <small className="scorer-mins">{mins.filter(Boolean).join(', ')}</small>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="detail-date">
            {scheduled ? (
              <Countdown kickoff={match.kickoff} />
            ) : (
              <time dateTime={match.kickoff}>
                {dateLabel(match.kickoff)}
                {showKickoff ? '' : ` · ${timeLabel(match.kickoff)}`}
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
        <MatchCentreView
          key={match.id}
          match={match}
          summary={summary}
          memory={memory}
          temperatureUnit={settings.temperatureUnit ?? 'celsius'}
          heroShowsScorers={hasHeroScorers}
          onSectionChange={(next) => {
            if (next === section) return;
            suppressScrollSave.current = true;
            if (body.current) {
              memory.scroll[section] = body.current.scrollTop;
              const nextSaved = memory.scroll[next] ?? 0;
              const heroHeight = heroScrollHeight();
              if (nextSaved === 0 && collapsed && heroHeight > 1) {
                memory.scroll[next] = heroHeight;
              } else if (
                memory.scroll[next] === undefined &&
                next === 'Lineups' &&
                (summary.data?.players.length ?? 0) > 0 &&
                window.innerHeight <= 540
              ) {
                memory.scroll[next] = heroHeight;
              }
            }
            setSection(next);
          }}
        />
      </div>
    </>
  );
}

function FollowTeam({
  team,
  settings,
  save,
}: {
  team: Team;
  settings: Settings;
  save: ReturnType<typeof useApp.getState>['save'];
}) {
  const following = settings.favorites.includes(team.id);
  return (
    <button
      type="button"
      className="icon-button follow-team"
      aria-pressed={following}
      aria-label={`${following ? 'Unfollow' : 'Follow'} ${team.name}`}
      title={following ? `Following ${team.name} · click to unfollow` : `Follow ${team.name}`}
      onClick={() => {
        const favorites = following
          ? settings.favorites.filter((id) => id !== team.id)
          : [...settings.favorites, team.id];
        const favoriteClubs = { ...(settings.favoriteClubs ?? {}) };
        if (following) delete favoriteClubs[team.id];
        else favoriteClubs[team.id] = team;
        void save({ favorites, favoriteClubs });
      }}
    >
      <Star size={14} aria-hidden="true" fill={following ? 'currentColor' : 'none'} />
    </button>
  );
}
