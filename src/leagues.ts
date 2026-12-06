import type { Competition } from './types';

export interface LeagueInfo {
  id: Competition;
  name: string;
  /** Stable ESPN provider key, also the per-league status key in snapshots. */
  slug: string;
  country: string;
  /** Compact label for narrow widget chrome. */
  short: string;
  /** Top-five domestic league rather than a continental cup. */
  domestic: boolean;
}

// Mirrors the Rust catalog in src-tauri/src/league_expansion.rs. The provider
// test `frontend_catalog_matches_the_rust_catalog` fails if the slug or name of
// any league drifts between the two, because a mismatched slug would render an
// empty league instead of a data source.
export const LEAGUES: readonly LeagueInfo[] = [
  { id: 'premierLeague', name: 'Premier League', slug: 'eng.1', country: 'England', short: 'PL', domestic: true },
  {
    id: 'championsLeague',
    name: 'Champions League',
    slug: 'uefa.champions',
    country: 'Europe',
    short: 'UCL',
    domestic: false,
  },
  { id: 'laLiga', name: 'La Liga', slug: 'esp.1', country: 'Spain', short: 'ESP', domestic: true },
  { id: 'bundesliga', name: 'Bundesliga', slug: 'ger.1', country: 'Germany', short: 'GER', domestic: true },
  { id: 'serieA', name: 'Serie A', slug: 'ita.1', country: 'Italy', short: 'ITA', domestic: true },
  { id: 'ligue1', name: 'Ligue 1', slug: 'fra.1', country: 'France', short: 'FRA', domestic: true },
];

const byId = new Map<Competition, LeagueInfo>(LEAGUES.map((league) => [league.id, league]));

export const leagueInfo = (league: Competition): LeagueInfo => byId.get(league) ?? LEAGUES[0];

export const domesticLeagueIds = LEAGUES.filter((league) => league.domestic).map((league) => league.id);
