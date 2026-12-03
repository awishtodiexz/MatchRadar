import { Fragment, useMemo } from 'react';
import type { MouseEvent } from 'react';
import ChevronRight from 'lucide-react/icons/chevron-right';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import Trophy from 'lucide-react/icons/trophy';
import type { Competition, LeagueTable, Match, Settings, Team } from '../types';
import { Badge } from './WidgetUi';
import { isInProgress } from '../fixtures';
import { relativeAge, relativeDay, timeLabel } from '../presentation';
import { tableTeamName, teamCode } from '../teams';

const ZONE_LABELS: Record<Competition, Record<string, string>> = {
  premierLeague: {
    ucl: 'Champions League',
    playoff: 'Knockout play-offs',
    uel: 'Europa League',
    uecl: 'Conference League',
    relegation: 'Relegation',
  },
  championsLeague: {
    ucl: 'Round of 16',
    eliminated: 'Eliminated (25–36)',
    playoff: 'Knockout play-offs',
    uel: 'Europa League',
    uecl: 'Conference League',
    relegation: 'Relegation',
  },
};

export function StandingsTable({
  matches = [],
  tableLeague,
  onSelectLeague,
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
      .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
    return new Map(
      (table?.rows ?? []).map((row) => {
        if (row.form?.length) {
          return [row.team.id, row.form.slice(-5)];
        }
        const form = completed
          .filter((match) => match.home.id === row.team.id || match.away.id === row.team.id)
          .slice(0, 5)
          .reverse()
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
  const zonesPresent = [...new Set((table?.rows ?? []).map((row) => row.zone).filter((z): z is string => !!z))];

  return (
    <section className="standings-view" aria-label="League table">
      <div className="standings-switcher" role="group" aria-label="Standings competition">
        <button
          type="button"
          className={tableLeague === 'premierLeague' ? 'is-active' : undefined}
          aria-pressed={tableLeague === 'premierLeague'}
          onClick={() => onSelectLeague('premierLeague')}
        >
          Premier League
        </button>
        <button
          type="button"
          className={tableLeague === 'championsLeague' ? 'is-active' : undefined}
          aria-pressed={tableLeague === 'championsLeague'}
          onClick={() => onSelectLeague('championsLeague')}
        >
          Champions League
        </button>
      </div>
      {!!table?.rows.length && (table.stale || error || table.error) && (
        <div className="offline-banner" role="status">
          <span>
            Saved table · updated {relativeAge(table.updatedAt)}
            {(error ?? table.error) ? ` · ${error ?? table.error}` : ''}
          </span>
          <button type="button" onClick={onRetry} disabled={loading}>
            Retry
          </button>
        </div>
      )}
      {loading && !table ? (
        <div className="skeletons" role="status" aria-label="Loading standings">
          <div />
          <div />
          <div />
        </div>
      ) : !table || !table.rows.length ? (
        <div className={'empty' + (error ? ' is-warning' : '')} role={error ? 'alert' : undefined}>
          <Trophy size={24} />
          <h2>Standings unavailable</h2>
          <p>{error ?? 'Could not load the league table right now.'}</p>
          <button type="button" className="outline-button" onClick={onRetry} disabled={loading}>
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      ) : (
        <>
          {!!zonesPresent.length && (
            <div className="standings-legend" aria-label="Table zones">
              {zonesPresent.map((zone) => (
                <span key={zone} className={`legend-item zone-${zone}`}>
                  <i aria-hidden="true" />
                  {ZONE_LABELS[table.league]?.[zone] ?? zone}
                </span>
              ))}
            </div>
          )}
          <div className="league-table" role="table" aria-label={`${table.name} standings`}>
            <div className="league-table-head" role="row">
              <span role="columnheader">#</span>
              <span role="columnheader">Club</span>
              <span role="columnheader" title="Played">
                P
              </span>
              <span role="columnheader" title="Goal difference">
                GD
              </span>
              <span
                role="columnheader"
                title="Last 5 competition matches (oldest to newest · rightmost is most recent)"
              >
                Form →
              </span>
              <span role="columnheader" title="Points">
                Pts
              </span>
            </div>
            {table.rows.map((row) => {
              const followed = favorites.has(row.team.id);
              const expanded = expandedId === row.team.id;
              const gd = row.goalDifference > 0 ? `+${row.goalDifference}` : String(row.goalDifference);
              const featured = teamMatches.get(row.team.id);
              const toggleExpanded = () => onToggleExpanded(row.team.id);
              const matchLinkId = 'standings-match-' + row.team.id;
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
                    title={
                      row.note ?? `${row.team.name} · ${row.wins}W ${row.draws}D ${row.losses}L · click for breakdown`
                    }
                    onClick={(event) => {
                      if ((event.target as Element).closest('button')) return;
                      toggleExpanded();
                    }}
                  >
                    <span role="cell" className="lt-rank">
                      {row.rank}
                    </span>
                    <span role="cell" className="lt-club">
                      <Badge team={row.team} fallback={false} />
                      <button
                        type="button"
                        className="lt-name"
                        title={row.team.name}
                        aria-expanded={expanded}
                        aria-label={`${row.team.name} breakdown`}
                        onClick={toggleExpanded}
                      >
                        <span className="lt-full">{tableTeamName(row.team)}</span>
                        <span className="lt-short" aria-hidden="true">
                          {teamCode(row.team)}
                        </span>
                      </button>
                      {settings && (
                        <button
                          type="button"
                          className={'lt-follow' + (followed ? ' is-following' : '')}
                          aria-label={`${followed ? 'Unfollow' : 'Follow'} ${row.team.name}`}
                          aria-pressed={followed}
                          title={followed ? `Unfollow ${row.team.name}` : `Follow ${row.team.name}`}
                          onClick={() => onToggleFollow(row.team)}
                        >
                          <Star size={11} fill={followed ? 'currentColor' : 'none'} />
                        </button>
                      )}
                    </span>
                    <span role="cell" className="lt-num">
                      {row.played}
                    </span>
                    <span role="cell" className="lt-num">
                      {gd}
                    </span>
                    <span
                      role="cell"
                      className="lt-form"
                      title={
                        forms.get(row.team.id)?.length
                          ? `Oldest → Latest: ${forms.get(row.team.id)!.join(' ')}`
                          : undefined
                      }
                      aria-label={
                        forms.get(row.team.id)?.length
                          ? `Recent form ${forms.get(row.team.id)!.join(' ')} (oldest to newest)`
                          : 'Recent form unavailable'
                      }
                    >
                      {forms.get(row.team.id)?.length ? (
                        forms.get(row.team.id)!.map((result, index, arr) => (
                          <i
                            key={`${row.team.id}-${index}`}
                            className={`form-${result.toLowerCase()}${index === arr.length - 1 ? ' is-latest' : ''}`}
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
                      {row.points}
                    </strong>
                  </div>
                  {expanded && (
                    <div role="row" className="league-table-detail-row">
                      <div
                        role="cell"
                        className={'league-table-detail' + (row.zone ? ` zone-${row.zone}` : '')}
                        aria-label={`${row.team.name} table breakdown`}
                      >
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
                          <span className="lt-goals" title="Goals scored and conceded">
                            <b>
                              {row.goalsFor}–{row.goalsAgainst}
                            </b>{' '}
                            GF/GA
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
      )}
    </section>
  );
}
