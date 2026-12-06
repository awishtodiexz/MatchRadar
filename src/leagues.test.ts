import { describe, expect, it } from 'vitest';
import { domesticLeagueIds, LEAGUES, leagueInfo } from './leagues';
import { competitionLeagues, competitionName, competitionSlug } from './freshness';

describe('league catalog', () => {
  it('lists the five domestic leagues and the Champions League exactly once', () => {
    expect(LEAGUES).toHaveLength(6);
    expect(new Set(LEAGUES.map((league) => league.id)).size).toBe(6);
    expect(new Set(LEAGUES.map((league) => league.slug)).size).toBe(6);
    expect(domesticLeagueIds).toEqual(['premierLeague', 'laLiga', 'bundesliga', 'serieA', 'ligue1']);
  });

  it('pins the provider slug that keys per-league status in a snapshot', () => {
    expect(Object.fromEntries(LEAGUES.map((league) => [league.id, league.slug]))).toEqual({
      premierLeague: 'eng.1',
      championsLeague: 'uefa.champions',
      laLiga: 'esp.1',
      bundesliga: 'ger.1',
      serieA: 'ita.1',
      ligue1: 'fra.1',
    });
  });

  it('names and slugs each league the same way everywhere the UI reads it', () => {
    for (const league of LEAGUES) {
      expect(competitionSlug(league.id)).toBe(league.slug);
      expect(competitionName(league.id)).toBe(league.name);
      expect(leagueInfo(league.id)).toBe(league);
      expect(league.name.trim()).not.toBe('');
      expect(league.country.trim()).not.toBe('');
    }
  });

  it('selects one league per view and keeps the original Premier League + Champions League pairing', () => {
    for (const league of LEAGUES) {
      expect(competitionLeagues(league.id)).toEqual([league.id]);
    }
    expect(competitionLeagues('both')).toEqual(['premierLeague', 'championsLeague']);
    // The unsaved default stays the Premier League.
    expect(competitionLeagues()).toEqual(['premierLeague']);
  });
});
