import ArrowDown from 'lucide-react/icons/arrow-down';
import ArrowLeftRight from 'lucide-react/icons/arrow-left-right';
import ArrowUp from 'lucide-react/icons/arrow-up';
import ChevronRight from 'lucide-react/icons/chevron-right';
import MonitorPlay from 'lucide-react/icons/monitor-play';
import OctagonAlert from 'lucide-react/icons/octagon-alert';
import OctagonX from 'lucide-react/icons/octagon-x';
import { Fragment } from 'react';
import type { Match, Team } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import {
  eventLabel,
  eventTeamId,
  formatVarDetail,
  goalAssist,
  isCard,
  isGoal,
  isIncident,
  isMatchGoal,
  isSecondYellowEvent,
  isSubstitution,
  isVarReview,
  varLabel,
} from './matchEventKinds';
import { formatMinute } from '../presentation';
import { teamCode } from '../teams';
import { FootballIcon } from './MatchEvents';
import { EventRow } from './WidgetUi';

type Event = MatchSummary['events'][number];

const minuteTotal = (minute: string) => {
  const trimmed = minute.trim();
  if (/^ft$/i.test(trimmed)) return Number.POSITIVE_INFINITY;
  if (/^before$/i.test(trimmed)) return -1;
  const match = /^(\d+)(?:\s*[′']?\s*\+\s*(\d+))?/.exec(trimmed);
  if (!match) return null;
  const total = Number(match[1]) + Number(match[2] ?? 0);
  return Number.isFinite(total) ? total : null;
};

const safeSeconds = (event: Event) => (Number.isFinite(event.seconds) ? event.seconds : 0);

const chronological = (events: Event[]) =>
  [...events].sort(
    (a, b) =>
      a.period - b.period ||
      (minuteTotal(a.minute) ?? safeSeconds(a) / 60) - (minuteTotal(b.minute) ?? safeSeconds(b) / 60) ||
      safeSeconds(a) - safeSeconds(b),
  );

const GENERIC_CARD_REASON =
  /^(?:for\s+)?(?:a\s+)?(?:bad foul|foul|yellow card|red card|second yellow(?: card)?|booking|caution)$/i;

const informativeCardReason = (reason?: string | null) => {
  const trimmed = reason?.trim().replace(/[.\s]+$/, '') ?? '';
  return trimmed && !GENERIC_CARD_REASON.test(trimmed) ? trimmed : null;
};

const teamFor = (event: Event, match: Match) => {
  const teamId = eventTeamId(event, match.home, match.away);
  if (teamId === match.home.id) return { team: match.home, side: 'home' as const };
  if (teamId === match.away.id) return { team: match.away, side: 'away' as const };
  return { team: null, side: 'neutral' as const };
};

function TeamTag({ team, side, title }: { team: Team | null; side: 'home' | 'away' | 'neutral'; title?: string }) {
  if (!team) return <span className="ov-event-team event-row__team is-neutral" aria-hidden="true" />;
  return (
    <span className={`ov-event-team event-row__team is-${side}`} title={title ?? team.name}>
      <span className="sr-only">{team.name}</span>
      <span aria-hidden="true">{teamCode(team)}</span>
    </span>
  );
}

function OverviewEventIcon({ kind, secondYellow = false }: { kind: string; secondYellow?: boolean }) {
  if (secondYellow)
    return (
      <span className="card-second-yellow" aria-hidden="true">
        <i className="match-card-icon card-yellow is-pair" />
        <i className="match-card-icon card-red is-pair" />
      </span>
    );
  if (isGoal(kind)) return <FootballIcon size={14} ownGoal={kind === 'own-goal'} />;
  if (isCard(kind))
    return <i className={'match-card-icon ' + (/red|second-yellow/i.test(kind) ? 'card-red' : 'card-yellow')} />;
  if (isSubstitution(kind)) return <ArrowLeftRight size={14} aria-hidden="true" />;
  if (isVarReview(kind)) return <MonitorPlay size={14} aria-hidden="true" />;
  if (/^penalty-(?:--)?(?:missed|saved)$/i.test(kind)) return <OctagonX size={14} aria-hidden="true" />;
  return <OctagonAlert size={14} aria-hidden="true" />;
}

const eventMinute = (event: Event) =>
  event.period === 0 ? '—' : formatMinute(event.minute) || (event.kind === 'kickoff' ? "0'" : '—');

function IncidentRow({ match, event, score }: { match: Match; event: Event; score?: string }) {
  const { team, side } = teamFor(event, match);
  const names = event.participants ?? [];
  const assist = goalAssist(event);
  const minute = eventMinute(event);
  const varRow = isVarReview(event.kind);
  const secondYellow = isSecondYellowEvent(event);
  const action = varRow
    ? varLabel(event.kind, event.text)
    : secondYellow
      ? 'Second yellow card'
      : eventLabel(event.kind);
  const primary = varRow ? action : names[0] || action;
  const details: string[] = [];
  if (event.kind === 'own-goal' && names.length > 0) details.push(team ? `Own goal for ${team.name}` : 'Own goal');
  if (assist) details.push(`Assist: ${assist}`);
  if (isCard(event.kind)) {
    const reason = informativeCardReason(event.reason);
    if (secondYellow) details.push(reason ? `Second yellow card · ${reason}` : 'Second yellow card');
    else if (reason) details.push(reason);
  }
  if (varRow) {
    if (names.length > 0) details.push(names.join(', '));
    const formattedVar = formatVarDetail(event.text);
    const conciseVar = formattedVar?.replace(/\s+following VAR review\.?$/i, '').replace(/[.!]+$/, '');
    if (action === 'VAR review' && conciseVar && (names.length === 0 || conciseVar.length <= 90)) {
      if (!names.length && event.text.length <= 90 && conciseVar === event.text.trim().replace(/[.!]+$/, '')) {
        details.push(event.text);
      } else if (conciseVar.toLowerCase() !== 'var review') {
        details.push(conciseVar);
      }
    } else if (!names.length && event.text.length <= 90) {
      details.push(event.text);
    }
  }
  if (!isGoal(event.kind) && !isCard(event.kind) && !varRow) details.push(action);
  const kindClass = secondYellow
    ? 'red is-second-yellow'
    : isCard(event.kind) && /red/i.test(event.kind)
      ? 'red'
      : isCard(event.kind)
        ? 'yellow is-compact-event'
        : event.kind === 'own-goal'
          ? 'own-goal'
          : isGoal(event.kind)
            ? 'goal'
            : 'major';
  const ownGoalPlayerTeam =
    event.kind === 'own-goal' && team
      ? side === 'home'
        ? { team: match.away, side: 'away' as const }
        : { team: match.home, side: 'home' as const }
      : null;
  const tagTeam = ownGoalPlayerTeam?.team ?? team;
  const tagSide = ownGoalPlayerTeam?.side ?? side;
  const tagTitle =
    ownGoalPlayerTeam && team ? `${ownGoalPlayerTeam.team.name} player · own goal for ${team.name}` : undefined;
  return (
    <EventRow
      density="overview"
      side={side}
      className={`ov-timeline-event is-incident is-${side} ${kindClass}`}
      title={event.text}
      aria-label={`${minute} ${team?.name ?? 'Match'}: ${action}, ${primary}${score ? `, score now ${score}` : ''}${assist ? `, assisted by ${assist}` : ''}${event.benchDismissal ? ', sent off after substitution' : ''}`}
    >
      <time className="event-row__minute">{minute}</time>
      <span
        className="ov-event-icon event-row__icon"
        role="img"
        aria-label={secondYellow ? 'Second yellow card' : eventLabel(event.kind)}
      >
        <OverviewEventIcon kind={event.kind} secondYellow={secondYellow} />
      </span>
      <div className="ov-event-copy event-row__body">
        <div className="ov-event-primary">
          <strong>{primary}</strong>
          {event.benchDismissal && <span className="ov-bench-tag">After substitution</span>}
          {/penalty.*scored/i.test(event.kind) && <small className="ov-event-tag">(pen)</small>}
        </div>
        {!!details.length && <small className="ov-event-detail">{details.filter(Boolean).join(' · ')}</small>}
      </div>
      {score && <b className="score-chip event-row__chip">{score}</b>}
      <TeamTag team={tagTeam} side={tagSide} title={tagTitle} />
    </EventRow>
  );
}

function SubstitutionRow({ match, events }: { match: Match; events: Event[] }) {
  const labelFor = (event: Event) => {
    const names = event.participants ?? [];
    const playerIn = names[0] || 'Player not provided';
    const playerOut = names[1] || 'replacement not provided';
    return `${playerIn} replaces ${playerOut}${event.reason ? ` (${event.reason})` : ''}`;
  };
  const homeCount = events.filter((event) => teamFor(event, match).side === 'home').length;
  const awayCount = events.filter((event) => teamFor(event, match).side === 'away').length;
  const teamCounts = [
    ...(homeCount > 0 ? [{ team: match.home, side: 'home' as const, count: homeCount }] : []),
    ...(awayCount > 0 ? [{ team: match.away, side: 'away' as const, count: awayCount }] : []),
  ];
  const aria = `Substitutions: ${events.map((event) => `${eventMinute(event)} ${labelFor(event)}`).join('; ')}`;
  return (
    <li className="moment-subs" aria-label={aria}>
      <details className="ov-substitution-detail">
        <summary>
          <ChevronRight className="disclosure-chevron" size={14} aria-hidden="true" />
          <span>Substitutions</span>
          <span className="ov-substitution-teams">
            {teamCounts.length > 0 ? (
              teamCounts.map(({ team, side, count }, index) => (
                <Fragment key={team.id}>
                  {index > 0 && <span aria-hidden="true">·</span>}
                  <span className={`is-${side}`} title={`${team.name}: ${count}`}>
                    {teamCode(team)} <b>{count}</b>
                  </span>
                </Fragment>
              ))
            ) : (
              <b>{events.length}</b>
            )}
          </span>
        </summary>
        <ul>
          {events.map((event) => {
            const { team, side } = teamFor(event, match);
            const names = event.participants ?? [];
            return (
              <EventRow
                density="overview"
                side={side}
                className="ov-substitution-row"
                key={event.id}
                title={event.text}
              >
                <time className="event-row__minute">{eventMinute(event)}</time>
                <span className="ov-substitution-names event-row__body">
                  <strong>
                    <ArrowUp size={12} aria-hidden="true" /> {names[0] || 'Player not provided'}
                  </strong>
                  <small>
                    <ArrowDown size={12} aria-hidden="true" /> Replaces {names[1] || 'replacement not provided'}
                    {event.reason ? ` · ${event.reason}` : ''}
                  </small>
                </span>
                <TeamTag team={team} side={side} />
              </EventRow>
            );
          })}
        </ul>
      </details>
    </li>
  );
}

export function OverviewSubstitutions({ match, events }: { match: Match; events: MatchSummary['events'] }) {
  const substitutions = chronological(events.filter((event) => isSubstitution(event.kind)));
  if (!substitutions.length) return null;
  return (
    <ol className="ov-substitutions-list match-events" aria-label="Substitutions">
      <SubstitutionRow match={match} events={substitutions} />
    </ol>
  );
}

export function MatchOverviewTimeline({
  match,
  events,
  includeSubstitutions = true,
}: {
  match: Match;
  events: MatchSummary['events'];
  includeSubstitutions?: boolean;
}) {
  const ordered = chronological(events.filter((event) => isIncident(event.kind)));
  if (!ordered.length) return null;
  const substitutions = includeSubstitutions ? ordered.filter((event) => isSubstitution(event.kind)) : [];
  const incidents = ordered.filter((event) => !isSubstitution(event.kind));
  if (!incidents.length && !substitutions.length) return null;
  const goals = chronological(events.filter(isMatchGoal));
  const complete =
    !match.scoreStale &&
    match.homeScore != null &&
    match.awayScore != null &&
    goals.filter((event) => event.teamId === match.home.id).length === match.homeScore &&
    goals.filter((event) => event.teamId === match.away.id).length === match.awayScore;
  const scores = new Map<string, string>();
  let home = 0;
  let away = 0;
  if (complete) {
    for (const goal of goals) {
      if (goal.teamId === match.home.id) home++;
      else if (goal.teamId === match.away.id) away++;
      scores.set(goal.id, `${home}–${away}`);
    }
  }
  const reachedHalftime =
    match.status === 'halftime' || match.status === 'fulltime' || events.some((event) => event.period >= 2);
  const reachedExtraTime = events.some((event) => event.period >= 3);
  const scoreThrough = (throughPeriod: number) =>
    complete
      ? `${goals.filter((event) => event.period <= throughPeriod && event.teamId === match.home.id).length}–${goals.filter((event) => event.period <= throughPeriod && event.teamId === match.away.id).length}`
      : null;
  const halftimeScore = scoreThrough(1);
  const regularTimeScore = reachedExtraTime ? scoreThrough(2) : null;
  const phaseRow = (label: string, ariaName: string, phaseScore: string | null) => (
    <li className="ov-timeline-phase" aria-label={phaseScore ? `${ariaName}, score ${phaseScore}` : ariaName}>
      <span className="ov-phase-pill">
        <span>{label}</span>
        {phaseScore && <strong>{phaseScore}</strong>}
      </span>
    </li>
  );
  let halftimeShown = false;
  let extraTimeShown = false;
  const halftime = phaseRow('HT', 'Half-time', halftimeScore);
  const extraTime = phaseRow('ET', 'Extra time', regularTimeScore);
  const showHalftimeBefore = (period: number) => reachedHalftime && !halftimeShown && period >= 2;
  const showExtraTimeBefore = (period: number) => reachedExtraTime && !extraTimeShown && period >= 3;
  return (
    <ol className="overview-timeline match-events" aria-label="Goals, bookings and substitutions">
      {incidents.map((event) => {
        const htMarker = showHalftimeBefore(event.period) ? halftime : null;
        if (htMarker) halftimeShown = true;
        const etMarker = showExtraTimeBefore(event.period) ? extraTime : null;
        if (etMarker) extraTimeShown = true;
        return (
          <Fragment key={event.id}>
            {htMarker}
            {etMarker}
            <IncidentRow match={match} event={event} score={scores.get(event.id)} />
          </Fragment>
        );
      })}
      {reachedHalftime && !halftimeShown && match.status === 'halftime' && halftime}
      {reachedExtraTime && !extraTimeShown && extraTime}
      {!!substitutions.length && <SubstitutionRow match={match} events={substitutions} />}
    </ol>
  );
}
