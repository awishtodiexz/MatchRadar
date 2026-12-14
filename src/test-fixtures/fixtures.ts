import type { Match, Settings, Snapshot } from '../types';
import { clubs } from '../teams';
export { clubs } from '../teams';
export const defaults: Settings = {
  matchAlerts: {},
  favorites: ['359', '363', '364', '382', '360', '367'],
  // Shared fixtures model an install that already finished first-run setup.
  onboardingCompleted: true,
  followedOnly: false,
  compact: false,
  alwaysOnTop: true,
  startHidden: false,
  reducedMotion: false,
  singleKeyShortcuts: true,
  opacity: 96,
  theme: 'dark',
  competitionView: 'premierLeague',
  reminders: true,
  reminderMinutes: 15,
  starts: true,
  goals: false,
};
const namedClub = (name: string, fallback: Match['home']) => clubs.find((club) => club.name === name) ?? fallback;
const fixtureClubs = [
  namedClub('Arsenal', { id: '359', name: 'Arsenal', short: 'ARS' }),
  namedClub('Chelsea', { id: '363', name: 'Chelsea', short: 'CHE' }),
  namedClub('Liverpool', { id: '364', name: 'Liverpool', short: 'LIV' }),
  namedClub('Manchester City', { id: '382', name: 'Manchester City', short: 'MCI' }),
  namedClub('Manchester United', { id: '360', name: 'Manchester United', short: 'MUN' }),
  namedClub('Tottenham Hotspur', { id: '367', name: 'Tottenham Hotspur', short: 'TOT' }),
  namedClub('Everton', { id: '368', name: 'Everton', short: 'EVE' }),
  namedClub('Aston Villa', { id: '362', name: 'Aston Villa', short: 'AVL' }),
  namedClub('Newcastle United', { id: '361', name: 'Newcastle United', short: 'NEW' }),
  namedClub('Brighton & Hove Albion', { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' }),
  { id: '380', name: 'Wolverhampton Wanderers', short: 'WOL' },
  { id: '371', name: 'West Ham United', short: 'WHU' },
  namedClub('Crystal Palace', { id: '384', name: 'Crystal Palace', short: 'CRY' }),
  namedClub('Fulham', { id: '370', name: 'Fulham', short: 'FUL' }),
  namedClub('Brentford', { id: '337', name: 'Brentford', short: 'BRE' }),
];
const time = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(20, 0, 0, 0);
  return date.toISOString();
};
const pl = (m: Omit<Match, 'league'>): Match => ({ ...m, league: 'premierLeague' });
const plMatches: Array<Omit<Match, 'league'>> = [
  {
    id: 'demo-1',
    home: fixtureClubs[0],
    away: fixtureClubs[1],
    homeScore: 2,
    awayScore: 1,
    kickoff: time(-1),
    status: 'live',
    detail: '67′',
    competition: 'Premier League',
  },
  {
    id: 'demo-2',
    home: fixtureClubs[2],
    away: fixtureClubs[8],
    homeScore: 0,
    awayScore: 0,
    kickoff: time(-1),
    status: 'halftime',
    detail: 'Half-time',
    competition: 'Premier League',
  },
  {
    id: 'demo-3',
    home: fixtureClubs[3],
    away: fixtureClubs[4],
    kickoff: time(0.25),
    status: 'scheduled',
    detail: 'Scheduled',
    competition: 'Premier League',
  },
  {
    id: 'demo-4',
    home: fixtureClubs[5],
    away: fixtureClubs[7],
    kickoff: tomorrow(),
    status: 'scheduled',
    detail: 'Scheduled',
    competition: 'Premier League',
  },
  {
    id: 'demo-5',
    home: fixtureClubs[9],
    away: fixtureClubs[6],
    homeScore: 1,
    awayScore: 1,
    kickoff: time(-4),
    status: 'fulltime',
    detail: 'Full-time',
    competition: 'Premier League',
  },
  {
    id: 'demo-6',
    home: fixtureClubs[10],
    away: fixtureClubs[11],
    kickoff: time(48),
    status: 'postponed',
    detail: 'Postponed',
    competition: 'Premier League',
  },
  {
    id: 'demo-7',
    home: fixtureClubs[12],
    away: fixtureClubs[13],
    homeScore: 0,
    awayScore: 0,
    kickoff: time(-1),
    status: 'live',
    detail: "21'",
    competition: 'Premier League',
  },
  {
    id: 'demo-8',
    home: fixtureClubs[14],
    away: fixtureClubs[11],
    homeScore: 4,
    awayScore: 3,
    kickoff: time(-28),
    status: 'fulltime',
    detail: 'Full-time',
    competition: 'Premier League',
  },
  {
    id: 'demo-9',
    home: fixtureClubs[13],
    away: fixtureClubs[8],
    homeScore: 0,
    awayScore: 0,
    kickoff: time(-52),
    status: 'fulltime',
    detail: 'Full-time',
    competition: 'Premier League',
  },
  {
    id: 'demo-10',
    home: fixtureClubs[6],
    away: fixtureClubs[10],
    kickoff: time(54),
    status: 'cancelled',
    detail: 'Cancelled',
    competition: 'Premier League',
  },
  {
    id: 'demo-11',
    home: fixtureClubs[5],
    away: fixtureClubs[6],
    homeScore: 0,
    awayScore: 0,
    kickoff: time(-2),
    status: 'suspended',
    detail: 'Suspended',
    competition: 'Premier League',
  },
  {
    id: 'demo-12',
    home: fixtureClubs[11],
    away: fixtureClubs[12],
    kickoff: time(72),
    status: 'unknown',
    detail: 'Status unavailable',
    competition: 'Premier League',
  },
];
export const mockMatches: Match[] = plMatches.map(pl);
const uclTeam = { id: '86', name: 'Real Madrid', short: 'RMA' };
const uclTeam2 = { id: '133', name: 'Bayern Munich', short: 'FCB' };
export const uclMatch: Match = {
  id: 'ucl-demo-1',
  league: 'championsLeague',
  competition: 'Champions League',
  home: uclTeam,
  away: uclTeam2,
  kickoff: time(6),
  status: 'scheduled',
  detail: 'Scheduled',
};
export const uclArsenalMatch: Match = {
  id: 'ucl-demo-2',
  league: 'championsLeague',
  competition: 'Champions League',
  home: fixtureClubs[0],
  away: { id: '133', name: 'Bayern Munich', short: 'FCB' },
  kickoff: time(5),
  status: 'scheduled',
  detail: 'Scheduled',
};
export const mockSnapshot: Snapshot = { matches: mockMatches, updatedAt: new Date().toISOString(), settings: defaults };
export const mockSnapshotWithUcl: Snapshot = { ...mockSnapshot, matches: [...mockMatches, uclMatch] };
// A brand-new install: nothing followed, first-run onboarding still pending.
export const firstRunSnapshot: Snapshot = {
  ...mockSnapshot,
  settings: { ...defaults, favorites: [], favoriteClubs: {}, onboardingCompleted: false },
};
