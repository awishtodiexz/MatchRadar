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
import Info from 'lucide-react/icons/info';
import ChevronRight from 'lucide-react/icons/chevron-right';
import { useId, useState, type ReactNode } from 'react';
import type { Match, TemperatureUnit } from '../types';
import type { MatchScorer, MatchSummary } from '../useMatchSummary';
import { MatchOverviewTimeline, OverviewSubstitutions } from './MatchOverviewTimeline';
import { MatchMomentum } from './MatchMomentum';
import { MatchPreview } from './MatchPreview';
import { OverviewCard } from './OverviewCard';
import { Badge } from './WidgetUi';
import { ComparisonBar } from './ComparisonBar';
import { compareStatValues, statPolarity } from '../statComparison';
import { formatStatisticValue, METRIC_HINTS } from './MatchStats';
import { minuteSeconds } from './MatchEvents';
import { isGoal, isIncident, isMatchGoal, isSubstitution } from './matchEventKinds';
import { closedNote, formatMinute, formatTemperature, isForfeit, unannouncedLineupNote } from '../presentation';
import { teamCode } from '../teams';
import './MatchOverview.css';

const PLACEHOLDER_CITIES = new Set(['tbd', 'tbc', 'unknown', 'n/a', 'none', '-', '—']);

function venueCityFor(venue: string | null | undefined, rawCity: string | null | undefined): string | null {
  const normalizedVenue = venue
    ?.trim()
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'");
  if (normalizedVenue === "stade de l'aube") return 'Troyes';
  const trimmed = rawCity?.trim() || '';
  if (!trimmed || PLACEHOLDER_CITIES.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

const foldScorerName = (name: string) =>
  name
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ø/g, 'o')
    .replace(/\s+/g, ' ')
    .trim();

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

const HEADLINE_STATS: Array<{ key: string; label: string }> = [
  { key: 'expectedGoals', label: 'Expected goals (xG)' },
  { key: 'possessionPct', label: 'Possession' },
  { key: 'totalShots', label: 'Shots' },
  { key: 'shotsOnTarget', label: 'On target' },
];
const MIN_LIVE_STORY_XG = 0.5;
const numericStatistic = (name: string, stat?: MatchSummary['statistics'][number]) => {
  if (!stat) return null;
  const cleaned = stat.value.trim().replace(/[,\s%]/g, '');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const value = Number.parseFloat(cleaned);
  return name !== 'possessionPct' && name.endsWith('Pct') && !stat.value.includes('%') && value > 0 && value <= 1
    ? value * 100
    : value;
};

export function MatchOverview({
  match,
  data,
  temperatureUnit = 'celsius',
  heroShowsScorers = false,
  hideLineupTimingNote = false,
  onOpenLineups,
  onOpenStats,
}: {
  match: Match;
  data: MatchSummary | null;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
  hideLineupTimingNote?: boolean;
  onOpenLineups?: () => void;
  onOpenStats?: () => void;
}) {
  const overviewId = useId();
  const [openHint, setOpenHint] = useState<string | null>(null);
  const scorers = goalScorers(data);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const isLiveMatch = playing && match.status !== 'fulltime';
  const hasGoals = scorers.length > 0 || (match.homeScore ?? 0) + (match.awayScore ?? 0) > 0;
  const scoresKnown = match.homeScore != null && match.awayScore != null;
  const incidents = (data?.events ?? []).filter((event) => isIncident(event.kind));
  const keyIncidents = incidents.filter((event) => !isSubstitution(event.kind));
  const substitutionEvents = incidents.filter((event) => isSubstitution(event.kind));

  const miniStats = playing
    ? HEADLINE_STATS.flatMap(({ key, label }) => {
        const home = data?.statistics.find((s) => s.name === key && s.teamId === match.home.id);
        const away = data?.statistics.find((s) => s.name === key && s.teamId === match.away.id);
        return home || away ? [{ key, label, home, away }] : [];
      }).slice(0, 4)
    : [];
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
    const dominated = xgLeaderSide !== null && (xgGap >= 1.0 || (leaderXg >= 1.0 && trailerXg <= leaderXg * 0.25));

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
    const notableFinishing = scoresKnown && Math.abs(finishingDelta) >= 0.5;
    const goalWord = (n: number) => (n === 1 ? 'goal' : 'goals');

    if (xgLeaderSide !== null) {
      const chanceVerb = dominated ? 'dominated the chances' : 'had the better chances';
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
      return `${leaderTeam.name} ${chanceVerb} (${leaderXg.toFixed(2)} to ${trailerXg.toFixed(2)} xG), with both sides finishing close to their xG.`;
    }

    if (!scoresKnown) {
      return `Both teams had similar chances (${homeXg.toFixed(2)} to ${awayXg.toFixed(2)} xG).`;
    }
    if (notableFinishing) {
      if (finishingDelta <= -0.5 && finishingGoals === 0) {
        return `Chances were even, but ${finishingTeam.name} failed to convert ${finishingXg.toFixed(2)} xG.`;
      }
      return `Chances were even, with ${finishingTeam.name} scoring ${finishingGoals} ${goalWord(finishingGoals)} from ${finishingXg.toFixed(2)} xG.`;
    }
    return `Both teams had similar chances (${homeXg.toFixed(2)} to ${awayXg.toFixed(2)} xG) and finished close to their xG.`;
  })();

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const competition = text(match.competition);
  const matchweek = data?.matchweek;
  const season = text(data?.seasonName)
    .match(/\b(\d{4}[-–/]\d{2,4})\b/)?.[1]
    ?.replace(/[-/]/g, '–');
  const competitionSub =
    typeof matchweek === 'number' && Number.isInteger(matchweek) && matchweek >= 1
      ? `Matchweek ${matchweek}`
      : season
        ? `Season ${season}`
        : text(match.leg);
  const broadcasts = (() => {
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
  })();
  const tempDisplay =
    typeof data?.weather?.temperatureF === 'number' && Number.isFinite(data.weather.temperatureF)
      ? formatTemperature(data.weather.temperatureF, temperatureUnit)
      : null;
  const condition = text(data?.weather?.condition);
  const weatherRules: Array<[RegExp, ReactNode]> = [
    [/storm|thunder/i, <CloudLightning size={14} />],
    [/snow|sleet/i, <CloudSnow size={14} />],
    [/rain|shower|drizzle/i, <CloudRain size={14} />],
    [/fog|mist|haze/i, <CloudFog size={14} />],
    [/cloud|overcast/i, <Cloud size={14} />],
    [/sun|clear/i, <Sun size={14} />],
  ];
  const weatherIcon = weatherRules.find(([pattern]) => pattern.test(condition))?.[1] ?? <Thermometer size={14} />;
  const referee = text(data?.referee);
  const facts = [
    competition && {
      key: 'competition',
      icon: <Trophy size={14} />,
      label: 'Competition',
      value: competition,
      sub: competitionSub || undefined,
    },
    data?.venue && {
      key: 'venue',
      icon: <MapPin size={14} />,
      label: 'Stadium',
      value: data.venue,
      sub: [venueCityFor(data.venue, data.venueCity), data.capacity && `Capacity ${data.capacity.toLocaleString()}`]
        .filter(Boolean)
        .join(' · '),
    },
    !!broadcasts.length && {
      key: 'broadcast',
      icon: <Tv size={14} />,
      label: 'Broadcast (US)',
      value: broadcasts.slice(0, 3).join(' · '),
      sub: broadcasts.length > 3 ? `+${broadcasts.length - 3} more` : undefined,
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
      Number.isFinite(data.attendance) && {
        key: 'attendance',
        icon: <Users size={14} />,
        label: 'Attendance',
        value: data.attendance.toLocaleString(),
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
  const relevantStandings = (data?.standings ?? [])
    .filter(
      (row) =>
        (row.teamId === match.home.id || row.teamId === match.away.id) &&
        Number.isInteger(row.rank) &&
        row.rank >= 1 &&
        Number.isInteger(row.points),
    )
    .sort((a, b) => a.rank - b.rank);
  const homeFormation = data?.formations?.[match.home.id];
  const awayFormation = data?.formations?.[match.away.id];

  const statsSection = !!miniStats.length && (
    <OverviewCard
      title="Match stats"
      note={
        onOpenStats ? (
          <button type="button" className="text-button ov-stats-link" onClick={onOpenStats}>
            All stats
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        ) : undefined
      }
      label="Key stats snapshot"
      className="ov-stats"
    >
      {xgStory && <p className="overview-story">{xgStory}</p>}
      <div className="ov-stats-teams" aria-hidden="true">
        <span>
          <Badge team={match.home} fallback={false} />
          {teamCode(match.home)}
        </span>
        <span>
          {teamCode(match.away)}
          <Badge team={match.away} fallback={false} />
        </span>
      </div>
      <div className="mini-stats">
        {miniStats.map(({ key, label, home, away }) => {
          const homeValue = numericStatistic(key, home);
          const awayValue = numericStatistic(key, away);
          const polarity = statPolarity(key);
          const pct = key.endsWith('Pct') || !!home?.value.includes('%') || !!away?.value.includes('%');
          const comparison = compareStatValues(homeValue, awayValue, polarity, { isPercentage: pct });
          const homeLeads = comparison.winner === 'home';
          const awayLeads = comparison.winner === 'away';
          const hint = METRIC_HINTS[key];
          return (
            <div className="mini-stat-row" key={key}>
              <strong className={'is-home' + (homeLeads ? ' is-leading' : '') + (home ? '' : ' is-missing')}>
                <span className="sr-only">{match.home.name}</span>
                {formatStatisticValue(key, home, away)}
              </strong>
              <span className="mini-stat-label">
                <span>{label}</span>
                {hint && (
                  <button
                    type="button"
                    className="stat-info"
                    aria-label={`Explain ${label}`}
                    aria-expanded={openHint === key}
                    aria-controls={`${overviewId}-${key}-explanation`}
                    onClick={() => setOpenHint((current) => (current === key ? null : key))}
                  >
                    <Info size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
              <strong className={'is-away' + (awayLeads ? ' is-leading' : '') + (away ? '' : ' is-missing')}>
                <span className="sr-only">{match.away.name}</span>
                {formatStatisticValue(key, away, home)}
              </strong>
              {comparison.comparable &&
                homeValue !== null &&
                awayValue !== null &&
                homeValue >= 0 &&
                awayValue >= 0 && (
                  <ComparisonBar
                    home={homeValue}
                    away={awayValue}
                    winner={comparison.winner}
                    isPercentage={pct}
                    className="mini-stat-bars"
                  />
                )}
              {hint && openHint === key && (
                <p className="stat-explanation" role="note" id={`${overviewId}-${key}-explanation`}>
                  {hint}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </OverviewCard>
  );

  const keyMomentsSection = (
    <>
      {!!keyIncidents.length && (
        <OverviewCard title="Key moments" label="Key moments" className="ov-moments">
          <MatchOverviewTimeline match={match} events={data?.events ?? []} includeSubstitutions={false} />
        </OverviewCard>
      )}
      {playing && hasGoals && !heroShowsScorers && !incidents.some((event) => isGoal(event.kind)) && (
        <OverviewCard title="Goals" label="Goals">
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
      <OverviewSubstitutions match={match} events={data?.events ?? []} />
    </section>
  );

  const momentumSection = playing && ((data?.events.length ?? 0) > 0 || (data && !data.error)) && (
    <MatchMomentum match={match} events={data?.events ?? []} territory={data?.territory?.minutes} />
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

  const confirmedLineupsSection = match.status === 'scheduled' && lineupsPublished && (
    <OverviewCard
      title="Confirmed lineups"
      note={
        homeFormation || awayFormation
          ? [
              homeFormation && `${teamCode(match.home)} ${homeFormation}`,
              awayFormation && `${teamCode(match.away)} ${awayFormation}`,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Team sheets published'
      }
      label="Confirmed lineups"
      className="ov-lineups-ready"
    >
      <div className="ov-lineups-summary">
        <span>Starting XIs are confirmed for this match.</span>
        {onOpenLineups && (
          <button type="button" className="text-button ov-lineups-link" onClick={onOpenLineups}>
            View lineups
            <ChevronRight size={13} aria-hidden="true" />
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
        {confirmedLineupsSection}
      </article>
    );
  }

  if (isLiveMatch) {
    return (
      <article className="overview-report is-live" aria-label="Match overview">
        {momentumSection}
        {keyMomentsSection}
        {statsSection}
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
      {statsSection}
      {substitutionsSection}
      {matchInfoSection}
      <MatchPreview match={match} data={data} />
    </article>
  );
}
