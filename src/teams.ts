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
  ['256', 'Celtic', 'CLT'],
  ['570', 'Club Brugge', 'BRU'],
  ['493', 'Shakhtar Donetsk', 'SHK'],
  ['2790', 'Red Bull Salzburg', 'SAL'],
  ['3746', 'Sturm Graz', 'STG'],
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

export const domesticClubs: Partial<Record<Competition, Team[]>> = {
  premierLeague: clubs,
  laLiga: [
    ['96', 'Alavés', 'ALA'],
    ['93', 'Athletic Club', 'ATH'],
    ['1068', 'Atlético Madrid', 'ATM'],
    ['83', 'Barcelona', 'BAR'],
    ['85', 'Celta Vigo', 'CEL'],
    ['90', 'Deportivo', 'DEP'],
    ['3751', 'Elche', 'ELC'],
    ['88', 'Espanyol', 'ESP'],
    ['2922', 'Getafe', 'GET'],
    ['1538', 'Levante', 'LEV'],
    ['99', 'Málaga', 'MCF'],
    ['97', 'Osasuna', 'OSA'],
    ['87', 'Racing Santander', 'RAC'],
    ['101', 'Rayo Vallecano', 'RAY'],
    ['244', 'Real Betis', 'BET'],
    ['86', 'Real Madrid', 'RMA'],
    ['89', 'Real Sociedad', 'RSO'],
    ['243', 'Sevilla', 'SEV'],
    ['94', 'Valencia', 'VAL'],
    ['102', 'Villarreal', 'VIL'],
  ].map(([id, name, short]) => ({ id, name, short })),
  bundesliga: [
    ['598', '1. FC Union Berlin', 'FCU'],
    ['131', 'Bayer Leverkusen', 'B04'],
    ['132', 'Bayern Munich', 'BAY'],
    ['124', 'Borussia Dortmund', 'BVB'],
    ['268', 'Borussia Mönchengladbach', 'BMG'],
    ['125', 'Eintracht Frankfurt', 'SGE'],
    ['3841', 'FC Augsburg', 'FCA'],
    ['122', 'FC Cologne', 'KOE'],
    ['127', 'Hamburg SV', 'HSV'],
    ['2950', 'Mainz', 'M05'],
    ['11420', 'RB Leipzig', 'RBL'],
    ['126', 'SC Freiburg', 'SCF'],
    ['3307', 'SC Paderborn 07', 'PAD'],
    ['10388', 'SV Elversberg', 'ELV'],
    ['133', 'Schalke 04', 'S04'],
    ['7911', 'TSG Hoffenheim', 'TSG'],
    ['134', 'VfB Stuttgart', 'VFB'],
    ['137', 'Werder Bremen', 'SVW'],
  ].map(([id, name, short]) => ({ id, name, short })),
  serieA: [
    ['103', 'AC Milan', 'ACM'],
    ['104', 'AS Roma', 'ROM'],
    ['105', 'Atalanta', 'ATA'],
    ['107', 'Bologna', 'BOL'],
    ['2925', 'Cagliari', 'CAG'],
    ['2572', 'Como', 'COM'],
    ['109', 'Fiorentina', 'FIO'],
    ['4057', 'Frosinone', 'FRO'],
    ['3263', 'Genoa', 'GEN'],
    ['110', 'Inter Milan', 'INT'],
    ['111', 'Juventus', 'JUV'],
    ['112', 'Lazio', 'LAZ'],
    ['113', 'Lecce', 'LEC'],
    ['4007', 'Monza', 'MZA'],
    ['114', 'Napoli', 'NAP'],
    ['115', 'Parma', 'PAR'],
    ['3997', 'Sassuolo', 'SAS'],
    ['239', 'Torino', 'TOR'],
    ['118', 'Udinese', 'UDI'],
    ['17530', 'Venezia', 'VEN'],
  ].map(([id, name, short]) => ({ id, name, short })),
  ligue1: [
    ['172', 'AJ Auxerre', 'AUX'],
    ['174', 'AS Monaco', 'MON'],
    ['7868', 'Angers', 'ANG'],
    ['6997', 'Brest', 'BRS'],
    ['3236', 'Le Havre AC', 'HAC'],
    ['2697', 'Le Mans', 'MNS'],
    ['175', 'Lens', 'LEN'],
    ['166', 'Lille', 'LIL'],
    ['273', 'Lorient', 'LOR'],
    ['167', 'Lyon', 'LYO'],
    ['176', 'Marseille', 'OM'],
    ['2502', 'Nice', 'NIC'],
    ['6851', 'Paris FC', 'PFC'],
    ['160', 'Paris Saint-Germain', 'PSG'],
    ['169', 'Stade Rennais', 'REN'],
    ['180', 'Strasbourg', 'STR'],
    ['179', 'Toulouse', 'TOU'],
    ['170', 'Troyes', 'TRY'],
  ].map(([id, name, short]) => ({ id, name, short })),
};

