import type { Competition, LeagueTable, StandingsRow } from '../types';

// Standings payloads for the leagues the picker adds, in the shape the
// `get_standings` bridge serializes from the provider: camelCase rows, ESPN club
// ids, the provider's own note text and the zone the Rust path classifies it
// into. Club ids follow the ESPN ids the other fixtures already use, so a row
// from another league is unmistakable rather than a coincidence.
type Line = [
  id: string,
  name: string,
  short: string,
  wins: number,
  draws: number,
  losses: number,
  goalsFor: number,
  goalsAgainst: number,
  note: string | null,
  zone: StandingsRow['zone'],
];

// A played matchday, so every line adds up: wins + draws + losses = PLAYED and
// points = 3 * wins + draws, which is what the provider reports.
const PLAYED = 12;

const row = (
  [id, name, short, wins, draws, losses, goalsFor, goalsAgainst, note, zone]: Line,
  index: number,
): StandingsRow => ({
  team: { id, name, short, logo: null },
  rank: index + 1,
  played: PLAYED,
  wins,
  draws,
  losses,
  goalsFor,
  goalsAgainst,
  goalDifference: goalsFor - goalsAgainst,
  points: wins * 3 + draws,
  note,
  zone,
});

const table = (
  league: Competition,
  name: string,
  season: string,
  lines: Line[],
  updatedAt = '2026-11-30T12:00:00Z',
): LeagueTable => ({
  league,
  name,
  season,
  updatedAt,
  stale: false,
  error: null,
  rows: lines.map(row),
});

// A complete twenty-club league, including the relegation places, so the zone
// legend and the qualifying rows are exercised with the added competition.
export const laLigaTable = table('laLiga', 'Spanish LALIGA', '2026-27 Spanish LALIGA', [
  ['83', 'Barcelona', 'BAR', 10, 1, 1, 32, 11, 'Champions League', 'ucl'],
  ['86', 'Real Madrid', 'RMA', 9, 2, 1, 28, 10, 'Champions League', 'ucl'],
  ['1068', 'Atlético Madrid', 'ATM', 8, 3, 1, 22, 8, 'Champions League', 'ucl'],
  ['94', 'Villarreal', 'VIL', 7, 3, 2, 24, 15, 'Champions League', 'ucl'],
  ['93', 'Athletic Club', 'ATH', 6, 4, 2, 18, 12, 'Europa League', 'uel'],
  ['244', 'Real Betis', 'BET', 5, 5, 2, 19, 14, 'Conference League', 'uecl'],
  ['89', 'Real Sociedad', 'RSO', 5, 3, 4, 17, 15, null, null],
  ['243', 'Sevilla', 'SEV', 5, 2, 5, 16, 17, null, null],
  ['9812', 'Girona', 'GIR', 4, 4, 4, 18, 19, null, null],
  ['85', 'Celta Vigo', 'CEL', 4, 3, 5, 15, 16, null, null],
  ['101', 'Rayo Vallecano', 'RAY', 3, 5, 4, 12, 14, null, null],
  ['97', 'Osasuna', 'OSA', 3, 4, 5, 13, 17, null, null],
  ['292', 'Getafe', 'GET', 3, 4, 5, 10, 13, null, null],
  ['84', 'Mallorca', 'MLL', 3, 3, 6, 10, 15, null, null],
  ['263', 'Deportivo Alavés', 'ALA', 3, 3, 6, 11, 17, null, null],
  ['88', 'Espanyol', 'ESP', 2, 5, 5, 11, 17, null, null],
  ['95', 'Valencia', 'VAL', 2, 4, 6, 12, 20, null, null],
  ['275', 'Las Palmas', 'LPA', 2, 3, 7, 11, 22, 'Relegation - LALIGA', 'relegation'],
  ['2502', 'Real Valladolid', 'VLL', 2, 2, 8, 9, 24, 'Relegation - LALIGA', 'relegation'],
  ['17534', 'Leganés', 'LEG', 1, 4, 7, 8, 21, 'Relegation - LALIGA', 'relegation'],
]);

// Leading slice of each table: enough rows to identify the league, no more.
export const bundesligaTable = table('bundesliga', 'German Bundesliga', '2026-27 German Bundesliga', [
  ['131', 'Bayer Leverkusen', 'B04', 9, 2, 1, 29, 13, 'Champions League', 'ucl'],
  ['133', 'Bayern Munich', 'FCB', 8, 3, 1, 31, 12, 'Champions League', 'ucl'],
  ['114', 'RB Leipzig', 'RBL', 7, 3, 2, 24, 14, 'Champions League', 'ucl'],
]);

export const serieATable = table('serieA', 'Italian Serie A', '2026-27 Italian Serie A', [
  ['110', 'Inter Milan', 'INT', 9, 2, 1, 26, 10, 'Champions League', 'ucl'],
  ['111', 'Juventus', 'JUV', 8, 3, 1, 21, 9, 'Champions League', 'ucl'],
  ['103', 'AC Milan', 'MIL', 7, 2, 3, 22, 15, 'Champions League', 'ucl'],
]);

export const ligue1Table = table('ligue1', 'French Ligue 1', '2026-27 French Ligue 1', [
  ['160', 'Paris Saint-Germain', 'PSG', 10, 1, 1, 30, 10, 'Champions League', 'ucl'],
  ['176', 'Marseille', 'OM', 8, 2, 2, 23, 13, 'Champions League', 'ucl'],
  ['174', 'Monaco', 'MON', 7, 3, 2, 21, 14, 'Champions League', 'ucl'],
]);

// The shipped pair stays in the fixture set so a test can prove an added league
// never borrows the Premier League's rows, and that the pair still works.
export const premierLeagueTable = table('premierLeague', 'English Premier League', '2026-27 English Premier League', [
  ['359', 'Arsenal', 'ARS', 9, 2, 1, 28, 9, 'Champions League', 'ucl'],
  ['379', 'Burnley', 'BUR', 2, 2, 8, 9, 24, 'Relegation - Championship', 'relegation'],
]);

export const championsLeagueTable = table('championsLeague', 'UEFA Champions League', '2026-27 UEFA Champions League', [
  ['86', 'Real Madrid', 'RMA', 5, 0, 1, 14, 6, 'Round of 16', 'ucl'],
  ['133', 'Bayern Munich', 'FCB', 4, 1, 1, 12, 7, 'Round of 16', 'ucl'],
]);

export const standingsByLeague: Partial<Record<Competition, LeagueTable>> = {
  premierLeague: premierLeagueTable,
  championsLeague: championsLeagueTable,
  laLiga: laLigaTable,
  bundesliga: bundesligaTable,
  serieA: serieATable,
  ligue1: ligue1Table,
};

// A provider answer with no rows left: the season has not produced a table yet.
export const emptyTable = (league: Competition, name: string): LeagueTable => ({
  league,
  name,
  season: '2026-27',
  updatedAt: '2026-11-30T12:00:00Z',
  stale: false,
  error: null,
  rows: [],
});
