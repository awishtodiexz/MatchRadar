import { Fragment, useMemo } from 'react';
import type { MouseEvent } from 'react';
import ChevronRight from 'lucide-react/icons/chevron-right';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import Star from 'lucide-react/icons/star';
import Trophy from 'lucide-react/icons/trophy';
import type { Competition, FormMatch, LeagueTable, Match, Settings, StandingsRow, Team } from '../types';
import { SingleCompetitionPicker } from './CompetitionPicker';
import { Badge, EmptyState, SkeletonRows } from './WidgetUi';
import './StandingsTable.css';
import { isInProgress, scoreStatusLabel } from '../fixtures';
import { dateLabel, relativeAge, relativeDay, timeLabel } from '../presentation';
import { tableTeamName, teamCode } from '../teams';
import { leagueInfo } from '../leagues';

// Domestic leagues share the Premier League's qualification vocabulary.
const DOMESTIC_ZONE_LABELS: Record<string, string> = {
  ucl: 'Champions League',
  playoff: 'Knockout play-offs',
  uel: 'Europa League',
  uecl: 'Conference League',
  relegationPlayoff: 'Relegation play-off',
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
    playoff: 'Knockout play-offs',
    eliminated: 'Eliminated',
    uel: 'Europa League',
    uecl: 'Conference League',
    relegationPlayoff: 'Relegation play-off',
    relegation: 'Relegation',
  },
};

function formatSeason(season?: string | null): string | null {
  const raw = season?.trim();
  if (!raw) return null;
  const span = raw.match(/\b(20\d{2})\s*[/-]\s*(\d{2,4})\b/);
  if (span) return `${span[1]}–${span[2].slice(-2)}`;
  const year = raw.match(/\b(20\d{2})\b/);
  if (year) return year[1];
  return raw;
}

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