export const allBundledClubs: Team[] = [
  ...new Map([...Object.values(domesticClubs).flat(), ...championsLeagueClubs].map((club) => [club.id, club])).values(),
];

// 256px leaves the final downscale to the browser: at 96px the combiner's own
// resize pre-blurs fine crest detail, so small badges (18px table, ~35px hero)
// render mushy even though 96px nominally exceeds their size at 2x DPI. 256px
// covers the largest badge (38px) beyond 3x DPI while staying far lighter than
// the raw 500px asset (~35KB+), which matters for a list of match cards.
const crestSize = 256;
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

// ESPN league logo ids returned by site.api.espn.com/.../scoreboard (500 + 500-dark).
const competitionLogoIds: Record<Competition, string> = {
  premierLeague: '23',
  championsLeague: '2',
  laLiga: '15',
  bundesliga: '10',
  serieA: '12',
  ligue1: '9',
};

export function competitionLogoCandidates(league: Competition, theme: 'dark' | 'light' = 'dark'): string[] {
  const id = competitionLogoIds[league];
  if (!id) return [];
  const base = `/i/leaguelogos/soccer/500/${id}.png`;
  const dark = `/i/leaguelogos/soccer/500-dark/${id}.png`;
  // Six competitions x two variants: serve the raw 500px assets and let the
  // browser do the single high-quality downscale to mark size. The combiner's
  // own resize softens pictogram detail (the same double-downscale that
  // blurred club crests at 96px), and at twelve files the extra bytes are
  // negligible next to 132 club crests.
  return (theme === 'dark' ? [dark, base] : [base, dark]).map((path) => `https://a.espncdn.com${path}`);
}

const clubCodes = new Map(allBundledClubs.map((club) => [club.id, club.short]));
// ESPN abbreviates both Manchester clubs as "MAN" in some feeds; known clubs use
// their unambiguous three-letter code, anything else keeps the provider's.
export const teamCode = (team: Team) => clubCodes.get(team.id) ?? team.short;

