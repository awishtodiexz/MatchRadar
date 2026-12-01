import { useMemo } from 'react';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import Trophy from 'lucide-react/icons/trophy';
import type { Competition, LeagueTable, Match, Settings, Team } from '../types';
import { Badge } from './WidgetUi';
import { relativeAge } from '../presentation';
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
}: {
  matches?: Match[];
  tableLeague: Competition;
  onSelectLeague: (league: Competition) => void;
  table: LeagueTable | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  settings: Settings | undefined;
  onToggleFollow: (team: Team) => void;
}) {
  const favorites = new Set(settings?.favorites ?? []);
  const forms = useMemo(() => {
    const completed = matches
      .filter((match) => match.status === 'fulltime' && match.homeScore != null && match.awayScore != null)
      .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
    return new Map(
      (table?.rows ?? []).map((row) => {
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
  }, [matches, table?.rows]);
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
      {table?.stale && (
        <div className="offline-banner" role="status">
          <span>
            Saved table · updated {relativeAge(table.updatedAt)}
            {(table.error ?? error) ? ` · ${table.error ?? error}` : ''}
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
          <div className="league-table" role="table" aria-label={`${table.name} standings`}>
            <div className="league-table-head" role="row">
              <span role="columnheader">#</span>
              <span role="columnheader">Club</span>
              <span role="columnheader" title="Played">
                P
              </span>
              <span role="columnheader" title="Won-Drawn-Lost">
                W-D-L
              </span>
              <span role="columnheader" title="Recent form">
                Form
              </span>
              <span role="columnheader" title="Goal difference">
                GD
              </span>
              <span role="columnheader" title="Points">
                Pts
              </span>
            </div>
            {table.rows.map((row) => {
              const followed = favorites.has(row.team.id);
              const gd = row.goalDifference > 0 ? `+${row.goalDifference}` : String(row.goalDifference);
              return (
                <div
                  key={row.team.id}
                  role="row"
                  className={
                    'league-table-row' + (followed ? ' is-followed' : '') + (row.zone ? ` zone-${row.zone}` : '')
                  }
                  title={row.note ?? undefined}
                >
                  <span role="cell" className="lt-rank">
                    {row.rank}
                  </span>
                  <span role="cell" className="lt-club">
                    <Badge team={row.team} fallback={false} />
                    <span className="lt-name" title={row.team.name}>
                      <span className="lt-full">{tableTeamName(row.team)}</span>
                      <span className="lt-short" aria-hidden="true">
                        {teamCode(row.team)}
                      </span>
                    </span>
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
                  <span role="cell" className="lt-wdl">
                    {row.wins}-{row.draws}-{row.losses}
                  </span>
                  <span
                    role="cell"
                    className="lt-form"
                    aria-label={
                      forms.get(row.team.id)?.length
                        ? `Recent form ${forms.get(row.team.id)!.join(' ')}`
                        : 'Recent form unavailable'
                    }
                  >
                    {forms.get(row.team.id)?.length ? (
                      forms.get(row.team.id)!.map((result, index) => (
                        <i
                          key={`${row.team.id}-${index}`}
                          className={`form-${result.toLowerCase()}`}
                          aria-hidden="true"
                        >
                          {result}
                        </i>
                      ))
                    ) : (
                      <em aria-hidden="true">—</em>
                    )}
                  </span>
                  <span role="cell" className="lt-num">
                    {gd}
                  </span>
                  <strong role="cell" className="lt-pts">
                    {row.points}
                  </strong>
                </div>
              );
            })}
          </div>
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
        </>
      )}
    </section>
  );
}
