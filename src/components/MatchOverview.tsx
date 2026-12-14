import MapPin from 'lucide-react/icons/map-pin';
import Users from 'lucide-react/icons/users';
import Flag from 'lucide-react/icons/flag';
import Clock from 'lucide-react/icons/clock';
import Trophy from 'lucide-react/icons/trophy';
import Tv from 'lucide-react/icons/tv';
import Thermometer from 'lucide-react/icons/thermometer';
import Sun from 'lucide-react/icons/sun';
import Cloud from 'lucide-react/icons/cloud';
import CloudRain from 'lucide-react/icons/cloud-rain';
import CloudSnow from 'lucide-react/icons/cloud-snow';
import CloudLightning from 'lucide-react/icons/cloud-lightning';
import CloudFog from 'lucide-react/icons/cloud-fog';
import ChevronRight from 'lucide-react/icons/chevron-right';
import { memo, useMemo, type ReactNode } from 'react';
import type { Match, TemperatureUnit } from '../types';
import type { MatchScorer, MatchSummary } from '../useMatchSummary';
import { MatchOverviewTimeline, OverviewSubstitutions } from './MatchOverviewTimeline';
import { MatchMomentum } from './MatchMomentum';
import { MatchPreview } from './MatchPreview';
import { OverviewCard } from './OverviewCard';
import { Badge } from './WidgetUi';
import { minuteSeconds } from './MatchEvents';
import { buildLiveInsights } from './liveInsights';
import { buildMomentum } from './momentumModel';
import { isGoal, isIncident, isMatchGoal, isSubstitution } from './matchEventKinds';
import { closedNote, formatMinute, formatTemperature, isForfeit, unannouncedLineupNote } from '../presentation';
import { searchText, teamCode } from '../teams';
import './MatchOverview.css';

const PLACEHOLDER_CITIES = new Set(['tbd', 'tbc', 'unknown', 'n/a', 'none', '-', '—']);

function cleanFactText(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed && !PLACEHOLDER_CITIES.has(trimmed.toLowerCase()) ? trimmed : '';
}

function venueCityFor(venue: string | null | undefined, rawCity: string | null | undefined): string | null {
  const normalizedVenue = venue
    ?.trim()
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'");
  if (normalizedVenue === "stade de l'aube") return 'Troyes';
  const city = cleanFactText(rawCity);
  if (!city) return null;
  if (venue && city.toLowerCase() === venue.trim().toLowerCase()) return null;
  return city;
}

const foldScorerName = searchText;

export function goalScorers(data: MatchSummary | null): MatchScorer[] {
  const goals = data?.events.filter((event) => isMatchGoal(event)) ?? [];
  const fallback = goals.flatMap((event) =>
    event.teamId && event.participants?.[0]
      ? [
          {
            teamId: event.teamId,
            teamName: '',
            name: event.participants[0],
            minute: event.minute,
            ownGoal: event.kind === 'own-goal',
            penalty: /^penalty/.test(event.kind),
          },
        ]
      : [],
  );
  const canonicalNames = new Map<string, string>();
  const unique = new Map<string, MatchScorer>();
  for (const scorer of [...(data?.scorers ?? []), ...fallback]) {
    const folded = foldScorerName(scorer.name);
    const playerKey = `${scorer.teamId}:${folded}`;
    const prevName = canonicalNames.get(playerKey);
    const preferredName =
      !prevName || (/[^\u0020-\u007e]/.test(scorer.name) && !/[^\u0020-\u007e]/.test(prevName))
        ? scorer.name
        : prevName;
    canonicalNames.set(playerKey, preferredName);
    const key = `${playerKey}:${scorer.minute.replace(/[′']/g, '').trim()}`;
    if (!unique.has(key)) unique.set(key, scorer);
  }
  return [...unique.values()]
    .map((scorer) => ({
      ...scorer,
      name: canonicalNames.get(`${scorer.teamId}:${foldScorerName(scorer.name)}`) ?? scorer.name,
    }))
    .sort((a, b) => {
      const minuteOrder =
        (minuteSeconds(a.minute) ?? Number.POSITIVE_INFINITY) - (minuteSeconds(b.minute) ?? Number.POSITIVE_INFINITY);
      return (
        minuteOrder ||
        a.name.localeCompare(b.name) ||
        a.teamId.localeCompare(b.teamId) ||
        a.minute.localeCompare(b.minute)
      );
    });
}

