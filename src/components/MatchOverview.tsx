import ChevronRight from 'lucide-react/icons/chevron-right';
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
import { useMemo, type ReactNode } from 'react';
import type { Match, TemperatureUnit } from '../types';
import type { MatchScorer, MatchSummary } from '../useMatchSummary';
import type { MatchSection } from '../matchMemory';
import { MatchEvents } from './MatchEvents';
import { formatStatisticValue } from './MatchStats';
import { eventIconKey, isGoal, isIncident, isMatchGoal, isSubstitution } from './matchEventKinds';
import { closedNote, formatMinute, formatTemperature, isForfeit } from '../presentation';
import { teamCode } from '../teams';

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
  const unique = new Map<string, MatchScorer>();
  for (const scorer of [...(data?.scorers ?? []), ...fallback]) {
    const key = `${scorer.teamId}:${scorer.name}:${scorer.minute.replace(/[′']/g, '')}`;
    if (!unique.has(key)) unique.set(key, scorer);
  }
  return [...unique.values()];
}

export function OverviewCard({
  title,
  note,
  label,
  children,
  className = '',
}: {
  title: ReactNode;
  note?: ReactNode;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'ov-card ' + className} aria-label={label}>
      <header className="ov-card-head">
        <h3>{title}</h3>
        {note && <span className="ov-card-note">{note}</span>}
      </header>
      {children}
    </section>
  );
}

const HEADLINE_STATS: Array<{ key: string; label: string }> = [
  { key: 'expectedGoals', label: 'xG' },
  { key: 'totalShots', label: 'Shots' },
  { key: 'shotsOnTarget', label: 'On target' },
  { key: 'possessionPct', label: 'Possession' },
];
const PRESSURE_WEIGHTS: Record<string, number> = {
  goal: 5,
  'penalty-miss': 4,
  'shot-on': 3,
  woodwork: 3,
  'shot-blocked': 2,
  'shot-off': 1.5,
  corner: 1,
};
const eventMinute = (event: MatchSummary['events'][number]) => {
  if (Number.isFinite(event.seconds)) return event.seconds / 60;
  const matchMinute = /^(\d+)/.exec(event.minute);
  return matchMinute ? Number(matchMinute[1]) : 0;
};

