import type { Match, Snapshot } from '../types';
import { defaults } from './fixtures';

// Synthetic fixtures for the four added domestic leagues. They mirror the shape
// the Rust provider returns and are intentionally unrelated to the shared
// Premier League fixtures, so a leaked match from another competition is
// visible as a failure rather than a coincidence.
const time = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();

export const plMatch: Match = {
  id: 'league-pl-1',
  league: 'premierLeague',
  competition: 'Premier League',
  home: { id: '359', name: 'Arsenal', short: 'ARS' },
  away: { id: '363', name: 'Chelsea', short: 'CHE' },
  homeScore: 1,
  awayScore: 1,
  kickoff: time(-1),
  status: 'live',
  detail: "67'",
};
export const uclMatch: Match = {
  id: 'league-ucl-1',
  league: 'championsLeague',
  competition: 'Champions League',
  home: { id: '86', name: 'Real Madrid', short: 'RMA' },
  away: { id: '133', name: 'Bayern Munich', short: 'FCB' },
  kickoff: time(6),
  status: 'scheduled',
  detail: 'Scheduled',
};
export const laLigaMatch: Match = {
  id: 'league-laliga-1',
  league: 'laLiga',
  competition: 'La Liga',
  home: { id: '83', name: 'Barcelona', short: 'BAR' },
  away: { id: '1068', name: 'Atletico Madrid', short: 'ATM' },
  kickoff: time(4),
  status: 'scheduled',
  detail: 'Scheduled',
};
export const bundesligaMatch: Match = {
  id: 'league-bundesliga-1',
  league: 'bundesliga',
  competition: 'Bundesliga',
  home: { id: '131', name: 'Bayer Leverkusen', short: 'B04' },
  away: { id: '114', name: 'RB Leipzig', short: 'RBL' },
  kickoff: time(5),
  status: 'scheduled',
  detail: 'Scheduled',
};
export const serieAMatch: Match = {
  id: 'league-seriea-1',
  league: 'serieA',
  competition: 'Serie A',
  home: { id: '110', name: 'Inter Milan', short: 'INT' },
  away: { id: '111', name: 'Juventus', short: 'JUV' },
  homeScore: 2,
  awayScore: 2,
  kickoff: time(-30),
  status: 'fulltime',
  detail: 'Full-time',
};
export const ligue1Match: Match = {
  id: 'league-ligue1-1',
  league: 'ligue1',
  competition: 'Ligue 1',
  home: { id: '160', name: 'Paris Saint-Germain', short: 'PSG' },
  away: { id: '176', name: 'Marseille', short: 'OM' },
  kickoff: time(8),
  status: 'scheduled',
  detail: 'Scheduled',
};

export const leagueMatches: Match[] = [plMatch, uclMatch, laLigaMatch, bundesligaMatch, serieAMatch, ligue1Match];

/** Every league reported a successful, current check unless a test overrides it. */
export const checkedLeagueStatus: Snapshot['leagueStatus'] = {
  'eng.1': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
  'uefa.champions': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
  'esp.1': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
  'ger.1': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
  'ita.1': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
  'fra.1': { updatedAt: time(0), fixtureUpdatedAt: time(0) },
};

export const leagueSnapshot = (overrides: Partial<Snapshot> = {}): Snapshot => ({
  matches: leagueMatches.map((match) => ({ ...match })),
  leagueStatus: structuredClone(checkedLeagueStatus),
  updatedAt: time(0),
  fixtureUpdatedAt: time(0),
  settings: { ...defaults },
  ...overrides,
});
