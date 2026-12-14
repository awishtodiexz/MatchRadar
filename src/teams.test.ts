import { describe, expect, it } from 'vitest';
import {
  allBundledClubs,
  championsLeagueClubs,
  clubMatchesSearch,
  clubs,
  competitionLogoCandidates,
  crestCandidates,
  searchText,
  tableTeamName,
} from './teams';

const combiner = (path: string) => `https://a.espncdn.com/combiner/i?img=${path}&w=256&h=256`;
const canonical = (id: string) => `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`;

describe('club crests', () => {
  it('keeps the bundled Premier League list at the current twenty clubs', () => {
    expect(clubs).toHaveLength(20);
    for (const name of ['Coventry City', 'Hull City', 'Ipswich Town']) {
      expect(clubs.some((team) => team.name === name)).toBe(true);
    }
    for (const name of ['Burnley', 'West Ham United', 'Wolverhampton Wanderers']) {
      expect(clubs.some((team) => team.name === name)).toBe(false);
    }
  });
  it('uses corrected canonical IDs for Fulham', () => {
    const club = clubs.find((team) => team.name === 'Fulham');
    expect(club?.id).toBe('370');
    expect(club && crestCandidates(club)).toEqual([combiner('/i/teamlogos/soccer/500/370.png'), canonical('370')]);
  });
  it('uses current canonical IDs for Champions League clubs whose ESPN IDs changed', () => {
    for (const [name, id] of [
      ['Slovan Bratislava', '521'],
      ['Bodø/Glimt', '2980'],
    ]) {
      const club = championsLeagueClubs.find((team) => team.name === name);
      expect(club?.id).toBe(id);
      expect(club && crestCandidates(club)).toEqual([combiner(`/i/teamlogos/soccer/500/${id}.png`), canonical(id)]);
    }
  });
  it('includes the current Champions League league-phase clubs missing from the bundled search list', () => {
    for (const [name, id] of [
      ['AEK Athens', '887'],
      ['AS Roma', '104'],
      ['Como', '2572'],
      ['Fenerbahçe', '436'],
      ['LASK Linz', '4411'],
      ['Lens', '175'],
      ['Real Betis', '244'],
      ['Sabah FK', '21922'],
      ['Slavia Prague', '494'],
      ['Viking FK', '510'],
    ]) {
      expect(championsLeagueClubs.find((team) => team.name === name)?.id).toBe(id);
    }
  });
  it('rejects untrusted and credential-bearing provider URLs', () => {
    expect(
      crestCandidates({ id: '370', name: 'Fulham', short: 'FUL', logo: 'https://user@a.espncdn.com/logo.png' }),
    ).toEqual([combiner('/i/teamlogos/soccer/500/370.png'), canonical('370')]);
    expect(
      crestCandidates({ id: 'custom', name: 'Club', short: 'CLB', logo: 'https://evil.example/logo.png' }),
    ).toEqual([]);
  });
  it('ignores a provider logo that belongs to another club', () => {
    expect(
      crestCandidates({
        id: '370',
        name: 'Fulham',
        short: 'FUL',
        logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/371.png',
      }),
    ).toEqual([combiner('/i/teamlogos/soccer/500/370.png'), canonical('370')]);
    expect(
      crestCandidates({
        id: '370',
        name: 'Fulham',
        short: 'FUL',
        logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/370.png',
      }),
    ).toEqual([combiner('/i/teamlogos/soccer/500/370.png'), canonical('370')]);
  });
  it('takes the small dark crest before the light and raw fallbacks without duplicates', () => {
    expect(
      crestCandidates(
        {
          id: '367',
          name: 'Tottenham Hotspur',
          short: 'TOT',
          logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/367.png',
        },
        'dark',
      ),
    ).toEqual([
      combiner('/i/teamlogos/soccer/500-dark/367.png'),
      combiner('/i/teamlogos/soccer/500/367.png'),
      canonical('367'),
    ]);
  });
});
describe('competition badges', () => {
  it('uses ESPN league logo ids for every supported competition', () => {
    for (const [league, id] of [
      ['premierLeague', '23'],
      ['championsLeague', '2'],
      ['laLiga', '15'],
      ['bundesliga', '10'],
      ['serieA', '12'],
      ['ligue1', '9'],
    ] as const) {
      expect(competitionLogoCandidates(league, 'light')).toEqual([
        `https://a.espncdn.com/i/leaguelogos/soccer/500/${id}.png`,
        `https://a.espncdn.com/i/leaguelogos/soccer/500-dark/${id}.png`,
      ]);
    }
  });
  it('prefers the dark badge variant in the dark theme and keeps a light fallback', () => {
    expect(competitionLogoCandidates('premierLeague', 'dark')).toEqual([
      'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/23.png',
      'https://a.espncdn.com/i/leaguelogos/soccer/500/23.png',
    ]);
  });
});