export const searchText = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/đ/g, 'd')
    .replace(/ð/g, 'd')
    .replace(/ł/g, 'l')
    .replace(/þ/g, 'th')
    .replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const tableNameOverrides = new Map<string, string>([
  ['306', 'Hull'],
  ['331', 'Brighton'],
  ['349', 'Bournemouth'],
  ['357', 'Leeds'],
  ['360', 'Man Utd'],
  ['361', 'Newcastle'],
  ['367', 'Tottenham'],
  ['371', 'West Ham'],
  ['373', 'Ipswich'],
  ['380', 'Wolves'],
  ['382', 'Man City'],
  ['388', 'Coventry'],
  ['393', "Nott'm Forest"],
  ['110', 'Inter'],
  ['124', 'Dortmund'],
  ['125', 'Frankfurt'],
  ['131', 'Leverkusen'],
  ['132', 'Bayern'],
  ['142', 'Feyenoord'],
  ['134', 'Stuttgart'],
  ['148', 'PSV'],
  ['160', 'PSG'],
  ['174', 'Monaco'],
  ['436', 'Fenerbahçe'],
  ['493', 'Shakhtar'],
  ['521', 'S. Bratislava'],
  ['909', 'Copenhagen'],
  ['1068', 'Atlético'],
  ['2250', 'Sporting'],
  ['2290', 'Crvena Zvezda'],
  ['2790', 'Salzburg'],
  ['2980', 'Bodø/Glimt'],
]);
const tableNameByLabel = new Map<string, string>([
  ['afc bournemouth', 'Bournemouth'],
  ['brighton & hove albion', 'Brighton'],
  ['coventry city', 'Coventry'],
  ['hull city', 'Hull'],
  ['ipswich town', 'Ipswich'],
  ['leeds united', 'Leeds'],
  ['leicester city', 'Leicester'],
  ['manchester city', 'Man City'],
  ['manchester united', 'Man Utd'],
  ['newcastle united', 'Newcastle'],
  ['nottingham forest', "Nott'm Forest"],
  ['sheffield united', 'Sheffield Utd'],
  ['tottenham hotspur', 'Tottenham'],
  ['west ham united', 'West Ham'],
  ['wolverhampton wanderers', 'Wolves'],
  ['internazionale', 'Inter'],
  ['inter milan', 'Inter'],
  ['hellas verona', 'Verona'],
  ['atlético madrid', 'Atlético'],
  ['atletico madrid', 'Atlético'],
  ['deportivo alavés', 'Alavés'],
  ['deportivo alaves', 'Alavés'],
  ['real valladolid', 'Valladolid'],
  ['rayo vallecano', 'Rayo'],
  ['bayern munich', 'Bayern'],
  ['fc bayern münchen', 'Bayern'],
  ['borussia dortmund', 'Dortmund'],
  ['borussia mönchengladbach', "M'gladbach"],
  ['borussia monchengladbach', "M'gladbach"],
  ['bayer leverkusen', 'Leverkusen'],
  ['eintracht frankfurt', 'Frankfurt'],
  ['vfb stuttgart', 'Stuttgart'],
  ['tsg hoffenheim', 'Hoffenheim'],
  ['1. fc heidenheim', 'Heidenheim'],
  ['1. fsv mainz 05', 'Mainz'],
  ['fc augsburg', 'Augsburg'],
  ['sc freiburg', 'Freiburg'],
  ['vfl wolfsburg', 'Wolfsburg'],
  ['vfl bochum', 'Bochum'],
  ['werder bremen', 'Bremen'],
  ['holstein kiel', 'Kiel'],
  ['paris saint-germain', 'PSG'],
  ['as monaco', 'Monaco'],
  ['olympique de marseille', 'Marseille'],
  ['olympique marseille', 'Marseille'],
  ['olympique lyonnais', 'Lyon'],
  ['rc strasbourg alsace', 'Strasbourg'],
  ['as saint-étienne', 'St-Étienne'],
  ['as saint-etienne', 'St-Étienne'],
  ['stade brestois', 'Brest'],
  ['stade brestois 29', 'Brest'],
  ['stade rennais', 'Rennes'],
  ['stade rennais fc', 'Rennes'],
  ['stade de reims', 'Reims'],
  ['estac troyes', 'Troyes'],
  ['aj auxerre', 'Auxerre'],
  ['angers sco', 'Angers'],
  ['fc nantes', 'Nantes'],
  ['le havre ac', 'Le Havre'],
  ['ogc nice', 'Nice'],
  ['rc lens', 'Lens'],
  ['losc lille', 'Lille'],
  ['montpellier hsc', 'Montpellier'],
  ['toulouse fc', 'Toulouse'],
  ['slovan bratislava', 'S. Bratislava'],
  ['red bull salzburg', 'Salzburg'],
  ['shakhtar donetsk', 'Shakhtar'],
  ['fc copenhagen', 'Copenhagen'],
  ['sporting cp', 'Sporting'],
  ['psv eindhoven', 'PSV'],
  ['fenerbahce', 'Fenerbahçe'],
  ['fenerbahçe', 'Fenerbahçe'],
  ['bodo/glimt', 'Bodø/Glimt'],
  ['fk bodo/glimt', 'Bodø/Glimt'],
  ['bodø/glimt', 'Bodø/Glimt'],
]);
const tableNameByNormalizedLabel = new Map<string, string>();
for (const [label, name] of tableNameByLabel) {
  const key = searchText(label);
  if (key && !tableNameByNormalizedLabel.has(key)) tableNameByNormalizedLabel.set(key, name);
}

export const tableTeamName = (team: Team) =>
  tableNameOverrides.get(team.id) ??
  tableNameByLabel.get(team.name.trim().toLowerCase()) ??
  tableNameByNormalizedLabel.get(searchText(team.name)) ??
  team.name;

export const queryMatchesText = (value: string, needle: string) => {
  const haystack = searchText(value);
  const query = searchText(needle);
  return haystack.includes(query) || haystack.replace(/ /g, '').includes(query.replace(/ /g, ''));
};

export const clubMatchesSearch = (club: Team, needle: string) => {
  const query = searchText(needle);
  if (!query) return true;
  const tokens = query.split(' ');
  return [club.name, tableTeamName(club), teamCode(club), club.short].some((value) => {
    const haystack = searchText(value);
    return queryMatchesText(value, query) || tokens.every((token) => haystack.includes(token));
  });
};
