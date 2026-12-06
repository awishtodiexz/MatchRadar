import type { Competition, Team } from './types';

export const clubs: Team[] = [
  ['359', 'Arsenal', 'ARS'],
  ['363', 'Chelsea', 'CHE'],
  ['364', 'Liverpool', 'LIV'],
  ['382', 'Manchester City', 'MCI'],
  ['360', 'Manchester United', 'MUN'],
  ['367', 'Tottenham Hotspur', 'TOT'],
  ['368', 'Everton', 'EVE'],
  ['362', 'Aston Villa', 'AVL'],
  ['361', 'Newcastle United', 'NEW'],
  ['331', 'Brighton & Hove Albion', 'BHA'],
  ['384', 'Crystal Palace', 'CRY'],
  ['370', 'Fulham', 'FUL'],
  ['337', 'Brentford', 'BRE'],
  ['393', 'Nottingham Forest', 'NFO'],
  ['357', 'Leeds United', 'LEE'],
  ['366', 'Sunderland', 'SUN'],
  ['349', 'Bournemouth', 'BOU'],
  ['388', 'Coventry City', 'COV'],
  ['306', 'Hull City', 'HUL'],
  ['373', 'Ipswich Town', 'IPS'],
].map(([id, name, short]) => ({ id, name, short }));

export const legacyPremierLeagueClubs: Team[] = [
  ['380', 'Wolverhampton Wanderers', 'WOL'],
  ['371', 'West Ham United', 'WHU'],
  ['379', 'Burnley', 'BUR'],
].map(([id, name, short]) => ({ id, name, short }));

export const championsLeagueClubs: Team[] = [
  ['86', 'Real Madrid', 'RMA'],
  ['83', 'Barcelona', 'BAR'],
  ['1068', 'Atlético Madrid', 'ATM'],
  ['93', 'Athletic Club', 'ATH'],
  ['102', 'Villarreal', 'VIL'],
  ['9812', 'Girona', 'GIR'],
  ['244', 'Real Betis', 'BET'],
  ['132', 'Bayern Munich', 'BAY'],
  ['124', 'Borussia Dortmund', 'BVB'],
  ['131', 'Bayer Leverkusen', 'B04'],
  ['11420', 'RB Leipzig', 'RBL'],
  ['125', 'Eintracht Frankfurt', 'SGE'],
  ['134', 'VfB Stuttgart', 'VFB'],
  ['160', 'Paris Saint-Germain', 'PSG'],
  ['174', 'AS Monaco', 'MON'],
  ['176', 'Marseille', 'OM'],
  ['166', 'Lille', 'LIL'],
  ['175', 'Lens', 'LEN'],
  ['6997', 'Brest', 'BRS'],
  ['110', 'Inter Milan', 'INT'],
  ['103', 'AC Milan', 'ACM'],
  ['111', 'Juventus', 'JUV'],
  ['114', 'Napoli', 'NAP'],
  ['105', 'Atalanta', 'ATA'],
  ['107', 'Bologna', 'BOL'],
  ['104', 'AS Roma', 'ROM'],
  ['2572', 'Como', 'COM'],
  ['1929', 'Benfica', 'SLB'],
  ['2250', 'Sporting CP', 'SCP'],
  ['437', 'Porto', 'POR'],
  ['148', 'PSV Eindhoven', 'PSV'],
  ['139', 'Ajax', 'AJX'],
  ['142', 'Feyenoord', 'FEY'],
  ['256', 'Celtic', 'CEL'],
  ['570', 'Club Brugge', 'BRU'],
  ['493', 'Shakhtar Donetsk', 'SHK'],
  ['2790', 'Red Bull Salzburg', 'SAL'],
  ['474', 'Sturm Graz', 'STU'],
  ['4411', 'LASK Linz', 'LAS'],
  ['597', 'Dinamo Zagreb', 'DZG'],
  ['433', 'Sparta Prague', 'SPA'],
  ['494', 'Slavia Prague', 'SLA'],
  ['2290', 'Crvena Zvezda', 'CZV'],
  ['2722', 'Young Boys', 'YB'],
  ['521', 'Slovan Bratislava', 'SLO'],
  ['432', 'Galatasaray', 'GAL'],
  ['436', 'Fenerbahçe', 'FEN'],
  ['435', 'Olympiacos', 'OLY'],
  ['887', 'AEK Athens', 'AEK'],
  ['2980', 'Bodø/Glimt', 'BOD'],
  ['510', 'Viking FK', 'VIK'],
  ['909', 'FC Copenhagen', 'FCK'],
  ['21922', 'Sabah FK', 'SAB'],
].map(([id, name, short]) => ({ id, name, short }));

export const allBundledClubs: Team[] = [...clubs, ...championsLeagueClubs];