export function MatchOverview({
  match,
  data,
  temperatureUnit = 'celsius',
  heroShowsScorers = false,
  onOpenSection,
}: {
  match: Match;
  data: MatchSummary | null;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
  onOpenSection?: (section: MatchSection) => void;
}) {
  const scorers = goalScorers(data);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const hasGoals = scorers.length > 0 || (match.homeScore ?? 0) + (match.awayScore ?? 0) > 0;
  const scoresKnown = match.homeScore != null && match.awayScore != null;
  const incidents = (data?.events ?? []).filter((event) => isIncident(event.kind));
  const substitutions = incidents.filter((event) => isSubstitution(event.kind));
  const keyMoments = incidents.filter((event) => !isSubstitution(event.kind));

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
  const actualGoals = (match.homeScore ?? 0) + (match.awayScore ?? 0);
  // Finishing is evaluated per team. A combined goals-minus-xG total hides the
  // side that over-performed: 2 goals from 1.10 xG can sit next to a team that
  // scored exactly its chances and still read as "the goals matched".
  const homeFinishing = (match.homeScore ?? 0) - homeXg;
  const awayFinishing = (match.awayScore ?? 0) - awayXg;
  const hotter = homeFinishing >= awayFinishing ? 'home' : 'away';
  const finishingTeam = hotter === 'home' ? match.home : match.away;
  const finishingDelta = hotter === 'home' ? homeFinishing : awayFinishing;
  const finishingLine =
    Math.abs(finishingDelta) >= 0.5
      ? `${finishingTeam.name} finished ${finishingDelta > 0 ? 'above' : 'below'} their chances (${finishingDelta > 0 ? '+' : '−'}${Math.abs(finishingDelta).toFixed(2)} xG)`
      : 'Neither side out-finished its chances';
  const xgStory =
    playing && Number.isFinite(homeXg) && Number.isFinite(awayXg) && (homeXg > 0 || awayXg > 0 || actualGoals > 0)
      ? [
          Math.abs(homeXg - awayXg) >= 0.3
            ? `${homeXg > awayXg ? match.home.name : match.away.name} created the better openings`
            : 'Both teams created similar openings',
          finishingLine,
        ].join(' · ')
      : null;
  const pressure = useMemo(() => {
    if (!playing) return [];
    const bins = Array.from({ length: 12 }, () => ({ home: 0, away: 0 }));
    for (const event of data?.events ?? []) {
      const weight = PRESSURE_WEIGHTS[eventIconKey(event.kind)] ?? 0;
      if (!weight || !event.teamId) continue;
      const index = Math.max(0, Math.min(11, Math.floor(eventMinute(event) / 7.5)));
      if (event.teamId === match.home.id) bins[index].home += weight;
      else if (event.teamId === match.away.id) bins[index].away += weight;
    }
    const peak = Math.max(...bins.flatMap((bin) => [bin.home, bin.away]));
    return peak ? bins.map((bin, index) => ({ index, home: bin.home / peak, away: bin.away / peak })) : [];
  }, [data?.events, match.away.id, match.home.id, playing]);

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const competition = text(match.competition);
  const matchweek = data?.matchweek;
  const season = text(data?.seasonName).match(/\b(\d{4}[-–/]\d{2,4})\b/)?.[1];
  const competitionSub =
    typeof matchweek === 'number' && Number.isInteger(matchweek) && matchweek >= 1
      ? `Matchweek ${matchweek}`
      : season
        ? `Season ${season}`
        : text(match.leg);
  const broadcasts = (data?.broadcasts ?? []).map(text).filter(Boolean);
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
      sub: [data.venueCity, data.capacity && `Capacity ${data.capacity.toLocaleString()}`].filter(Boolean).join(' · '),
    },
    !!broadcasts.length && {
      key: 'broadcast',
      icon: <Tv size={14} />,
      label: 'Broadcast',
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
  const note =
    match.status === 'scheduled'
      ? 'Lineups typically appear ~1 hour before kick-off.'
      : match.status === 'postponed'
        ? 'This match has been postponed.'
        : match.status === 'cancelled'
          ? closedNote(match)
          : isForfeit(match)
            ? 'Result awarded by forfeit; the match was not played to completion.'
            : match.status === 'unknown'
              ? 'Match status is unavailable. Check back for updates.'
              : null;
  return (
    <article className="overview-report" aria-label="Match overview">
      {!!incidents.length && (
        <OverviewCard title="Key moments" label="Key moments" className="ov-moments">
          {!!keyMoments.length && <MatchEvents match={match} events={keyMoments} />}
          {!!substitutions.length && (
            <details className="moment-subs">
              <summary>
                <ChevronRight className="disclosure-chevron" size={14} aria-hidden="true" />
                Substitutions <small>{substitutions.length}</small>
              </summary>
              <MatchEvents match={match} events={substitutions} groupByPeriod={false} />
            </details>
          )}
        </OverviewCard>
      )}
      {playing && !heroShowsScorers && !incidents.some((event) => isGoal(event.kind)) && (
        <OverviewCard title="Goals" label="Goals">
          {hasGoals ? (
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
          ) : (
            <p className="overview-goalless">
              {!scoresKnown
                ? 'Score unavailable.'
                : match.status === 'fulltime'
                  ? 'No goals in this match.'
                  : 'No goals yet.'}
            </p>
          )}
        </OverviewCard>
      )}
      {!!pressure.length && (
        <OverviewCard
          title="Attacking pressure"
          label="Attacking pressure"
          className="pressure-card"
          note={
            <span className="pressure-key">
              <span>
                <i className="pressure-key-home" aria-hidden="true" />
                {teamCode(match.home)}
              </span>
              <span>
                <i className="pressure-key-away" aria-hidden="true" />
                {teamCode(match.away)}
              </span>
            </span>
          }
        >
          <div className="pressure-strip" aria-hidden="true">
            {pressure.map((bin) => (
              <span className="pressure-bin" key={bin.index}>
                <i className="pressure-home" style={{ height: `${bin.home * 22}px` }} />
                <i className="pressure-away" style={{ height: `${bin.away * 22}px` }} />
              </span>
            ))}
          </div>
          <div className="pressure-legend" aria-hidden="true">
            <span>0'</span>
            <span>HT</span>
            <span>90'</span>
          </div>
        </OverviewCard>
      )}
      {!!miniStats.length && (
        <OverviewCard
          title="Match stats"
          label="Key stats snapshot"
          note={
            onOpenSection ? (
              <button type="button" className="text-button ov-action-link" onClick={() => onOpenSection('Stats')}>
                All stats →
              </button>
            ) : undefined
          }
        >
          {xgStory && <p className="overview-story">{xgStory}</p>}
          <div className="mini-stats">
            {miniStats.map(({ key, label, home, away }) => (
              <div className="mini-stat-row" key={key}>
                <strong>{formatStatisticValue(key, home)}</strong>
                <span>{label}</span>
                <strong>{formatStatisticValue(key, away)}</strong>
              </div>
            ))}
          </div>
        </OverviewCard>
      )}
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
    </article>
  );
}
