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
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { Match, TemperatureUnit } from '../types';
import type { MatchScorer, MatchSummary } from '../useMatchSummary';
import type { MatchSection } from '../matchMemory';
import { MatchOverviewTimeline } from './MatchOverviewTimeline';
import { ComparisonBar } from './ComparisonBar';
import { formatStatisticValue, METRIC_HINTS } from './MatchStats';
import { FootballIcon, minuteSeconds } from './MatchEvents';
import { eventIconKey, eventTeamId, isGoal, isIncident, isMatchGoal } from './matchEventKinds';
import { closedNote, formatMinute, formatTemperature, isForfeit } from '../presentation';
import { teamCode } from '../teams';
import './MatchOverview.css';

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
  return [...unique.values()].sort((a, b) => {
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

const BROADCAST_NAMES: Record<string, string> = {
  'usa net': 'USA Network',
  tele: 'Telemundo',
  'nbc uni': 'NBC Universo',
  'cbs gol': 'CBS Sports Golazo',
  paramount: 'Paramount+',
  peacock: 'Peacock (US)',
};
const formatBroadcastName = (raw: string) => BROADCAST_NAMES[raw.trim().toLowerCase()] ?? raw.trim();

const HEADLINE_STATS: Array<{ key: string; label: string }> = [
  { key: 'expectedGoals', label: 'Expected goals (xG)' },
  { key: 'possessionPct', label: 'Possession' },
  { key: 'totalShots', label: 'Shots' },
  { key: 'shotsOnTarget', label: 'On target' },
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
type SummaryEvent = MatchSummary['events'][number];
const PRESSURE_PERIODS = [
  { period: 1, startsAt: 0, length: 45, bins: 6 },
  { period: 2, startsAt: 45, length: 45, bins: 6 },
  { period: 3, startsAt: 90, length: 15, bins: 2 },
  { period: 4, startsAt: 105, length: 15, bins: 2 },
];
const pressureMinute = (event: SummaryEvent) => {
  const displayMinute = /^(\d+)(?:\s*[′']?\s*\+\s*(\d+))?/.exec(event.minute.trim());
  if (displayMinute) return Number(displayMinute[1]) + Number(displayMinute[2] ?? 0);
  return Number.isFinite(event.seconds) ? event.seconds / 60 : 0;
};
const pressureBinIndex = (minute: number, periods: typeof PRESSURE_PERIODS) => {
  let base = 0;
  for (const period of periods) {
    if (minute <= period.startsAt + period.length) {
      const progress = Math.max(0, Math.min(1, (minute - period.startsAt) / period.length));
      return base + Math.max(0, Math.min(period.bins - 1, Math.ceil(progress * period.bins) - 1));
    }
    base += period.bins;
  }
  return base - 1;
};
const elapsedMinute = (status: Match['status'], detail: string, latestEventMinute: number | null) => {
  if (status === 'fulltime') return null;
  if (status === 'halftime') return 45;
  const clock = /(\d{1,3})\s*[′'’]?\s*(?:\+\s*(\d{1,2}))?/.exec(detail);
  if (!clock) return latestEventMinute;
  const fromClock = Number(clock[1]) + Number(clock[2] ?? 0);
  return latestEventMinute === null ? fromClock : Math.max(fromClock, latestEventMinute);
};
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
  onOpenSection,
}: {
  match: Match;
  data: MatchSummary | null;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
  onOpenSection?: (section: MatchSection) => void;
}) {
  const overviewId = useId();
  const [openHint, setOpenHint] = useState<string | null>(null);
  const scorers = goalScorers(data);
  const playing = ['live', 'halftime', 'fulltime', 'suspended'].includes(match.status) && !isForfeit(match);
  const hasGoals = scorers.length > 0 || (match.homeScore ?? 0) + (match.awayScore ?? 0) > 0;
  const scoresKnown = match.homeScore != null && match.awayScore != null;
  const incidents = (data?.events ?? []).filter((event) => isIncident(event.kind));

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
  // Finishing is evaluated per team by the largest deviation from expected goals
  // so an under-finishing side (e.g. 0 from 1.08 xG) is not hidden behind an
  // on-par opponent (e.g. 2 from 2.03 xG).
  const homeFinishing = (match.homeScore ?? 0) - homeXg;
  const awayFinishing = (match.awayScore ?? 0) - awayXg;
  const standOut =
    Math.abs(homeFinishing) > Math.abs(awayFinishing)
      ? 'home'
      : Math.abs(awayFinishing) > Math.abs(homeFinishing)
        ? 'away'
        : homeFinishing >= awayFinishing
          ? 'home'
          : 'away';
  const finishingTeam = standOut === 'home' ? match.home : match.away;
  const finishingDelta = standOut === 'home' ? homeFinishing : awayFinishing;
  const finishingGoals = standOut === 'home' ? (match.homeScore ?? 0) : (match.awayScore ?? 0);
  const finishingXg = standOut === 'home' ? homeXg : awayXg;
  const finishingLine = !scoresKnown
    ? null
    : Math.abs(finishingDelta) >= 0.5
      ? `${finishingTeam.name}: ${finishingGoals} ${finishingGoals === 1 ? 'goal' : 'goals'} from ${finishingXg.toFixed(2)} xG`
      : 'Both teams finished close to their xG';
  const xgWinner = Math.abs(homeXg - awayXg) >= 0.3 ? (homeXg > awayXg ? match.home : match.away) : null;
  const xgOpeningLine = xgWinner
    ? `${xgWinner.name} had the better chances (${Math.max(homeXg, awayXg).toFixed(2)} xG to ${Math.min(homeXg, awayXg).toFixed(2)})`
    : `Both teams had similar chances (${Math.min(homeXg, awayXg).toFixed(2)} to ${Math.max(homeXg, awayXg).toFixed(2)} xG)`;
  const xgStory =
    playing && Number.isFinite(homeXg) && Number.isFinite(awayXg) && (homeXg > 0 || awayXg > 0 || actualGoals > 0)
      ? [xgOpeningLine, finishingLine].filter(Boolean).join(' · ')
      : null;
  const pressureStatus = match.status;
  const pressureDetail = match.detail ?? '';
  const pressure = useMemo(() => {
    const source = data?.events ?? [];
    const extraTime = source.some((event) => event.period >= 3 && event.period <= 4);
    const periods = extraTime ? PRESSURE_PERIODS : PRESSURE_PERIODS.slice(0, 2);
    const totalBins = periods.reduce((total, period) => total + period.bins, 0);
    if (!playing)
      return {
        bins: [],
        goals: [] as Array<{ id: string; side: 'home' | 'away'; position: number; ownGoal: boolean; title: string }>,
        extraTime,
        peak: 0,
        peakWindow: '',
        totalBins,
        playedBins: totalBins,
        coverage: 100,
        playedTo: null,
      };
    const bins = Array.from({ length: totalBins }, () => ({ home: 0, away: 0 }));
    const periodProgress = (event: SummaryEvent) => {
      const periodIndex = periods.findIndex((period) => period.period === event.period);
      if (periodIndex === -1) return null;
      const period = periods[periodIndex];
      const base = periods.slice(0, periodIndex).reduce((total, entry) => total + entry.bins, 0);
      const progress = Math.max(0, Math.min(1, (pressureMinute(event) - period.startsAt) / period.length));
      return { period, base, progress };
    };
    const slotFor = (event: SummaryEvent) => {
      const loc = periodProgress(event);
      if (!loc) return null;
      return loc.base + Math.min(loc.period.bins - 1, Math.floor(loc.progress * loc.period.bins));
    };
    const latestEventMinute = source.reduce<number | null>((latest, event) => {
      const minute = pressureMinute(event);
      return Number.isFinite(minute) ? Math.max(latest ?? minute, minute) : latest;
    }, null);
    const elapsed = elapsedMinute(pressureStatus, pressureDetail, latestEventMinute);
    const playedBins = elapsed === null ? totalBins : Math.min(totalBins, pressureBinIndex(elapsed, periods) + 1);
    const rawGoals: Array<{
      id: string;
      side: 'home' | 'away';
      index: number | null;
      fallbackPosition: number;
      ownGoal: boolean;
      title: string;
    }> = [];
    for (const event of source) {
      const weight = PRESSURE_WEIGHTS[eventIconKey(event.kind)] ?? 0;
      const teamId = eventTeamId(event, match.home, match.away);
      const index = slotFor(event);
      if (index !== null && index >= playedBins) continue;
      if (isMatchGoal(event)) {
        const loc = periodProgress(event);
        if (loc && (teamId === match.home.id || teamId === match.away.id)) {
          const rawPos = ((loc.base + loc.progress * loc.period.bins) / totalBins) * 100;
          const fallbackPosition = Math.max(3, Math.min(97, rawPos));
          const side = teamId === match.home.id ? 'home' : 'away';
          const scorer = event.participants?.[0];
          const min = formatMinute(event.minute);
          rawGoals.push({
            id: event.id,
            side,
            index,
            fallbackPosition,
            ownGoal: event.kind === 'own-goal',
            title: [min, scorer, teamCode(side === 'home' ? match.home : match.away)].filter(Boolean).join(' · '),
          });
        }
      }
      if (!weight || index === null) continue;
      if (teamId === match.home.id) bins[index].home += weight;
      else if (teamId === match.away.id) bins[index].away += weight;
    }
    const goalsBySlot = new Map<string, number>();
    for (const g of rawGoals) {
      if (g.index !== null) {
        const key = `${g.index}:${g.side}`;
        goalsBySlot.set(key, (goalsBySlot.get(key) ?? 0) + 1);
      }
    }
    const seenBySlot = new Map<string, number>();
    const goals = rawGoals.map((g) => {
      let position = g.fallbackPosition;
      if (g.index !== null) {
        const key = `${g.index}:${g.side}`;
        const count = goalsBySlot.get(key) ?? 1;
        const order = seenBySlot.get(key) ?? 0;
        seenBySlot.set(key, order + 1);
        const center = ((g.index + 0.5) / totalBins) * 100;
        const offset = count > 1 ? (order - (count - 1) / 2) * 2.2 : 0;
        position = Math.max(3, Math.min(97, center + offset));
      }
      return { id: g.id, side: g.side, position, ownGoal: g.ownGoal, title: g.title };
    });
    const played = bins.slice(0, playedBins);
    const peak = Math.max(...played.flatMap((bin) => [bin.home, bin.away]));
    let peakIndex = 0;
    let peakCombined = -1;
    played.forEach((bin, index) => {
      const top = Math.max(bin.home, bin.away);
      const combined = bin.home + bin.away;
      if (top === peak && combined > peakCombined) {
        peakIndex = index;
        peakCombined = combined;
      }
    });
    const peakWindow = `${Math.round(peakIndex * 7.5)}'–${Math.round((peakIndex + 1) * 7.5)}'`;
    return {
      bins: peak
        ? played.map((bin, index) => ({
            index,
            home: bin.home / peak,
            away: bin.away / peak,
            homeValue: bin.home,
            awayValue: bin.away,
          }))
        : [],
      goals,
      extraTime,
      peak,
      peakWindow,
      totalBins,
      playedBins,
      coverage: (playedBins / totalBins) * 100,
      playedTo: playedBins < totalBins && elapsed !== null ? `${Math.floor(elapsed)}'` : null,
    };
  }, [data?.events, match.away, match.home, pressureStatus, pressureDetail, playing]);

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
      ? 'Lineups usually appear about an hour before kick-off.'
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
      {!!miniStats.length && (
        <OverviewCard
          title="Match stats"
          label="Key stats snapshot"
          className="ov-stats"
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
            {miniStats.map(({ key, label, home, away }) => {
              const homeValue = numericStatistic(key, home);
              const awayValue = numericStatistic(key, away);
              const comparable = homeValue !== null && awayValue !== null;
              const homeLeads = comparable && homeValue > awayValue;
              const awayLeads = comparable && awayValue > homeValue;
              const hint = METRIC_HINTS[key];
              return (
                <div className="mini-stat-row" key={key}>
                  <strong
                    className={'is-home' + (homeLeads ? ' is-leading' : '') + (homeValue === 0 ? ' is-zero' : '')}
                  >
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
                  <strong
                    className={'is-away' + (awayLeads ? ' is-leading' : '') + (awayValue === 0 ? ' is-zero' : '')}
                  >
                    <span className="sr-only">{match.away.name}</span>
                    {formatStatisticValue(key, away, home)}
                  </strong>
                  <ComparisonBar
                    home={homeValue}
                    away={awayValue}
                    rate={key === 'possessionPct' || key.endsWith('Pct')}
                    className="mini-stat-bars"
                  />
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
      )}
      {!!incidents.length && (
        <OverviewCard title="Key moments" label="Key moments" className="ov-moments">
          <MatchOverviewTimeline match={match} events={data?.events ?? []} />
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
      {!!pressure.bins.length && (
        <OverviewCard
          title="Attacking pressure"
          label="Attacking pressure"
          className="pressure-card"
          note={
            <span className="pressure-key">
              <span className="is-home" title={match.home.name}>
                <i className="pressure-key-home" aria-hidden="true" />
                {teamCode(match.home)}
              </span>
              <span className="is-away" title={match.away.name}>
                <i className="pressure-key-away" aria-hidden="true" />
                {teamCode(match.away)}
              </span>
            </span>
          }
        >
          <p className="pressure-caption">
            Event-weighted shots, chances &amp; corners per 7.5 min (incl. stoppage) · Peak:{' '}
            <strong>{pressure.peakWindow}</strong>
            {pressure.playedTo && <> · Chart covers 0'–{pressure.playedTo}</>}
          </p>
          <div
            className="pressure-strip"
            role="img"
            aria-label={`Event-weighted attacking pressure for ${match.home.name} and ${match.away.name}; busiest 7.5 minute stretch is ${pressure.peakWindow} (${Number(
              pressure.peak.toFixed(1),
            )} weighted events)${pressure.playedTo ? `; chart covers play up to ${pressure.playedTo} and the rest of the match is unplayed` : ''}`}
            title={`Peak stretch ${pressure.peakWindow} (${Number(pressure.peak.toFixed(1))} weighted events) · scaled to the busiest 7.5-minute window`}
            style={{ gridTemplateColumns: `repeat(${pressure.totalBins}, minmax(0, 1fr))` }}
          >
            <span className="pressure-zero-line" aria-hidden="true" />
            <span className="pressure-period-line" style={{ left: `${(6 / pressure.totalBins) * 100}%` }} />
            {pressure.extraTime && (
              <span
                className="pressure-period-line is-regulation"
                style={{ left: `${(12 / pressure.totalBins) * 100}%` }}
              />
            )}
            {pressure.playedTo && (
              <span
                className="pressure-unplayed"
                style={{ left: `${pressure.coverage}%` }}
                title={`Not yet played · 0'–${pressure.playedTo} is charted`}
                aria-hidden="true"
              />
            )}
            {pressure.goals.map((goal) => (
              <span
                key={goal.id}
                className={`pressure-goal is-${goal.side}`}
                style={{ left: `${goal.position}%` }}
                title={goal.title}
                aria-hidden="true"
              >
                <FootballIcon size={9} ownGoal={goal.ownGoal} />
              </span>
            ))}
            {pressure.bins.map((bin) => (
              <span
                className="pressure-bin"
                key={bin.index}
                title={`${bin.index * 7.5}'–${(bin.index + 1) * 7.5}' · ${match.home.name} ${Number(
                  bin.homeValue.toFixed(1),
                )} · ${match.away.name} ${Number(bin.awayValue.toFixed(1))} weighted events`}
              >
                <i className="pressure-home" style={{ height: `${bin.home * 20}px` }} />
                <i className="pressure-away" style={{ height: `${bin.away * 20}px` }} />
              </span>
            ))}
          </div>
          <div className="pressure-axis" aria-hidden="true">
            {[
              { label: "0'", position: 0 },
              { label: "15'", position: (2 / pressure.totalBins) * 100 },
              { label: "30'", position: (4 / pressure.totalBins) * 100 },
              { label: 'HT', position: (6 / pressure.totalBins) * 100 },
              { label: "60'", position: (8 / pressure.totalBins) * 100 },
              { label: "75'", position: (10 / pressure.totalBins) * 100 },
              { label: pressure.extraTime ? "90'" : "90+'", position: (12 / pressure.totalBins) * 100 },
              ...(pressure.extraTime
                ? [
                    { label: "105'", position: (14 / pressure.totalBins) * 100 },
                    { label: "120+'", position: 100 },
                  ]
                : []),
            ].map((marker) => (
              <span
                key={marker.label}
                className={
                  [
                    marker.position === 0 ? 'is-start' : marker.position === 100 ? 'is-end' : '',
                    marker.position > pressure.coverage + 0.5 ? 'is-unplayed' : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                style={{ left: `${marker.position}%` }}
              >
                {marker.label}
              </span>
            ))}
          </div>
        </OverviewCard>
      )}
      {playing && data && !data.error && !pressure.bins.length && (
        <OverviewCard title="Attacking pressure" label="Attacking pressure" className="pressure-card">
          <p className="ov-empty">No pressure events in the available match data.</p>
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