it('never shows one club under the name of another', () => {
  const club = (id: string, name: string) => ({ id, name, short: '' });
  expect(tableTeamName(club('133', 'Schalke 04'))).toBe('Schalke 04');
  expect(tableTeamName(club('2502', 'Nice'))).toBe('Nice');
  expect(tableTeamName(club('263', 'Aberdeen'))).toBe('Aberdeen');
  expect(clubMatchesSearch(club('133', 'Schalke 04'), 'bayern')).toBe(false);
});

it('offers every club of every domestic league before any match has loaded', () => {
  for (const name of ['Sevilla', 'Fiorentina', 'Nice', 'Schalke 04', 'Coventry City'])
    expect(allBundledClubs.filter((club) => club.name === name)).toHaveLength(1);
  const codes = allBundledClubs.map((club) => club.short);
  expect(new Set(codes).size).toBe(codes.length);
});

describe('searchText', () => {
  it('strips diacritics, including letters that do not decompose', () => {
    expect(searchText('Atlético')).toBe('atletico');
    expect(searchText('Málaga')).toBe('malaga');
    expect(searchText('Bodø/Glimt')).toBe('bodo glimt');
    expect(searchText('Fenerbahçe')).toBe('fenerbahce');
    expect(searchText('Borussia Mönchengladbach')).toBe('borussia monchengladbach');
    expect(searchText('Barış')).toBe('baris');
    expect(searchText('Æther Œuvre ß đ ð ł þ')).toBe('aether oeuvre ss d d l th');
    expect(searchText('İnter')).toBe('inter');
  });

  it('turns punctuation into single spaces and trims/collapses whitespace', () => {
    expect(searchText('St. Pauli')).toBe('st pauli');
    expect(searchText('Paris Saint-Germain')).toBe('paris saint germain');
    expect(searchText('  Man\u00a0  City ')).toBe('man city');
    expect(searchText("Nott'm Forest")).toBe('nott m forest');
  });

  it('is empty for empty, whitespace-only and punctuation-only input and is idempotent', () => {
    expect(searchText('')).toBe('');
    expect(searchText('   ')).toBe('');
    expect(searchText('---...')).toBe('');
    for (const value of ['Bodø/Glimt', '  Atlético  Madrid ', 'St. Pauli']) {
      expect(searchText(searchText(value))).toBe(searchText(value));
    }
  });
});

