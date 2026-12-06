import { Fragment, useMemo } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import ChevronRight from 'lucide-react/icons/chevron-right';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import Trophy from 'lucide-react/icons/trophy';
import type { Competition, LeagueTable, Match, Settings, StandingsRow, Team } from '../types';
import { Badge } from './WidgetUi';
import './StandingsTable.css';
import { isInProgress } from '../fixtures';
import { relativeAge, relativeDay, timeLabel } from '../presentation';
import { tableTeamName, teamCode } from '../teams';
import { leagueInfo } from '../leagues';

// Domestic leagues share the Premier League's qualification vocabulary.
const DOMESTIC_ZONE_LABELS: Record<string, string> = {
  ucl: 'Champions League',
  playoff: 'Knockout play-offs',
  uel: 'Europa League',
  uecl: 'Conference League',
  relegation: 'Relegation',
};

const ZONE_LABELS: Record<Competition, Record<string, string>> = {
  premierLeague: DOMESTIC_ZONE_LABELS,
  laLiga: DOMESTIC_ZONE_LABELS,
  bundesliga: DOMESTIC_ZONE_LABELS,
  serieA: DOMESTIC_ZONE_LABELS,
  ligue1: DOMESTIC_ZONE_LABELS,
  championsLeague: {
    ucl: 'Round of 16',
    eliminated: 'Eliminated (25–36)',
    playoff: 'Knockout play-offs',
    uel: 'Europa League',
    uecl: 'Conference League',
    relegation: 'Relegation',
  },
};

const LEAGUE_NAMES = (league: Competition) => leagueInfo(league).name;

const finite = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function stat(value: number | null | undefined, label: string, format: (n: number) => string = String) {
  return finite(value) ? (
    format(value)
  ) : (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">{label} not available</span>
    </>
  );
}

function zoneRanks(rows: StandingsRow[]) {
  const byZone = new Map<string, number[]>();
  for (const row of rows) {
    if (!row.zone) continue;
    const ranks = byZone.get(row.zone) ?? [];
    if (finite(row.rank)) ranks.push(row.rank);
    byZone.set(row.zone, ranks);
  }
  const labels = new Map<string, string>();
  for (const [zone, ranks] of byZone) {
    const sorted = [...new Set(ranks)].sort((a, b) => a - b);
    if (!sorted.length) continue;
    const contiguous = sorted[sorted.length - 1] - sorted[0] === sorted.length - 1;
    labels.set(
      zone,
      sorted.length === 1
        ? `${sorted[0]}`
        : contiguous
          ? `${sorted[0]}–${sorted[sorted.length - 1]}`
          : sorted.join(', '),
    );
  }
  return labels;
}

