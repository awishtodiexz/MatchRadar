type Status = 'scheduled' | 'live' | 'halftime' | 'fulltime' | 'postponed' | 'cancelled' | 'suspended' | 'unknown';
export type Competition = 'premierLeague' | 'championsLeague' | 'laLiga' | 'bundesliga' | 'serieA' | 'ligue1';
export type CompetitionSelection = Competition | 'all' | Competition[];
/** Persisted competition filter; legacy `'both'` is migrated on read to `['premierLeague', 'championsLeague']`. */
export type CompetitionView = CompetitionSelection | 'both';
export type GlobalShortcutPreset = 'Ctrl+Shift+M' | 'Ctrl+Alt+M' | 'Alt+Shift+M' | 'Off';
export type TemperatureUnit = 'celsius' | 'fahrenheit';
export type TimeFormat = 'system' | '12h' | '24h';
export type FixtureGrouping = 'kickoff' | 'competition';
export const TEXT_SIZES = [100, 125, 150] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export interface Team {
  id: string;
  name: string;
  short: string;
  logo?: string | null;
}
export interface FormMatch {
  result: 'W' | 'D' | 'L';
  opponent: string;
  home: boolean;
  goalsFor: number;
  goalsAgainst: number;
  date: string;
}
export interface StandingsRow {
  team: Team;
  rank: number;
  played: number | null;
  wins: number | null;
  draws: number | null;
  losses: number | null;
  goalsFor: number | null;
  goalsAgainst: number | null;
  goalDifference: number | null;
  points: number | null;
  note?: string | null;
  zone?: 'ucl' | 'uel' | 'uecl' | 'playoff' | 'relegationPlayoff' | 'relegation' | 'eliminated' | string | null;
  form?: Array<'W' | 'D' | 'L'>;
  formMatches?: Array<FormMatch | null>;
}
export interface LeagueTable {
  league: Competition;
  name: string;
  season?: string | null;
  updatedAt: string;
  stale: boolean;
  error?: string | null;
  rows: StandingsRow[];
}
type ScoreboardEventKind = 'goal' | 'own-goal' | 'penalty-scored' | 'red-card' | 'second-yellow-card';
export interface ScoreboardEvent {
  id: string;
  kind: ScoreboardEventKind | string;
  teamId: string;
  player?: string | null;
  minute: string;
  seconds: number;
  ownGoal: boolean;
  penalty: boolean;
  shootout: boolean;
}
export interface Match {
  id: string;
  league: Competition;
  home: Team;
  away: Team;
  homeScore?: number | null;
  awayScore?: number | null;
  shootout?: { home: number; away: number } | null;
  /** Players sent off per side; missing when the feed did not report cards. */
  redCards?: { home: number; away: number } | null;
  clockSeconds?: number | null;
  period?: number | null;
  scoreboardEvents?: ScoreboardEvent[] | null;
  kickoff: string;
  status: Status;
  detail: string;
  competition: string;
  leg?: string | null;
  aggregate?: string | null;
  scoreStale?: boolean;
  scoreUpdatedAt?: string | null;
}
interface MatchAlert {
  enabled: boolean;
  expiresAt: string;
}
interface LeagueStatus {
  fixtureUpdatedAt?: string | null;
  updatedAt?: string | null;
  fixtureError?: string | null;
  scoreError?: string | null;
  recentUpdatedAt?: string | null;
  recentError?: string | null;
  recentRetryAt?: string | null;
}
export interface LeagueResults {
  updatedAt?: string | null;
  error?: string | null;
}
export interface Settings {
  matchAlerts: Record<string, MatchAlert>;
  favorites: string[];
  favoriteClubs?: Record<string, Team>;
  onboardingCompleted?: boolean;
  followedOnly: boolean;
  compact: boolean;
  alwaysOnTop: boolean;
  startHidden: boolean;
  closeToTray?: boolean;
  hideHintShown?: boolean;
  reducedMotion: boolean;
  singleKeyShortcuts: boolean;
  opacity: number;
  theme: 'dark' | 'light' | 'system';
  temperatureUnit?: TemperatureUnit;
  timeFormat?: TimeFormat;
  fixtureGrouping?: FixtureGrouping;
  textSize?: TextSize;
  competitionView: CompetitionView;
  reminders: boolean;
  reminderMinutes: number;
  starts: boolean;
  goals: boolean;
  halfTime?: boolean;
  fullTime?: boolean;
  redCards?: boolean;
  notificationSound?: boolean;
  liveEventHighlights?: boolean;
  followedOnlyHighlights?: boolean;
  globalShortcut?: GlobalShortcutPreset;
}
export interface Snapshot {
  matches: Match[];
  leagueStatus?: Record<string, LeagueStatus>;
  updatedAt?: string | null;
  fixtureUpdatedAt?: string | null;
  fixtureError?: string | null;
  scoreError?: string | null;
  error?: string | null;
  partial?: boolean;
  refreshing?: boolean;
  rateLimitedUntil?: string | null;
  settings: Settings;
}