// 96px covers the largest badge (38px) at 2x DPI. The raw 500px asset is ~35KB,
// the combiner version ~4-9KB, which matters for a list of match cards.
const crestSize = 96;
const combined = (path: string) => `https://a.espncdn.com/combiner/i?img=${path}&w=${crestSize}&h=${crestSize}`;

// A crest must identify the same team. ESPN logo files are named by team id,
// so a shuffled or malformed response cannot make a club wear another badge.
function crestBelongsTo(url: URL, id: string): boolean {
  if (!/^\d+$/.test(id)) return false;
  const file = url.pathname.split('/').pop() ?? '';
  const stem = file.split('.')[0];
  return stem === id || stem.startsWith(`${id}-`);
}

export function crestCandidates(team: Team, theme: 'dark' | 'light' = 'light'): string[] {
  const urls: string[] = [];
  if (/^\d+$/.test(team.id)) {
    urls.push(combined(`/i/teamlogos/soccer/500${theme === 'dark' ? '-dark' : ''}/${team.id}.png`));
    if (theme === 'dark') urls.push(combined(`/i/teamlogos/soccer/500/${team.id}.png`));
  }
  if (team.logo) {
    try {
      const url = new URL(team.logo);
      if (
        url.protocol === 'https:' &&
        url.hostname === 'a.espncdn.com' &&
        !url.username &&
        !url.password &&
        !url.port &&
        crestBelongsTo(url, team.id)
      )
        urls.push(url.href);
    } catch {
      /* Invalid provider URLs use the canonical crest. */
    }
  }
  if (/^\d+$/.test(team.id)) urls.push(`https://a.espncdn.com/i/teamlogos/soccer/500/${team.id}.png`);
  return [...new Set(urls)];
}

// ESPN league logo ids: 23 = English Premier League, 2 = UEFA Champions League.
// The other domestic leagues have no bundled mark yet, so they fall back to the
// generic league glyph instead of a guessed ESPN id.
const competitionLogoIds: Partial<Record<Competition, string>> = { premierLeague: '23', championsLeague: '2' };

export function competitionLogoCandidates(league: Competition, theme: 'dark' | 'light' = 'dark'): string[] {
  const id = competitionLogoIds[league];
  if (!id) return [];
  const base = `/i/leaguelogos/soccer/500/${id}.png`;
  const dark = `/i/leaguelogos/soccer/500-dark/${id}.png`;
  return (theme === 'dark' ? [dark, base] : [base, dark]).map(combined);
}

const clubCodes = new Map(allBundledClubs.map((club) => [club.id, club.short]));
// ESPN abbreviates both Manchester clubs as "MAN" in some feeds; known clubs use
// their unambiguous three-letter code, anything else keeps the provider's.
export const teamCode = (team: Team) => clubCodes.get(team.id) ?? team.short;

const tableNameOverrides = new Map<string, string>([
  ['331', 'Brighton'],
  ['349', 'Bournemouth'],
  ['357', 'Leeds'],
  ['360', 'Man Utd'],
  ['361', 'Newcastle'],
  ['367', 'Tottenham'],
  ['371', 'West Ham'],
  ['380', 'Wolves'],
  ['382', 'Man City'],
  ['393', "Nott'm Forest"],
  ['110', 'Inter'],
  ['124', 'Dortmund'],
  ['125', 'Frankfurt'],
  ['131', 'Leverkusen'],
  ['148', 'PSV'],
  ['160', 'PSG'],
  ['436', 'Fenerbahçe'],
  ['493', 'Shakhtar'],
  ['909', 'Copenhagen'],
  ['1068', 'Atlético'],
  ['2250', 'Sporting'],
  ['2290', 'Crvena Zvezda'],
  ['2790', 'Salzburg'],
  ['2980', 'Bodø/Glimt'],
]);
const tableNameByLabel = new Map<string, string>([
  ['afc bournemouth', 'Bournemouth'],
  ['leeds united', 'Leeds'],
  ['tottenham hotspur', 'Tottenham'],
  ['newcastle united', 'Newcastle'],
  ['manchester united', 'Man Utd'],
  ['internazionale', 'Inter'],
  ['inter milan', 'Inter'],
  ['atlético madrid', 'Atlético'],
  ['atletico madrid', 'Atlético'],
  ['fenerbahce', 'Fenerbahçe'],
  ['fenerbahçe', 'Fenerbahçe'],
  ['bodo/glimt', 'Bodø/Glimt'],
  ['fk bodo/glimt', 'Bodø/Glimt'],
  ['bodø/glimt', 'Bodø/Glimt'],
]);
export const tableTeamName = (team: Team) =>
  tableNameOverrides.get(team.id) ?? tableNameByLabel.get(team.name.trim().toLowerCase()) ?? team.name;

export const searchText = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ø/g, 'o')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const clubMatchesSearch = (club: Team, needle: string) =>
  [club.name, tableTeamName(club), teamCode(club), club.short].some((value) => searchText(value).includes(needle));