export function StandingsTable({
  matches = [],
  tableLeague,
  onSelectLeague,
  homeLeague = null,
  table,
  loading,
  error,
  onRetry,
  settings,
  onToggleFollow,
  onOpenMatch,
  expandedId,
  onToggleExpanded,
}: {
  matches?: Match[];
  tableLeague: Competition;
  onSelectLeague: (league: Competition) => void;
  /** The competition the widget is showing, when it is a single league. */
  homeLeague?: Competition | null;
  table: LeagueTable | null;
  loading: boolean;
  error: string | null;
  onRetry: (event: MouseEvent<HTMLButtonElement>) => void;
  settings: Settings | undefined;
  onToggleFollow: (team: Team) => void;
  onOpenMatch?: (match: Match, returnTo: string) => void;
  expandedId: string | null;
  onToggleExpanded: (id: string) => void;
}) {
  const favorites = new Set(settings?.favorites ?? []);
  // Two slots keep the switcher's two-column layout. A league added alongside
  // the shipped pair takes the first slot while it is the selected competition,
  // so the table names itself instead of leaving both buttons unpressed; the
  // second slot stays the Champions League peek.
  const switcherLeagues: Competition[] =
    homeLeague && homeLeague !== 'premierLeague' && homeLeague !== 'championsLeague'
      ? [homeLeague, 'championsLeague']
      : ['premierLeague', 'championsLeague'];
  const teamMatches = useMemo(() => {
    const league = table?.league;
    const relevant = matches.filter((match) => !league || (match.league ?? 'premierLeague') === league);
    const byTeam = new Map<string, { label: string; match: Match }>();
    for (const row of table?.rows ?? []) {
      const clubMatches = relevant.filter((m) => m.home.id === row.team.id || m.away.id === row.team.id);
      const liveMatch = clubMatches.find(isInProgress);
      if (liveMatch) {
        byTeam.set(row.team.id, { label: liveMatch.status === 'suspended' ? 'Suspended' : 'Live', match: liveMatch });
        continue;
      }
      const nextMatch = clubMatches
        .filter((m) => m.status === 'scheduled')
        .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))[0];
      if (nextMatch) {
        byTeam.set(row.team.id, { label: 'Next', match: nextMatch });
        continue;
      }
      const lastMatch = clubMatches
        .filter((m) => m.status === 'fulltime')
        .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))[0];
      if (lastMatch) byTeam.set(row.team.id, { label: 'Last', match: lastMatch });
    }
    return byTeam;
  }, [matches, table?.league, table?.rows]);
  const forms = useMemo(() => {
    const league = table?.league;
    const completed = matches
      .filter(
        (match) =>
          match.status === 'fulltime' &&
          match.homeScore != null &&
          match.awayScore != null &&
          (!league || (match.league ?? 'premierLeague') === league),
      )
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    return new Map(
      (table?.rows ?? []).map((row) => {
        if (row.form?.length) {
          return [row.team.id, row.form.slice(-5)];
        }
        const form = completed
          .filter((match) => match.home.id === row.team.id || match.away.id === row.team.id)
          .slice(-5)
          .map((match) => {
            const home = match.home.id === row.team.id;
            const scored = home ? match.homeScore! : match.awayScore!;
            const conceded = home ? match.awayScore! : match.homeScore!;
            return scored > conceded ? 'W' : scored < conceded ? 'L' : 'D';
          });
        return [row.team.id, form];
      }),
    );
  }, [matches, table?.league, table?.rows]);
  const league = table?.league ?? tableLeague;
  const zoneLabel = (zone: string) => ZONE_LABELS[league]?.[zone] ?? zone;
  const zones = table ? [...zoneRanks(table.rows)] : [];
  const settlement = error ?? table?.error ?? null;
  const isStale = !!table?.stale;

  const emptyBlock = (heading: string, copy: ReactNode, action: ReactNode, alert: boolean) => (
    <div
      className={'empty' + (alert ? ' is-warning is-table-error' : ' is-table-empty')}
      role={alert ? 'alert' : 'status'}
    >
      <Trophy size={24} />
      <h2>{heading}</h2>
      <p>{copy}</p>
      {action}
    </div>
  );
  const retryButton = (label: string) => (
    <button type="button" className="outline-button" onClick={onRetry} disabled={loading}>
      <RefreshCw size={14} />
      {label}
    </button>
  );

  return (
    <section className="standings-view" aria-label="League table">
      <div className="standings-switcher" role="group" aria-label="Table competition">
        {switcherLeagues.map((option) => (
          <button
            key={option}
            type="button"
            className={tableLeague === option ? 'is-active' : undefined}
            aria-pressed={tableLeague === option}
            onClick={() => onSelectLeague(option)}
          >
            {leagueInfo(option).name}
          </button>
        ))}
      </div>
      {!!table?.rows.length && (isStale || settlement) && (
        <div className="offline-banner" role="status">
          <span>
            Saved table · updated {relativeAge(table.updatedAt)}
            {settlement ? ` · ${settlement}` : ''}
          </span>
          <button type="button" onClick={onRetry} disabled={loading}>
            Retry
          </button>
        </div>
      )}
      {loading && !table ? (
        <div className="skeletons" role="status" aria-label="Loading table">
          <div />
          <div />
          <div />
        </div>
      ) : table && table.rows.length ? (
        <>
          {!!zones.length && (
            <div className="standings-legend" role="group" aria-label="Table zones">
              {zones.map(([zone, ranks]) => (
                <span key={zone} className={`legend-item zone-${zone}`}>
                  <i aria-hidden="true" />
                  {zoneLabel(zone)}
                  <span className="lt-zone-ranks">{ranks ? ` ${ranks}` : ''}</span>
                </span>
              ))}
            </div>
          )}
          <div className="league-table" role="table" aria-label={`${table.name} standings`}>
            <div className="league-table-head" role="row">
              <span role="columnheader" className="lt-col lt-col-rank" aria-label="Position">
                #
              </span>
              <span role="columnheader" className="lt-col lt-col-club">
                Club
              </span>
              <span role="columnheader" className="lt-col lt-col-played" aria-label="Played">
                P
              </span>
              <span role="columnheader" className="lt-col lt-col-gd" aria-label="Goal difference">
                GD
              </span>
              <span role="columnheader" className="lt-col lt-col-form" aria-label="Form, oldest to newest, latest last">
                Form →
              </span>
              <span role="columnheader" className="lt-col lt-col-pts" aria-label="Points">
                Pts
              </span>
            </div>
            {table.rows.map((row, index) => {
              const followed = favorites.has(row.team.id);
              const expanded = expandedId === row.team.id;
              const featured = teamMatches.get(row.team.id);
              const form = forms.get(row.team.id) ?? [];
              const toggleExpanded = () => onToggleExpanded(row.team.id);
              const matchLinkId = 'standings-match-' + row.team.id;
              const zoneStart = !!row.zone && table.rows[index - 1]?.zone !== row.zone;
              return (
                <Fragment key={row.team.id}>
                  <div
                    role="row"
                    className={
                      'league-table-row' +
                      (followed ? ' is-followed' : '') +
                      (expanded ? ' is-expanded' : '') +
                      (row.zone ? ` zone-${row.zone}` : '')
                    }
                    data-zone={row.zone ?? undefined}
                    data-zone-start={zoneStart ? 'true' : undefined}
                    onClick={(event) => {
                      if ((event.target as Element).closest('button')) return;
                      toggleExpanded();
                    }}
                  >
                    <span role="cell" className="lt-rank">
                      {stat(row.rank, 'Position')}
                      {row.zone && <span className="sr-only"> {zoneLabel(row.zone)}</span>}
                    </span>
                    <span role="cell" className="lt-club">
                      <Badge team={row.team} />
                      <button
                        type="button"
                        className="lt-name"
                        title={row.team.name}
                        aria-expanded={expanded}
                        onClick={toggleExpanded}
                      >
                        <span className="lt-full">{tableTeamName(row.team)}</span>
                        <span className="lt-short">{teamCode(row.team)}</span>
                        <span className="sr-only"> breakdown</span>
                      </button>
                      {settings && (
                        <button
                          type="button"
                          className={'lt-follow' + (followed ? ' is-following' : '')}
                          aria-label={`${followed ? 'Unfollow' : 'Follow'} ${row.team.name}`}
                          aria-pressed={followed}
                          data-follow={followed ? 'on' : 'off'}
                          title={followed ? `Unfollow ${row.team.name}` : `Follow ${row.team.name}`}
                          onClick={() => onToggleFollow(row.team)}
                        >
                          <Star size={11} fill={followed ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                    <span role="cell" className="lt-num lt-played">
                      {stat(row.played, 'Played')}
                    </span>
                    <span role="cell" className="lt-num lt-gd">
                      {stat(row.goalDifference, 'Goal difference', (n) => (n > 0 ? `+${n}` : String(n)))}
                    </span>
                    <span
                      role="cell"
                      className="lt-form"
                      title={form.length ? `Oldest → latest: ${form.join(' ')}` : undefined}
                      aria-label={
                        form.length ? `Form ${form.join(' ')} · oldest first, latest last` : 'Form not available'
                      }
                    >
                      {form.length ? (
                        form.map((result, position) => (
                          <i
                            key={`${row.team.id}-${position}`}
                            className={`form-${result.toLowerCase()}${position === form.length - 1 ? ' is-latest' : ''}`}
                            aria-hidden="true"
                          >
                            {result}
                          </i>
                        ))
                      ) : (
                        <em aria-hidden="true">—</em>
                      )}
                    </span>
                    <strong role="cell" className="lt-pts">
                      {stat(row.points, 'Points')}
                    </strong>
                  </div>
                  {expanded && (
                    <div role="row" className="league-table-detail-row">
                      <div
                        role="cell"
                        aria-colspan={6}
                        className={'league-table-detail' + (row.zone ? ` zone-${row.zone}` : '')}
                        aria-label={`${row.team.name} table breakdown`}
                      >
                        <strong className="lt-short">{row.team.name}</strong>
                        <div className="lt-breakdown">
                          <span>
                            <b>{row.wins}</b> W
                          </span>
                          <span>
                            <b>{row.draws}</b> D
                          </span>
                          <span>
                            <b>{row.losses}</b> L
                          </span>
                          <span className="lt-goals">
                            <b>{stat(row.goalsFor, 'Goals scored')}</b> scored ·{' '}
                            <b>{stat(row.goalsAgainst, 'Goals conceded')}</b> conceded
                          </span>
                        </div>
                        {row.note && <p className="lt-note">{row.note}</p>}
                        {featured && onOpenMatch && (
                          <button
                            type="button"
                            id={matchLinkId}
                            className="lt-match-link"
                            onClick={() => onOpenMatch(featured.match, matchLinkId)}
                          >
                            <span className="lt-match-tag">{featured.label}</span>
                            <span className="lt-match-copy">
                              {featured.match.home.id === row.team.id
                                ? `vs ${featured.match.away.name}`
                                : `at ${featured.match.home.name}`}
                              {featured.match.status === 'scheduled'
                                ? ` · ${relativeDay(featured.match.kickoff)} ${timeLabel(featured.match.kickoff)}`
                                : ` · ${featured.match.homeScore ?? '–'}–${featured.match.awayScore ?? '–'}`}
                            </span>
                            <ChevronRight size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
        </>
      ) : settlement ? (
        emptyBlock('Table unavailable', settlement, retryButton('Retry'), true)
      ) : table ? (
        emptyBlock(
          'No table yet',
          <>
            The {table.name || LEAGUE_NAMES(league)} table appears once the season's matches are played.
            <span className="lt-empty-meta">Last checked {relativeAge(table.updatedAt)}.</span>
          </>,
          retryButton('Check again'),
          false,
        )
      ) : (
        emptyBlock('Table unavailable', 'The league table did not load.', retryButton('Retry'), true)
      )}
    </section>
  );
}