describe('clubMatchesSearch', () => {
  const club = (id: string, name: string, short = '') => ({ id, name, short });

  it('normalizes the needle itself, so raw typed queries match', () => {
    const atletico = club('1068', 'Atlético Madrid', 'ATM');
    for (const needle of ['Atlético', 'atletico', 'ATLETICO', '  atletico  madrid ', 'atm', 'ATM'])
      expect(clubMatchesSearch(atletico, needle), needle).toBe(true);
    expect(clubMatchesSearch(club('99', 'Málaga', 'MCF'), 'Málaga')).toBe(true);
    expect(clubMatchesSearch(club('99', 'Málaga', 'MCF'), 'malaga')).toBe(true);
    expect(clubMatchesSearch(club('436', 'Fenerbahçe', 'FEN'), 'Fenerbahçe')).toBe(true);
    expect(clubMatchesSearch(club('436', 'Fenerbahçe', 'FEN'), 'fenerbahce')).toBe(true);
    expect(clubMatchesSearch(club('268', 'Borussia Mönchengladbach', 'BMG'), 'mönchengladbach')).toBe(true);
    expect(clubMatchesSearch(club('268', 'Borussia Mönchengladbach', 'BMG'), 'Monchengladbach')).toBe(true);
    expect(clubMatchesSearch(club('132', 'FC Bayern München', 'FCB'), 'münchen')).toBe(true);
    expect(clubMatchesSearch(club('132', 'FC Bayern München', 'FCB'), 'fc bayern munchen')).toBe(true);
    expect(clubMatchesSearch(club('1', 'Barış FK', 'BAR'), 'Barış')).toBe(true);
    expect(clubMatchesSearch(club('1', 'Barış FK', 'BAR'), 'baris')).toBe(true);
  });

  it('matches through punctuation, spacing, codes and short table names', () => {
    const bodo = club('2980', 'Bodø/Glimt', 'BOD');
    for (const needle of ['Bodo/Glimt', 'bodø/glimt', 'bodo glimt', 'bodoglimt', 'BOD', 'Bodø'])
      expect(clubMatchesSearch(bodo, needle), needle).toBe(true);

    const stPauli = club('9999', 'St. Pauli', 'STP');
    for (const needle of ['St. Pauli', 'st pauli', 'stpauli', 'pauli'])
      expect(clubMatchesSearch(stPauli, needle), needle).toBe(true);

    const city = club('382', 'Manchester City', 'MCI');
    for (const needle of ['Man City', 'man city', 'man  city', 'city man', 'Manchester City', 'mci'])
      expect(clubMatchesSearch(city, needle), needle).toBe(true);

    const united = club('360', 'Manchester United', 'MUN');
    for (const needle of ['Man Utd', 'man utd', 'Manchester United', 'mun'])
      expect(clubMatchesSearch(united, needle), needle).toBe(true);

    const psg = club('160', 'Paris Saint-Germain', 'PSG');
    for (const needle of ['PSG', 'psg', 'saint-germain', 'saint germain', 'saintgermain', 'Paris Saint-Germain'])
      expect(clubMatchesSearch(psg, needle), needle).toBe(true);

    expect(clubMatchesSearch(club('86', 'Real Madrid', 'RMA'), 'real')).toBe(true);
    expect(clubMatchesSearch(club('86', 'Real Madrid', 'RMA'), 'Real')).toBe(true);
    expect(clubMatchesSearch(club('110', 'Inter Milan', 'INT'), 'Inter')).toBe(true);
    expect(clubMatchesSearch(club('110', 'Inter Milan', 'INT'), 'inter milan')).toBe(true);
  });

  it('accepts an already-normalized needle from existing callers', () => {
    const atletico = club('1068', 'Atlético Madrid', 'ATM');
    expect(clubMatchesSearch(atletico, searchText('Atlético'))).toBe(true);
    expect(clubMatchesSearch(atletico, searchText('  ATLÉTICO '))).toBe(true);
  });

  it('treats an empty or whitespace-only needle as no filter', () => {
    const arsenal = club('359', 'Arsenal', 'ARS');
    expect(clubMatchesSearch(arsenal, '')).toBe(true);
    expect(clubMatchesSearch(arsenal, '   ')).toBe(true);
    expect(clubMatchesSearch(arsenal, '---')).toBe(true);
  });

  it('does not match unrelated clubs', () => {
    expect(clubMatchesSearch(club('86', 'Real Madrid', 'RMA'), 'atletico')).toBe(false);
    expect(clubMatchesSearch(club('86', 'Real Madrid', 'RMA'), 'barcelona')).toBe(false);
    expect(clubMatchesSearch(club('382', 'Manchester City', 'MCI'), 'man utd')).toBe(false);
    expect(clubMatchesSearch(club('160', 'Paris Saint-Germain', 'PSG'), 'arsenal')).toBe(false);
    expect(clubMatchesSearch(club('133', 'Schalke 04'), 'bayern')).toBe(false);
  });
});

describe('tableTeamName label variants', () => {
  const club = (id: string, name: string) => ({ id, name, short: '' });

  it('resolves provider label variants by normalized label when the id is unknown', () => {
    expect(tableTeamName(club('custom-1', 'Paris Saint Germain'))).toBe('PSG');
    expect(tableTeamName(club('custom-2', 'FC Bayern Munchen'))).toBe('Bayern');
    expect(tableTeamName(club('custom-3', 'Bodo Glimt'))).toBe('Bodø/Glimt');
    expect(tableTeamName(club('custom-4', 'FK Bodo Glimt'))).toBe('Bodø/Glimt');
    expect(tableTeamName(club('custom-5', 'Deportivo Alaves'))).toBe('Alavés');
  });
});