function formatZoneNote(note: string, zone: StandingsRow['zone']): string {
  const cleaned = note.replace(/\s*\([^)]*:\s*\)\s*$/, '').trim();
  if (!cleaned) return '';
  if (
    (zone === 'ucl' || zone === 'uel' || zone === 'uecl') &&
    !/qualif/i.test(cleaned) &&
    !/^(relegation|eliminated|knockout|round|play-?off)/i.test(cleaned)
  ) {
    return `Qualification · ${cleaned}`;
  }
  return cleaned;
}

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
  /** Kept optional for call-site compatibility; the table picker lists every supported league. */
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
  const formEntries = useMemo(() => {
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
    const toFormMatch = (match: Match, teamId: string): FormMatch => {
      const home = match.home.id === teamId;
      const goalsFor = home ? match.homeScore! : match.awayScore!;
      const goalsAgainst = home ? match.awayScore! : match.homeScore!;
      const result: 'W' | 'D' | 'L' = goalsFor > goalsAgainst ? 'W' : goalsFor < goalsAgainst ? 'L' : 'D';
      return {
        result,
        opponent: home ? match.away.name : match.home.name,
        home,
        goalsFor,
        goalsAgainst,
        date: match.kickoff,
      };
    };
    return new Map(
      (table?.rows ?? []).map((row) => {
        const limit = Math.min(row.played ?? 0, 5);
        const clubCompleted = limit
          ? completed
              .filter((match) => match.home.id === row.team.id || match.away.id === row.team.id)
              .slice(-limit)
              .map((match) => toFormMatch(match, row.team.id))
          : [];
        if (row.form?.length && row.played !== 0) {
          const letters = row.form.slice(-Math.min(row.played ?? 5, 5));
          const providerDetails = row.formMatches?.slice(-letters.length) ?? [];
          const details: Array<FormMatch | null> = letters.map((result, idx) => {
            const direct = providerDetails[idx];
            return direct && direct.result === result ? direct : null;
          });
          // Align recent local matches from the right (latest) only when results match.
          if (clubCompleted.length && details.some((item) => item === null)) {
            const offset = letters.length - clubCompleted.length;
            if (offset >= 0 && clubCompleted.every((item, idx) => item.result === letters[offset + idx])) {
              for (let idx = 0; idx < clubCompleted.length; idx++) {
                if (!details[offset + idx]) details[offset + idx] = clubCompleted[idx];
              }
            }
          }
          return [row.team.id, letters.map((result, idx) => ({ result, match: details[idx] }))];
        }
        return [row.team.id, clubCompleted.map((item) => ({ result: item.result, match: item }))];
      }),
    );
  }, [matches, table?.league, table?.rows]);
  const league = table?.league ?? tableLeague;
  const zoneLabel = (zone: string) => ZONE_LABELS[league]?.[zone] ?? zone;
  const outlierZoneRanks = useMemo(() => {
    const outliers = new Set<number>();
    if (!table) return outliers;
    const ranksByZone = new Map<string, number[]>();
    for (const r of table.rows) {
      if (r.zone && finite(r.rank)) {
        const list = ranksByZone.get(r.zone) ?? [];
        list.push(r.rank);
        ranksByZone.set(r.zone, list);
      }
    }
    for (const list of ranksByZone.values()) {
      const sorted = [...new Set(list)].sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] > sorted[i - 1] + 1) outliers.add(sorted[i]);
      }
    }
    return outliers;
  }, [table]);
  const legendZones = useMemo(
    () => [...new Set(table?.rows.flatMap((row) => (row.zone ? [row.zone] : [])) ?? [])],
    [table?.rows],
  );
  const seasonLabel = formatSeason(table?.season);
  const settlement = error ?? table?.error ?? null;
  const isStale = !!table?.stale;
  const retryButton = (label: string) => (
    <button type="button" className="outline-button" onClick={onRetry} disabled={loading}>
      <RefreshCw size={14} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <section className="standings-view" aria-label="League table">
      <div className="standings-toolbar">
        <SingleCompetitionPicker value={tableLeague} onChange={onSelectLeague} ariaLabel="Table competition" />
        {seasonLabel && (
          <span
            className="standings-season"
            title={table?.season && table.season !== seasonLabel ? table.season : `Season ${seasonLabel}`}
            aria-label={`Season ${seasonLabel}`}
          >
            {seasonLabel}
          </span>
        )}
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
        <SkeletonRows rows={5} label="Loading table" className="standings-skeletons" />
      ) : table && table.rows.length ? (
        <>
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
              const form = formEntries.get(row.team.id) ?? [];
              const formLetters = form.map((entry) => entry.result);
              const toggleExpanded = () => onToggleExpanded(row.team.id);
              const matchLinkId = 'standings-match-' + row.team.id;
              const zoneStart = !!row.zone && table.rows[index - 1]?.zone !== row.zone;
              const nextRow = table.rows[index + 1];
              const zoneEnd = !!row.zone && (expanded || nextRow?.zone !== row.zone);
              const zoneBoundary = !!nextRow && (row.zone ?? null) !== (nextRow.zone ?? null);
              const rawNoteText = row.note ? formatZoneNote(row.note, row.zone) : '';
              const isOutlierSlot =
                finite(row.rank) &&
                outlierZoneRanks.has(row.rank) &&
                (row.zone === 'uel' || row.zone === 'uecl' || row.zone === 'ucl') &&
                !/cup|copa|pokal|coupe|coppa|holder|winner|champion|title/i.test(rawNoteText);
              const noteText =
                isOutlierSlot && rawNoteText
                  ? `${rawNoteText} (domestic cup / title-holder berth)`
                  : isOutlierSlot
                    ? `${zoneLabel(row.zone!)} (domestic cup / title-holder berth)`
                    : rawNoteText;
              const formTitleFor = (entry: (typeof form)[number], position: number) => {
                const { result, match } = entry;
                const word = result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw';
                return match
                  ? `${result} · ${match.home ? 'vs' : 'at'} ${match.opponent} ${match.goalsFor}–${match.goalsAgainst} · ${dateLabel(match.date)}`
                  : `${word} (${position === 0 ? 'oldest' : position === form.length - 1 ? 'latest' : `match ${position + 1} of ${form.length}`})`;
              };
              const formDetail = form.some((entry) => entry.match) ? form.map(formTitleFor).join('; ') : '';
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
                    data-zone-end={zoneEnd ? 'true' : undefined}
                    data-zone-boundary={zoneBoundary ? 'true' : undefined}
                    onClick={(event) => {
                      if ((event.target as Element).closest('button')) return;
                      toggleExpanded();
                    }}
                  >
                    <span
                      role="cell"
                      className="lt-rank"
                      title={noteText || (row.zone ? zoneLabel(row.zone) : undefined)}
                    >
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
                        aria-controls={`standings-detail-${row.team.id}`}
                        onClick={toggleExpanded}
                      >
                        <span className="lt-full">{tableTeamName(row.team)}</span>
                        <span className="lt-short" aria-hidden="true">
                          {teamCode(row.team)}
                        </span>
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
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleFollow(row.team);
                          }}
                        >
                          <Star size={12} fill={followed ? 'currentColor' : 'none'} aria-hidden="true" />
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
                      title={formLetters.length ? `Oldest → latest: ${formLetters.join(' ')}` : undefined}
                      aria-label={
                        formLetters.length
                          ? `Form ${formLetters.join(' ')} · oldest first, latest last${formDetail ? `: ${formDetail}` : ''}`
                          : 'Form not available'
                      }
                    >
                      {form.length ? (
                        form.map(({ result, match }, position) => {
                          const pillTitle = formTitleFor({ result, match }, position);
                          return (
                            <i
                              key={`${row.team.id}-${position}`}
                              className={`form-${result.toLowerCase()}${position === form.length - 1 ? ' is-latest' : ''}`}
                              title={pillTitle}
                              aria-hidden="true"
                            >
                              {result}
                            </i>
                          );
                        })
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
                        id={`standings-detail-${row.team.id}`}
                        aria-colspan={6}
                        className={'league-table-detail' + (row.zone ? ` zone-${row.zone}` : '')}
                        aria-label={`${row.team.name} table breakdown`}
                      >
                        <div className="lt-detail-heading">
                          <strong className="lt-detail-name">{row.team.name}</strong>
                          {noteText && (
                            <p className="lt-note">
                              {row.zone && <i className="lt-zone-dot" aria-hidden="true" />}
                              <span>{noteText}</span>
                            </p>
                          )}
                        </div>
                        <div className="lt-breakdown">
                          <div>
                            <span>
                              <b>{stat(row.wins, 'Wins')}</b> Won
                            </span>
                            <span>
                              <b>{stat(row.draws, 'Draws')}</b> Drawn
                            </span>
                            <span>
                              <b>{stat(row.losses, 'Losses')}</b> Lost
                            </span>
                          </div>
                          <div>
                            <span>
                              <b>{stat(row.goalsFor, 'Goals scored')}</b> Scored
                            </span>
                            <span>
                              <b>{stat(row.goalsAgainst, 'Goals conceded')}</b> Conceded
                            </span>
                          </div>
                        </div>
                        {formLetters.length > 0 && (
                          <span className="lt-detail-form">Form: {formLetters.join(' ')}</span>
                        )}
                        {featured && onOpenMatch && (
                          <button
                            type="button"
                            id={matchLinkId}
                            className="lt-match-link"
                            onClick={() => onOpenMatch(featured.match, matchLinkId)}
                          >
                            <span className="lt-match-tag">{scoreStatusLabel(featured.match) || featured.label}</span>
                            <span className="lt-match-copy">
                              {featured.match.home.id === row.team.id
                                ? `vs ${featured.match.away.name}`
                                : `at ${featured.match.home.name}`}
                            </span>
                            <span className="lt-match-result">
                              {featured.match.status === 'scheduled'
                                ? `${relativeDay(featured.match.kickoff)} ${timeLabel(featured.match.kickoff)}`
                                : featured.match.homeScore != null && featured.match.awayScore != null
                                  ? `${featured.match.homeScore}–${featured.match.awayScore}`
                                  : null}
                            </span>
                            <ChevronRight size={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          {legendZones.length > 0 && (
            <ul className="lt-legend" aria-label="Table zones">
              {legendZones.map((zone) => (
                <li key={zone} className={`lt-legend-item zone-${zone}`}>
                  <i aria-hidden="true" />
                  {zoneLabel(zone)}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : settlement ? (
        <EmptyState
          title="Table unavailable"
          tone="warning"
          className="is-table-error"
          icon={<Trophy size={24} aria-hidden="true" />}
          description={settlement}
          action={retryButton('Retry')}
        />
      ) : table ? (
        <EmptyState
          title="No table yet"
          className="is-table-empty"
          icon={<Trophy size={24} aria-hidden="true" />}
          description={
            <>
              The {table.name || LEAGUE_NAMES(league)} table appears once the season’s matches are played.
              <span className="lt-empty-meta">Last checked {relativeAge(table.updatedAt)}.</span>
            </>
          }
          action={retryButton('Check again')}
        />
      ) : (
        <EmptyState
          title="Table unavailable"
          tone="warning"
          className="is-table-error"
          icon={<Trophy size={24} aria-hidden="true" />}
          description="The league table did not load."
          action={retryButton('Retry')}
        />
      )}
    </section>
  );
}
