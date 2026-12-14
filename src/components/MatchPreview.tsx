import { useState } from 'react';
import type { Match, Team } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { Badge } from './WidgetUi';
import { ComparisonBar } from './ComparisonBar';
import { compareStatValues, statPolarity, type StatPolarity } from '../statComparison';
import { OverviewCard } from './OverviewCard';
import { shortPlayerName } from '../presentation';
import { teamCode } from '../teams';

type Leader = NonNullable<MatchSummary['leaders']>[number];
type FormGame = NonNullable<MatchSummary['form']>[string][number];
type Predictor = NonNullable<MatchSummary['predictor']>;

const formScore = (score: string, atHome: boolean, result?: string) => {
  const parts = score.split('-').map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return score;
  let [team, opp] = atHome ? [parts[0], parts[1]] : [parts[1], parts[0]];
  if ((result === 'W' && team < opp) || (result === 'L' && team > opp)) [team, opp] = [opp, team];
  return `${team}–${opp}`;
};

const formDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const formDayFull = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** Plain figures only: "1,024" and " 38 " parse; anything else (n/a, 12%, empty) is NaN and not comparable. */
const numeric = (value: unknown): number => {
  const text = String(value ?? '').replace(/[,\s]/g, '');
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
};

/**
 * ESPN leader values arrive as "Matches: 10, Goals: 9" or a bare "38". Pull out
 * the figure for the category and keep appearances as supporting context.
 */
export function leaderStat(category: string, value: string): { main: string; apps?: string } {
  const pairs = value.split(',').map((part) => part.split(':').map((piece) => piece.trim()));
  if (!pairs.every((pair) => pair.length === 2 && pair[0] && pair[1])) return { main: value };
  const wanted = category.toLowerCase();
  const own = pairs.find(([key]) => {
    const k = key.toLowerCase();
    return k === wanted || k.startsWith(wanted) || wanted.startsWith(k);
  });
  const apps = pairs.find(([key]) => /^(matches|appearances|apps|games)$/i.test(key));
  const main = own ?? pairs.find((pair) => pair !== apps) ?? pairs[0];
  return { main: main[1], apps: apps && apps !== main ? apps[1] : undefined };
}

const appsOf = (leader: Leader) => {
  const count = numeric(leader.apps ?? leaderStat(leader.category, leader.value).apps);
  return Number.isFinite(count) ? String(count) : undefined;
};

/** A leader's appearances: its own figure, else the same player's figure elsewhere on the team (by athleteId, or by name when there is no id). */
function resolveApps(leader: Leader, leaders: Leader[]): string | undefined {
  const own = appsOf(leader);
  if (own) return own;
  const id = leader.athleteId?.trim();
  return leaders
    .filter(
      (other) =>
        other !== leader &&
        other.teamId === leader.teamId &&
        (id ? other.athleteId?.trim() === id : other.name === leader.name),
    )
    .map(appsOf)
    .find(Boolean);
}

const share = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : NaN);

/** Whole-percent shares that always sum to 100; rounding drift goes to the largest segment. */
function predictorShares(predictor: Predictor | null | undefined): [number, number, number] | null {
  const raw = [share(predictor?.home), share(predictor?.draw), share(predictor?.away)];
  const total = raw.reduce((sum, value) => sum + value, 0);
  if (!predictor || !(total > 0) || !raw.every((value) => Number.isFinite(value))) return null;
  const exact = raw.map((value) => (value / total) * 100);
  const rounded = exact.map(Math.round);
  const largest = exact.indexOf(Math.max(...exact));
  rounded[largest] += 100 - rounded.reduce((sum, value) => sum + value, 0);
  return [rounded[0], rounded[1], rounded[2]];
}

const dayLabel = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? formDay.format(date) : undefined;
};

/** Full date for screen-reader labels; the visual tooltip keeps the short day so it clamps in the narrow card. */
const fullDayLabel = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? formDayFull.format(date) : undefined;
};

const tally = (games: FormGame[]) => {
  const count = (result: string) => games.filter((game) => game.result === result).length;
  return { w: count('W'), d: count('D'), l: count('L') };
};

