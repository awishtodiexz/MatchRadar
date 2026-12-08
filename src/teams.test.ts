import { describe, expect, it } from 'vitest';
import {
  allBundledClubs,
  championsLeagueClubs,
  clubMatchesSearch,
  clubs,
  competitionLogoCandidates,
  crestCandidates,
  tableTeamName,
} from './teams';

const combiner = (path: string) => `https://a.espncdn.com/combiner/i?img=${path}&w=96&h=96`;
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
        combiner(`/i/leaguelogos/soccer/500/${id}.png`),
        combiner(`/i/leaguelogos/soccer/500-dark/${id}.png`),
      ]);
    }
  });
  it('prefers the dark badge variant in the dark theme and keeps a light fallback', () => {
    expect(competitionLogoCandidates('premierLeague', 'dark')).toEqual([
      combiner('/i/leaguelogos/soccer/500-dark/23.png'),
      combiner('/i/leaguelogos/soccer/500/23.png'),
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