const BROADCAST_NAMES: Record<string, string> = {
  'usa net': 'USA Network',
  tele: 'Telemundo',
  'nbc uni': 'NBC Universo',
  'cbs gol': 'CBS Sports Golazo',
  paramount: 'Paramount+',
  peacock: 'Peacock',
};
const formatBroadcastName = (raw: string) => BROADCAST_NAMES[raw.trim().toLowerCase()] ?? raw.trim();

const MIN_LIVE_STORY_XG = 0.5;
const EMPTY_EVENTS: MatchSummary['events'] = [];

export const MatchOverview = memo(function MatchOverview({
  match,
  data,
  temperatureUnit = 'celsius',
  heroShowsScorers = false,
  hideLineupTimingNote = false,
  onOpenLineups,
}: {
  match: Match;
  data: MatchSummary | null;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
  hideLineupTimingNote?: boolean;
  onOpenLineups?: () => void;
}) {
  const scorers = useMemo(() => goalScorers(data), [data]);
  const events = useMemo(() => data?.events ?? EMPTY_EVENTS, [data]);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const isLiveMatch = playing && match.status !== 'fulltime';
  const hasGoals = scorers.length > 0 || (match.homeScore ?? 0) + (match.awayScore ?? 0) > 0;
  const scoresKnown = match.homeScore != null && match.awayScore != null;
  const periods = useMemo(
    () => buildMomentum(match, events, data?.territory?.minutes ?? []),
    [match, events, data?.territory?.minutes],
  );
  const rawLiveInsights = useMemo(() => buildLiveInsights(match, data, periods), [match, data, periods]);
  const liveInsights = useMemo(
    () => (isLiveMatch ? rawLiveInsights : rawLiveInsights.filter((insight) => insight.category !== 'xg')),
    [isLiveMatch, rawLiveInsights],
  );
  const hasXgInsight = isLiveMatch && liveInsights.some((insight) => insight.category === 'xg');
  const incidents = useMemo(() => events.filter((event) => isIncident(event.kind)), [events]);
  const keyIncidents = useMemo(() => incidents.filter((event) => !isSubstitution(event.kind)), [incidents]);
  const substitutionEvents = useMemo(() => incidents.filter((event) => isSubstitution(event.kind)), [incidents]);

  const statNumber = (key: string, teamId: string) =>
    Number.parseFloat(data?.statistics.find((stat) => stat.name === key && stat.teamId === teamId)?.value ?? '');
  const homeXg = statNumber('expectedGoals', match.home.id);
  const awayXg = statNumber('expectedGoals', match.away.id);
  const ownGoalsFor = (teamId: string) => scorers.filter((scorer) => scorer.ownGoal && scorer.teamId === teamId).length;
  const homeFinished = Math.max(0, (match.homeScore ?? 0) - ownGoalsFor(match.home.id));
  const awayFinished = Math.max(0, (match.awayScore ?? 0) - ownGoalsFor(match.away.id));
  const xgStory = (() => {
    if (!playing || !Number.isFinite(homeXg) || !Number.isFinite(awayXg)) return null;
    if (homeXg + awayXg <= 0) return null;
    if (match.status !== 'fulltime' && homeXg + awayXg < MIN_LIVE_STORY_XG) return null;
    const xgGap = Math.abs(homeXg - awayXg);
    const xgLeaderSide = xgGap >= 0.3 ? (homeXg > awayXg ? 'home' : 'away') : null;
    const leaderTeam = xgLeaderSide === 'home' ? match.home : match.away;
    const leaderXg = xgLeaderSide === 'home' ? homeXg : awayXg;
    const trailerXg = xgLeaderSide === 'home' ? awayXg : homeXg;
    const isLiveStory = match.status !== 'fulltime';
    const trailerTeam = xgLeaderSide === 'home' ? match.away : match.home;
    const volumeSupportsLeader =
      xgLeaderSide !== null &&
      ['totalShots', 'shotsOnTarget', 'bigChanceCreated'].some((key) => {
        const leader = statNumber(key, leaderTeam.id);
        const trailer = statNumber(key, trailerTeam.id);
        return Number.isFinite(leader) && Number.isFinite(trailer) && leader > trailer;
      });
    const meaningfulMargin =
      xgLeaderSide !== null && (xgGap >= 1.5 || (leaderXg >= 1.0 && trailerXg <= leaderXg * 0.25));
    const dominated =
      !isLiveStory && xgLeaderSide !== null && xgGap >= 0.8 && (volumeSupportsLeader || meaningfulMargin);

    // Finishing is evaluated per team by the largest deviation from expected goals
    // so an under-finishing side (e.g. 0 from 1.08 xG) is not hidden behind an
    // on-par opponent (e.g. 2 from 2.03 xG).
    const homeFinishing = homeFinished - homeXg;
    const awayFinishing = awayFinished - awayXg;
    const standOutSide: 'home' | 'away' =
      Math.abs(homeFinishing) > Math.abs(awayFinishing)
        ? 'home'
        : Math.abs(awayFinishing) > Math.abs(homeFinishing)
          ? 'away'
          : homeFinishing >= awayFinishing
            ? 'home'
            : 'away';
    const finishingTeam = standOutSide === 'home' ? match.home : match.away;
    const finishingDelta = standOutSide === 'home' ? homeFinishing : awayFinishing;
    const finishingGoals = standOutSide === 'home' ? homeFinished : awayFinished;
    const finishingXg = standOutSide === 'home' ? homeXg : awayXg;
    const notableFinishing =
      scoresKnown && Math.abs(finishingDelta) >= 0.5 && (finishingDelta < 0 || finishingGoals >= 2);
    const smallSampleFinishing = scoresKnown && finishingDelta >= 0.5 && finishingGoals < 2;
    const goalWord = (n: number) => (n === 1 ? 'goal' : 'goals');

    if (xgLeaderSide !== null) {
      const chanceVerb = isLiveStory
        ? 'has created the better chances so far'
        : dominated
          ? 'dominated the chances'
          : xgGap < 0.65
            ? 'edged the chances'
            : 'had the better chances';
      if (notableFinishing && standOutSide === xgLeaderSide) {
        if (finishingDelta <= -0.5 && finishingGoals === 0) {
          return `${leaderTeam.name} ${chanceVerb} but failed to convert ${leaderXg.toFixed(2)} xG.`;
        }
        if (finishingDelta <= -0.5) {
          return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} xG) but scored only ${finishingGoals}.`;
        }
        return `${leaderTeam.name} ${chanceVerb} and scored ${finishingGoals} ${goalWord(finishingGoals)} from ${leaderXg.toFixed(2)} xG.`;
      }
      if (notableFinishing && standOutSide !== xgLeaderSide) {
        if (finishingDelta <= -0.5 && finishingGoals === 0) {
          return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} xG), while ${finishingTeam.name} failed to convert ${finishingXg.toFixed(2)} xG.`;
        }
        return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} xG), while ${finishingTeam.name} scored ${finishingGoals} ${goalWord(finishingGoals)} from ${finishingXg.toFixed(2)} xG.`;
      }
      if (!scoresKnown) {
        return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} to ${trailerXg.toFixed(2)} xG).`;
      }
      return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} to ${trailerXg.toFixed(2)} xG)${
        smallSampleFinishing ? '.' : ', with both sides finishing close to their xG.'
      }`;
    }

    if (!scoresKnown) {
      return `Both teams had similar chances (${homeXg.toFixed(2)} to ${awayXg.toFixed(2)} xG).`;
    }
    if (isLiveStory) {
      if (notableFinishing && finishingDelta <= -0.5 && finishingGoals === 0) {
        return `Chances have been even so far, but ${finishingTeam.name} have not scored from ${finishingXg.toFixed(2)} xG yet.`;
      }
      if (notableFinishing) {
        return `Chances have been even so far, with ${finishingTeam.name} scoring ${finishingGoals} ${goalWord(finishingGoals)} from ${finishingXg.toFixed(2)} xG.`;
      }
      return `Both teams have had similar chances so far (${homeXg.toFixed(2)} to ${awayXg.toFixed(2)} xG).`;
    }
    if (notableFinishing) {
      if (finishingDelta <= -0.5 && finishingGoals === 0) {
        return `Chances were even, but ${finishingTeam.name} failed to convert ${finishingXg.toFixed(2)} xG.`;
      }
      return `Chances were even, with ${finishingTeam.name} scoring ${finishingGoals} ${goalWord(finishingGoals)} from ${finishingXg.toFixed(2)} xG.`;
    }
    return `Both teams had similar chances (${homeXg.toFixed(2)} to ${awayXg.toFixed(2)} xG)${
      smallSampleFinishing ? '.' : ' and finished close to their xG.'
    }`;
  })();

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const competition = text(match.competition);
  const matchweek = data?.matchweek;
  const season = text(data?.seasonName)
    .match(/\b(\d{4}[-–/]\d{2,4})\b/)?.[1]
    ?.replace(/[-/]/g, '–');
  const competitionSub =
    [
      season && `Season ${season}`,
      typeof matchweek === 'number' && Number.isInteger(matchweek) && matchweek >= 1 ? `Matchweek ${matchweek}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || text(match.leg);
  const broadcasts = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of (data?.broadcasts ?? []).map(text).filter(Boolean).map(formatBroadcastName)) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(name);
      }
    }
    return list;
  }, [data]);
  const tempDisplay =
    typeof data?.weather?.temperatureF === 'number' && Number.isFinite(data.weather.temperatureF)
      ? formatTemperature(data.weather.temperatureF, temperatureUnit)
      : null;
  const condition = cleanFactText(data?.weather?.condition);
  const userRegion = new Intl.DateTimeFormat().resolvedOptions().locale.split('-')[1]?.toUpperCase();
  const isUsLocale = userRegion === 'US';
  const weatherRules: Array<[RegExp, ReactNode]> = [
    [/storm|thunder/i, <CloudLightning size={14} />],
    [/snow|sleet/i, <CloudSnow size={14} />],
    [/rain|shower|drizzle/i, <CloudRain size={14} />],
    [/fog|mist|haze/i, <CloudFog size={14} />],
    [/cloud|overcast/i, <Cloud size={14} />],
    [/sun|clear/i, <Sun size={14} />],
  ];
  const weatherIcon = weatherRules.find(([pattern]) => pattern.test(condition))?.[1] ?? <Thermometer size={14} />;
  const referee = cleanFactText(data?.referee);
  const venue = cleanFactText(data?.venue);
  const facts = [
    competition && {
      key: 'competition',
      icon: <Trophy size={14} />,
      label: 'Competition',
      value: competition,
      sub: competitionSub || undefined,
    },
    venue && {
      key: 'venue',
      icon: <MapPin size={14} />,
      label: 'Stadium',
      value: venue,
      sub: [
        venueCityFor(venue, data?.venueCity),
        data?.capacity && `Capacity ${new Intl.NumberFormat().format(data.capacity)}`,
      ]
        .filter(Boolean)
        .join(' · '),
    },
    !!broadcasts.length && {
      key: 'broadcast',
      icon: <Tv size={14} />,
      label: isUsLocale ? 'Broadcast (US)' : 'Broadcast (US feed)',
      value: broadcasts.slice(0, 3).join(' · '),
      sub:
        [
          !isUsLocale && 'US listings · may differ locally',
          broadcasts.length > 3 ? `+${broadcasts.length - 3} more` : null,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      title: broadcasts.join(' · '),
      clamp: true,
    },
    referee && { key: 'referee', icon: <Flag size={14} />, label: 'Referee', value: referee },
    (tempDisplay !== null || condition) && {
      key: 'weather',
      icon: weatherIcon,
      label: 'Weather',
      value: tempDisplay ?? condition,
      sub: tempDisplay && condition ? condition : undefined,
    },
    data?.attendance != null &&
      Number.isFinite(data.attendance) &&
      data.attendance > 0 && {
        key: 'attendance',
        icon: <Users size={14} />,
        label: 'Attendance',
        value: new Intl.NumberFormat().format(data.attendance),
      },
  ].filter(Boolean) as Array<{
    key: string;
    icon: ReactNode;
    label: string;
    value: string;
    sub?: string;
    title?: string;
    clamp?: boolean;
  }>;
  // A published team sheet fills the Lineups section, so promising that lineups
  // appear about an hour before kick-off is only true while none has arrived.
  const lineupsPublished = (data?.players.length ?? 0) > 0;
  const note =
    match.status === 'scheduled'
      ? lineupsPublished || hideLineupTimingNote
        ? null
        : unannouncedLineupNote(match.kickoff)
      : match.status === 'postponed'
        ? 'This match has been postponed.'
        : match.status === 'cancelled'
          ? closedNote(match)
          : isForfeit(match)
            ? 'Result awarded by forfeit; the match was not played to completion.'
            : match.status === 'unknown'
              ? 'Match status is unavailable. Check back for updates.'
              : null;
  const relevantStandings = useMemo(
    () =>
      (data?.standings ?? [])
        .filter(
          (row) =>
            (row.teamId === match.home.id || row.teamId === match.away.id) &&
            Number.isInteger(row.rank) &&
            row.rank >= 1 &&
            Number.isInteger(row.points),
        )
        .sort((a, b) => a.rank - b.rank),
    [data, match.home.id, match.away.id],
  );
  const homeFormation = data?.formations?.[match.home.id];
  const awayFormation = data?.formations?.[match.away.id];

  const analysis = (
    <>
      {!hasXgInsight && xgStory && <p className="overview-story">{xgStory}</p>}
      {liveInsights.length > 0 && (
        <ul className="live-insights" aria-label="Live insights">
          {liveInsights.map((insight) => (
            <li key={insight.id} className="live-insight">
              <span className="live-insight-text">{insight.text}</span>
              <span className="live-insight-provenance">{insight.provenanceLabel}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  const keyMomentsSection = (
    <>
      {!!keyIncidents.length && (
        <OverviewCard title="Key moments" label="Key moments" className="ov-moments">
          <MatchOverviewTimeline match={match} events={events} includeSubstitutions={false} />
        </OverviewCard>
      )}
      {playing && hasGoals && !heroShowsScorers && !incidents.some((event) => isGoal(event.kind)) && (
        <OverviewCard title="Goals" label="Goals" count={scorers.length || undefined}>
          <div className="overview-scorers" aria-label="Goalscorers">
            {[match.home, match.away].map((team, index) => {
              const grouped = new Map<string, string[]>();
              for (const scorer of scorers.filter((scorer) => scorer.teamId === team.id)) {
                const minutes = grouped.get(scorer.name) ?? [];
                const minute = scorer.minute ? formatMinute(scorer.minute) : 'Time unavailable';
                minutes.push(`${minute}${scorer.penalty ? ' (pen)' : ''}${scorer.ownGoal ? ' (OG)' : ''}`);
                grouped.set(scorer.name, minutes);
              }
              const score = index === 0 ? match.homeScore : match.awayScore;
              return (
                <section key={team.id} aria-label={`${team.name} scorers`}>
                  <span className="overview-team" title={team.name}>
                    {teamCode(team)}
                  </span>
                  {grouped.size ? (
                    <ul>
                      {[...grouped].map(([name, minutes]) => (
                        <li key={name}>
                          <strong>{name}</strong>
                          <span>{minutes.join(', ')}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>{score === 0 ? 'No goals' : 'Scorers unavailable'}</p>
                  )}
                </section>
              );
            })}
          </div>
        </OverviewCard>
      )}
    </>
  );

  const substitutionsSection = !!substitutionEvents.length && (
    <section className="ov-card ov-substitutions" aria-label="Substitutions">
      <OverviewSubstitutions match={match} events={events} />
    </section>
  );

  const momentumSection = playing && ((data?.events.length ?? 0) > 0 || (data && !data.error)) && (
    <MatchMomentum match={match} events={events} periods={periods}>
      {analysis}
    </MatchMomentum>
  );

  const matchInfoSection = (
    <>
      {note && (
        <p className={'ov-hint' + (match.status === 'scheduled' ? '' : ' is-warning')}>
          <Clock size={14} aria-hidden="true" />
          <span>{note}</span>
        </p>
      )}
      <OverviewCard title="Match information" label="Match information" className="match-information">
        {facts.length ? (
          <dl className="facts-grid">
            {facts.map((fact) => (
              <div key={fact.key}>
                <dt>
                  <span className="ov-icon" aria-hidden="true">
                    {fact.icon}
                  </span>
                  {fact.label}
                </dt>
                <dd title={fact.title} className={fact.clamp ? 'ov-clamp' : undefined}>
                  <strong>{fact.value}</strong>
                  {fact.sub && <small>{fact.sub}</small>}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="ov-empty">Venue and officials have not been announced yet.</p>
        )}
      </OverviewCard>
    </>
  );

  const standingsSection = match.status === 'scheduled' && relevantStandings.length > 0 && (
    <OverviewCard title="Standings" note={competition || undefined} label="Relevant standings" className="ov-standings">
      <div className="ov-standings-table" role="table" aria-label="Relevant standings">
        <div className="ov-standings-row is-head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">Club</span>
          <span role="columnheader">P</span>
          <span role="columnheader">Pts</span>
        </div>
        {relevantStandings.map((row, index) => {
          const team = row.teamId === match.home.id ? match.home : match.away;
          const rankGap = index > 0 && row.rank - relevantStandings[index - 1].rank > 1;
          return (
            <div className={'ov-standings-row' + (rankGap ? ' is-rank-gap' : '')} role="row" key={row.teamId}>
              <span role="cell" className="ov-standings-rank">
                {row.rank}
              </span>
              <span role="cell" className="ov-standings-team">
                <Badge team={team} fallback={false} />
                <span>{team.name}</span>
              </span>
              <span role="cell" className="ov-standings-num">
                {row.played ?? '—'}
              </span>
              <strong role="cell" className="ov-standings-pts">
                {row.points}
              </strong>
            </div>
          );
        })}
      </div>
    </OverviewCard>
  );

  const completeLineups = (teamId: string) => {
    const starters = data?.players.filter((player) => player.teamId === teamId && player.starter) ?? [];
    return starters.length === 11 && new Set(starters.map((player) => player.jersey || player.name)).size === 11;
  };
  const lineupsSection = match.status === 'scheduled' && lineupsPublished && (
    <OverviewCard
      title={completeLineups(match.home.id) && completeLineups(match.away.id) ? 'Confirmed lineups' : 'Partial lineups'}
    >
      <div className="ov-lineups-summary">
        <span>
          {[
            homeFormation && `${teamCode(match.home)} ${homeFormation}`,
            awayFormation && `${teamCode(match.away)} ${awayFormation}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {onOpenLineups && (
          <button type="button" className="text-button ov-lineups-link" onClick={onOpenLineups}>
            View lineups
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </OverviewCard>
  );

  if (match.status === 'scheduled') {
    return (
      <article className="overview-report is-upcoming" aria-label="Match overview">
        {matchInfoSection}
        <MatchPreview match={match} data={data} />
        {standingsSection}
        {lineupsSection}
      </article>
    );
  }

  if (isLiveMatch) {
    return (
      <article className="overview-report is-live" aria-label="Match overview">
        {momentumSection}
        {keyMomentsSection}
        {substitutionsSection}
        {matchInfoSection}
        <MatchPreview match={match} data={data} />
      </article>
    );
  }

  return (
    <article className="overview-report is-completed" aria-label="Match overview">
      {keyMomentsSection}
      {momentumSection}
      {substitutionsSection}
      {matchInfoSection}
      <MatchPreview match={match} data={data} />
    </article>
  );
});
