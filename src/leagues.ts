import type { Competition, CompetitionSelection, CompetitionView } from './types';

export interface LeagueInfo {
  id: Competition;
  name: string;
  /** Stable ESPN provider key, also the per-league status key in snapshots. */
  slug: string;
  country: string;
  /** Compact code for narrow ticker chrome. */
  short: string;
  /** Top-five domestic league rather than a continental cup. */
  domestic: boolean;
}

// Mirrors the Rust catalog in src-tauri/src/league_expansion.rs. The provider
// test `frontend_catalog_matches_the_rust_catalog` fails if the slug or name of
// any league drifts between the two, because a mismatched slug would render an
// empty league instead of a data source.
export const LEAGUES: readonly LeagueInfo[] = [
  {
    id: 'premierLeague',
    name: 'Premier League',
    slug: 'eng.1',
    country: 'England',
    short: 'PL',
    domestic: true,
  },
  {
    id: 'championsLeague',
    name: 'Champions League',
    slug: 'uefa.champions',
    country: 'Europe',
    short: 'UCL',
    domestic: false,
  },
  {
    id: 'laLiga',
    name: 'La Liga',
    slug: 'esp.1',
    country: 'Spain',
    short: 'ESP',
    domestic: true,
  },
  {
    id: 'bundesliga',
    name: 'Bundesliga',
    slug: 'ger.1',
    country: 'Germany',
    short: 'GER',
    domestic: true,
  },
  {
    id: 'serieA',
    name: 'Serie A',
    slug: 'ita.1',
    country: 'Italy',
    short: 'ITA',
    domestic: true,
  },
  {
    id: 'ligue1',
    name: 'Ligue 1',
    slug: 'fra.1',
    country: 'France',
    short: 'FRA',
    domestic: true,
  },
];

const byId = new Map<Competition, LeagueInfo>(LEAGUES.map((league) => [league.id, league]));
const byLowerIdOrSlug = new Map<string, Competition>(
  LEAGUES.flatMap((league) => [
    [league.id.toLowerCase(), league.id],
    [league.slug.toLowerCase(), league.id],
  ]),
);

/** Resolves a persisted competition id or provider slug (any case, padded) to its id. */
function canonicalCompetition(entry: unknown): Competition | null {
  if (typeof entry !== 'string') return null;
  const key = entry.trim().toLowerCase();
  return key ? (byLowerIdOrSlug.get(key) ?? null) : null;
}

export const leagueInfo = (league: Competition): LeagueInfo => byId.get(league) ?? LEAGUES[0];

export const domesticLeagueIds = LEAGUES.filter((league) => league.domestic).map((league) => league.id);

export const ALL_COMPETITIONS: readonly Competition[] = LEAGUES.map((league) => league.id);

/**
 * Normalizes any persisted or legacy competition filter into its canonical form:
 * - `'all'` includes every supported competition (including future additions)
 * - legacy `'both'` migrates to `['premierLeague', 'championsLeague']`
 * - a single league stays a single `Competition` id
 * - 2..N-1 distinct leagues stay a registry-ordered `Competition[]`
 * - invalid or empty values default to `'premierLeague'`
 *
 * Ids and provider slugs are matched case-insensitively and ignoring padding.
 * Inside an array, `'all'` selects everything, `'both'` expands to its pair,
 * duplicates collapse, unknown entries drop, and the result is always in
 * registry order so equivalent views share one `competitionViewKey`.
 */
export function normalizeCompetitionView(view: CompetitionView | null | undefined): CompetitionSelection {
  if (typeof view === 'string') {
    const key = view.trim().toLowerCase();
    if (key === 'all') return 'all';
    if (key === 'both') return ['premierLeague', 'championsLeague'];
    return canonicalCompetition(view) ?? 'premierLeague';
  }
  if (Array.isArray(view)) {
    const picked = new Set<Competition>();
    for (const entry of view) {
      if (typeof entry === 'string') {
        const key = entry.trim().toLowerCase();
        if (key === 'all') return 'all';
        if (key === 'both') {
          picked.add('premierLeague');
          picked.add('championsLeague');
          continue;
        }
      }
      const id = canonicalCompetition(entry);
      if (id) picked.add(id);
    }
    const ordered = ALL_COMPETITIONS.filter((id) => picked.has(id));
    if (ordered.length === 0) return 'premierLeague';
    if (ordered.length === ALL_COMPETITIONS.length) return 'all';
    if (ordered.length === 1) return ordered[0];
    return ordered;
  }
  return 'premierLeague';
}

export function isAllCompetitions(view: CompetitionView | null | undefined): boolean {
  return normalizeCompetitionView(view) === 'all';
}

export function selectedCompetitions(view: CompetitionView | null | undefined): Competition[] {
  const normalized = normalizeCompetitionView(view);
  if (normalized === 'all') return [...ALL_COMPETITIONS];
  return Array.isArray(normalized) ? [...normalized] : [normalized];
}

export function singleCompetition(view: CompetitionView | null | undefined): Competition | null {
  const normalized = normalizeCompetitionView(view);
  return normalized !== 'all' && !Array.isArray(normalized) ? normalized : null;
}

export function competitionViewKey(view: CompetitionView | null | undefined): string {
  const normalized = normalizeCompetitionView(view);
  if (normalized === 'all') return 'all';
  return Array.isArray(normalized) ? normalized.join(',') : normalized;
}

/**
 * Toggles a single competition in the active multi-selection while preventing
 * an accidental empty selection when only one competition remains.
 */
export function toggleCompetitionSelection(
  current: CompetitionView | null | undefined,
  league: Competition,
): CompetitionSelection {
  const target = canonicalCompetition(league) ?? league;
  const currentList = selectedCompetitions(current);
  if (currentList.includes(target)) {
    if (currentList.length <= 1) return normalizeCompetitionView(current);
    return normalizeCompetitionView(currentList.filter((id) => id !== target));
  }
  return normalizeCompetitionView([...currentList, target]);
}

export function competitionSelectionLabel(view: CompetitionView | null | undefined): string {
  if (isAllCompetitions(view)) return 'All leagues';
  const selected = selectedCompetitions(view);
  if (selected.length === 1) return leagueInfo(selected[0]).name;
  return `${selected.length} leagues`;
}

export function competitionSelectionAccessibleName(view: CompetitionView | null | undefined): string {
  if (isAllCompetitions(view)) return 'Competition: All competitions';
  const selected = selectedCompetitions(view);
  if (selected.length === 1) return `Competition: ${leagueInfo(selected[0]).name}`;
  const names = selected.map((id) => leagueInfo(id).name).join(', ');
  return `Competition: ${selected.length} leagues (${names})`;
}

export function competitionSelectionSummary(view: CompetitionView | null | undefined): string {
  if (isAllCompetitions(view)) return 'All competitions';
  const selected = selectedCompetitions(view);
  if (selected.length === 1) return leagueInfo(selected[0]).name;
  return selected.map((id) => leagueInfo(id).name).join(', ');
}