function FormPill({
  game,
  latest,
  selected,
  onSelect,
}: {
  game: FormGame;
  latest: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const opponent = (game.opponent ?? '').trim() || 'Unknown opponent';
  const score = game.score ? formScore(game.score, game.atHome, game.result) : '';
  const day = dayLabel(game.date);
  const outcome = game.result === 'W' ? 'Win' : game.result === 'L' ? 'Loss' : 'Draw';
  const fixture = [score, `${game.atHome ? 'vs' : 'at'} ${opponent}`].filter(Boolean).join(' ');
  const summary = [fixture, day].filter(Boolean).join(' · ');
  // No native `title`: the in-flow tooltip below is the one tooltip, and unlike
  // a native title it clamps inside the narrow card instead of painting over
  // neighbouring content. Keyboard focus and selection reveal the same details.
  return (
    <button
      type="button"
      className={
        'form-pill ' + game.result.toLowerCase() + (latest ? ' is-latest' : '') + (selected ? ' is-selected' : '')
      }
      aria-pressed={selected}
      aria-label={[
        `${outcome} ${game.atHome ? 'against' : 'at'} ${opponent}`,
        score,
        fullDayLabel(game.date),
        latest ? 'most recent match' : undefined,
      ]
        .filter(Boolean)
        .join(', ')}
      onClick={onSelect}
    >
      {game.result}
      <span className="form-tip" role="tooltip">
        {summary}
        <em>
          {outcome} · {game.atHome ? 'Home' : 'Away'}
          {latest ? ' · Latest' : ''}
        </em>
      </span>
    </button>
  );
}

function chronologicalForm(games: FormGame[]): FormGame[] {
  if (games.length < 2) return games;
  const times = games.map((game) => (game.date ? Date.parse(game.date) : NaN));
  if (times.every((t) => Number.isFinite(t)))
    return games
      .map((game, index) => ({ game, time: times[index] }))
      .sort((a, b) => a.time - b.time)
      .map((entry) => entry.game);
  const valid = times.filter((t) => Number.isFinite(t));
  if (valid.length >= 2 && valid[0] > valid[valid.length - 1]) return games.slice().reverse();
  return games;
}

function FormRow({ team, games: rawGames }: { team: Team; games: FormGame[] }) {
  const games = chronologicalForm(rawGames);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  // A retained selection can outlive a shorter games list (data refresh), so
  // fall back to the latest match instead of indexing past the end.
  const selected = selectedIndex != null && selectedIndex < games.length ? selectedIndex : null;
  const shown = selected != null ? games[selected] : games[games.length - 1];
  const showingLatest = selected == null || selected === games.length - 1;
  const { w, d, l } = tally(games);
  const shownDay = shown ? dayLabel(shown.date) : undefined;
  const lastText = shown
    ? `${showingLatest ? 'Last: ' : shownDay ? `${shownDay}: ` : ''}${shown.score ? `${formScore(shown.score, shown.atHome, shown.result)} ` : ''}${shown.atHome ? 'vs' : 'at'} ${shown.opponent}`
    : '';
  const recordLabel = `${w} ${w === 1 ? 'win' : 'wins'}, ${d} ${d === 1 ? 'draw' : 'draws'}, ${l} ${l === 1 ? 'loss' : 'losses'}`;
  return (
    <div className="form-row">
      <div className="form-row-top">
        <div className="form-team">
          <Badge team={team} fallback={false} />
          <strong title={team.name}>{team.name}</strong>
        </div>
        <div className="form-pills">
          {games.map((game, index) => (
            <FormPill
              key={`${game.opponentId}-${index}`}
              game={game}
              latest={index === games.length - 1}
              selected={selected === index}
              onSelect={() => setSelectedIndex(selected === index ? null : index)}
            />
          ))}
        </div>
      </div>
      <div className="form-row-meta">
        {shown ? (
          <small className="form-last" title={lastText}>
            {lastText}
          </small>
        ) : (
          <span />
        )}
        <small className="form-record" aria-label={recordLabel}>
          {w}W {d}D {l}L
        </small>
      </div>
    </div>
  );
}

const LEADER_STAT_KEYS: Record<string, string> = {
  saves: 'saves',
  shots: 'totalShots',
  'shots on target': 'shotsOnTarget',
  passes: 'totalPasses',
  tackles: 'totalTackles',
  interceptions: 'interceptions',
  clearances: 'totalClearance',
  fouls: 'foulsCommitted',
  'yellow cards': 'yellowCards',
  'red cards': 'redCards',
  chances: 'shotAssists',
};

const LEADER_POLARITY: Record<string, StatPolarity> = {
  goals: 'higher',
  assists: 'higher',
  shots: 'higher',
  'shots on target': 'higher',
  chances: 'higher',
  saves: 'higher',
  tackles: 'higher',
  interceptions: 'higher',
  'duels won': 'higher',
  'aerials won': 'higher',
  passes: 'neutral',
  clearances: 'neutral',
  duels: 'neutral',
  fouls: 'neutral',
  'yellow cards': 'neutral',
  'red cards': 'neutral',
};

function leaderPolarity(category: string): StatPolarity {
  return LEADER_POLARITY[category.trim().toLowerCase()] ?? statPolarity(category);
}

function confirmedZeroForLeader(category: string, teamId: string, match: Match, data: MatchSummary | null): boolean {
  if (match.status === 'scheduled') return false;
  const normalized = category.trim().toLowerCase();
  if (normalized === 'goals') {
    const score = teamId === match.home.id ? match.homeScore : match.awayScore;
    return score === 0;
  }
  const statKey = LEADER_STAT_KEYS[normalized];
  if (!statKey) return false;
  const stat = data?.statistics.find((entry) => entry.teamId === teamId && entry.name === statKey);
  if (!stat) return false;
  return numeric(stat.value) === 0;
}

function LeaderSide({
  leader,
  side,
  leading,
  figure,
  apps,
  zeroConfirmed = false,
}: {
  leader?: Leader;
  side: 'home' | 'away';
  leading: boolean;
  figure: string;
  apps?: string;
  zeroConfirmed?: boolean;
}) {
  if (!leader) {
    if (zeroConfirmed) {
      return (
        <>
          <div className={'leader-player ' + side}>
            <span className="leader-zero" aria-hidden="true">
              —
            </span>
            <span className="sr-only">No player recorded</span>
          </div>
          <b className={'leader-value ' + side}>0</b>
        </>
      );
    }
    return (
      <>
        <div className={'leader-player ' + side}>
          <span className="leader-missing" aria-hidden="true">
            —
          </span>
          <span className="sr-only"> not available</span>
        </div>
        <b className={'leader-value ' + side + ' is-missing'}>
          <span aria-hidden="true">—</span>
          <span className="sr-only">Statistic unavailable</span>
        </b>
      </>
    );
  }
  const meta = apps ? `${apps} ${apps === '1' ? 'app' : 'apps'}` : '';
  const name = (leader.name ?? '').trim() || 'Unknown player';
  return (
    <>
      <div className={'leader-player ' + side}>
        <strong title={name}>{shortPlayerName(name)}</strong>
        {meta ? <small>{meta}</small> : null}
      </div>
      <b className={'leader-value ' + side + (leading ? ' is-leading' : '')}>{figure || '—'}</b>
    </>
  );
}

export function MatchPreview({
  match,
  data,
  subdued = false,
}: {
  match: Match;
  data: MatchSummary | null;
  subdued?: boolean;
}) {
  const teams = [match.home, match.away];
  const kickoffMs = Date.parse(match.kickoff);
  const preMatchGames = (teamId: string): FormGame[] => {
    const raw = data?.form?.[teamId] ?? [];
    if (!Number.isFinite(kickoffMs)) return raw;
    return raw.filter((game) => {
      const gameMs = game.date ? Date.parse(game.date) : NaN;
      return !Number.isFinite(gameMs) || gameMs < kickoffMs;
    });
  };
  const formTeams = teams.filter((team) => preMatchGames(team.id).length > 0);
  // The feed carried a form section but nothing survived the cutoff (or the
  // section arrived empty): say so instead of silently dropping the card.
  // No form section at all keeps the card hidden, as before.
  const formSectionPresent = data?.form != null;
  const leaders = data?.leaders ?? [];
  const categories = [
    ...new Set(
      leaders.filter((leader) => teams.some((team) => team.id === leader.teamId)).map((leader) => leader.category),
    ),
  ].slice(0, 4);
  const rows = categories.map((category) => ({
    category,
    home: leaders.find((leader) => leader.teamId === match.home.id && leader.category === category),
    away: leaders.find((leader) => leader.teamId === match.away.id && leader.category === category),
  }));
  // Appearances are shown on every row or on none, so the figures stay comparable.
  const shown = rows.flatMap((row) => [row.home, row.away]).filter((leader): leader is Leader => !!leader);
  const appsFor = new Map(shown.map((leader) => [leader, resolveApps(leader, leaders)]));
  const withApps = shown.length > 0 && shown.every((leader) => appsFor.get(leader));
  // Only ESPN's own projection is shown. Rust can also derive shares from bookmaker
  // odds (source 'odds'), but a betting price is not a forecast and is not displayed.
  const shares = data?.predictor?.source === 'espn' ? predictorShares(data.predictor) : null;
  return (
    <>
      {shares && match.status === 'scheduled' && data?.predictor && (
        <OverviewCard title="Matchup predictor" label="Matchup predictor" note="ESPN projection">
          <div className="predictor-labels">
            <span className="predictor-home">
              <Badge team={match.home} fallback={false} />
              <b>{teamCode(match.home)}</b>
              <strong>{shares[0]}%</strong>
            </span>
            <span className="predictor-draw">
              Draw <strong>{shares[1]}%</strong>
            </span>
            <span className="predictor-away">
              <strong>{shares[2]}%</strong>
              <b>{teamCode(match.away)}</b>
              <Badge team={match.away} fallback={false} />
            </span>
          </div>
          <div
            className="predictor-bar"
            role="img"
            aria-label={`${match.home.name} ${shares[0]}%, draw ${shares[1]}%, ${match.away.name} ${shares[2]}%`}
          >
            <i className="home" style={{ flexGrow: shares[0], minWidth: shares[0] ? 2 : 0 }} />
            <i className="draw" style={{ flexGrow: shares[1], minWidth: shares[1] ? 2 : 0 }} />
            <i className="away" style={{ flexGrow: shares[2], minWidth: shares[2] ? 2 : 0 }} />
          </div>
        </OverviewCard>
      )}
      {(formTeams.length > 0 || formSectionPresent) && (
        <OverviewCard
          title={match.status === 'scheduled' ? 'Form' : 'Pre-match form'}
          note="All comps · oldest → latest"
          label={match.status === 'scheduled' ? 'Form' : 'Pre-match form'}
          className={subdued ? 'is-subdued' : ''}
        >
          {formTeams.length > 0 ? (
            <>
              <span className="sr-only">
                Results run oldest first, left to right; the rightmost pill is the most recent match.
              </span>
              <div className="form-list">
                {formTeams.map((team) => (
                  <FormRow key={team.id} team={team} games={preMatchGames(team.id)} />
                ))}
              </div>
            </>
          ) : (
            <p className="ov-empty">No recent form available</p>
          )}
        </OverviewCard>
      )}
      {!!categories.length && (
        <OverviewCard
          title="Team leaders"
          note={
            match.status === 'scheduled'
              ? [
                  match.competition,
                  data?.seasonName?.match(/\b\d{4}[-–/]\d{2,4}\b/)?.[0]?.replace(/[-/]/g, '–') ?? 'This season',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'This match'
          }
          label="Team leaders"
          className={subdued ? 'is-subdued' : ''}
        >
          <div className="leader-teams" aria-hidden="true">
            <span>
              <Badge team={match.home} fallback={false} />
              <b>{teamCode(match.home)}</b>
            </span>
            <span>
              <b>{teamCode(match.away)}</b>
              <Badge team={match.away} fallback={false} />
            </span>
          </div>
          <ul className="leader-rows">
            {rows.map(({ category, home, away }) => {
              const homeZero = !home && confirmedZeroForLeader(category, match.home.id, match, data);
              const awayZero = !away && confirmedZeroForLeader(category, match.away.id, match, data);
              const homeValue = home ? numeric(leaderStat(category, home.value).main) : homeZero ? 0 : NaN;
              const awayValue = away ? numeric(leaderStat(category, away.value).main) : awayZero ? 0 : NaN;
              const polarity = leaderPolarity(category);
              const comparison = compareStatValues(
                Number.isFinite(homeValue) ? homeValue : null,
                Number.isFinite(awayValue) ? awayValue : null,
                polarity,
              );
              const homeLeads = comparison.winner === 'home';
              const awayLeads = comparison.winner === 'away';
              const bar = comparison.comparable && homeValue + awayValue > 0;
              return (
                <li key={category} className="leader-row">
                  <LeaderSide
                    leader={home}
                    side="home"
                    leading={homeLeads}
                    figure={home ? leaderStat(category, home.value).main : ''}
                    apps={withApps && home ? appsFor.get(home) : undefined}
                    zeroConfirmed={homeZero}
                  />
                  <span className="leader-category">{category}</span>
                  <LeaderSide
                    leader={away}
                    side="away"
                    leading={awayLeads}
                    figure={away ? leaderStat(category, away.value).main : ''}
                    apps={withApps && away ? appsFor.get(away) : undefined}
                    zeroConfirmed={awayZero}
                  />
                  {bar && <ComparisonBar comparison={comparison} className="leader-bar" />}
                </li>
              );
            })}
          </ul>
        </OverviewCard>
      )}
    </>
  );
}
