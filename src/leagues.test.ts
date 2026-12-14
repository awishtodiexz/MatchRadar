import { describe, expect, it } from 'vitest';
import {
  ALL_COMPETITIONS,
  competitionSelectionAccessibleName,
  competitionSelectionLabel,
  competitionSelectionSummary,
  competitionViewKey,
  domesticLeagueIds,
  LEAGUES,
  leagueInfo,
  normalizeCompetitionView,
  selectedCompetitions,
  toggleCompetitionSelection,
} from './leagues';
import { competitionLeagues, competitionName, competitionSlug } from './freshness';
import type { Competition, CompetitionView } from './types';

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

const asView = (value: unknown): CompetitionView => value as CompetitionView;

describe('normalizeCompetitionView', () => {
  it('defaults empty and invalid values to the Premier League', () => {
    for (const view of [null, undefined, '', 'bogus', 'eng', [], ['bogus'], ['', null, 42]] as unknown[]) {
      expect(normalizeCompetitionView(asView(view)), JSON.stringify(view)).toBe('premierLeague');
    }
  });

  it('accepts all and the legacy both pair in any case or padding', () => {
    expect(normalizeCompetitionView('all')).toBe('all');
    expect(normalizeCompetitionView(asView('ALL'))).toBe('all');
    expect(normalizeCompetitionView(asView(' all '))).toBe('all');
    expect(normalizeCompetitionView('both')).toEqual(['premierLeague', 'championsLeague']);
    expect(normalizeCompetitionView(asView(' Both '))).toEqual(['premierLeague', 'championsLeague']);
  });

  it('round-trips every single league id and resolves its provider slug', () => {
    for (const league of LEAGUES) {
      expect(normalizeCompetitionView(league.id)).toBe(league.id);
      expect(normalizeCompetitionView(asView(league.slug))).toBe(league.id);
      expect(normalizeCompetitionView(asView(` ${league.id.toUpperCase()} `))).toBe(league.id);
    }
    expect(leagueInfo(asView('bogus') as Competition)).toBe(LEAGUES[0]);
  });

  it('deduplicates saved arrays and returns them in registry order', () => {
    expect(normalizeCompetitionView(['serieA', 'premierLeague', 'serieA'])).toEqual(['premierLeague', 'serieA']);
    expect(normalizeCompetitionView(['laLiga', 'laLiga'])).toBe('laLiga');
    expect(normalizeCompetitionView(['ligue1', 'championsLeague', 'premierLeague'])).toEqual([
      'premierLeague',
      'championsLeague',
      'ligue1',
    ]);
    const shuffledAll = [...ALL_COMPETITIONS].reverse().concat('laLiga');
    expect(normalizeCompetitionView(shuffledAll)).toBe('all');
  });

  it('expands all and both inside arrays and drops unknown entries and slugs resolve', () => {
    expect(normalizeCompetitionView(asView(['all']))).toBe('all');
    expect(normalizeCompetitionView(asView(['all', 'laLiga']))).toBe('all');
    expect(normalizeCompetitionView(asView(['both']))).toEqual(['premierLeague', 'championsLeague']);
    expect(normalizeCompetitionView(asView(['both', 'laLiga']))).toEqual([
      'premierLeague',
      'championsLeague',
      'laLiga',
    ]);
    expect(normalizeCompetitionView(asView(['both', 'premierLeague']))).toEqual(['premierLeague', 'championsLeague']);
    expect(normalizeCompetitionView(asView([null, 'bogus', 'serieA', 42]))).toBe('serieA');
    expect(normalizeCompetitionView(asView(['fra.1', 'eng.1']))).toEqual(['premierLeague', 'ligue1']);
  });
});

describe('competitionViewKey determinism', () => {
  it('gives equivalent views one key regardless of order, duplicates or legacy form', () => {
    const pairKey = competitionViewKey('both');
    expect(pairKey).toBe('premierLeague,championsLeague');
    expect(competitionViewKey(['championsLeague', 'premierLeague'])).toBe(pairKey);
    expect(competitionViewKey(['premierLeague', 'championsLeague', 'premierLeague'])).toBe(pairKey);
    expect(competitionViewKey(asView(['uefa.champions', 'eng.1']))).toBe(pairKey);

    expect(competitionViewKey('all')).toBe('all');
    expect(competitionViewKey([...ALL_COMPETITIONS].reverse())).toBe('all');
    expect(competitionViewKey(asView(['all', 'serieA']))).toBe('all');

    expect(competitionViewKey(asView('fra.1'))).toBe(competitionViewKey('ligue1'));
    expect(competitionViewKey(null)).toBe(competitionViewKey('premierLeague'));
  });
});

describe('selectedCompetitions and toggleCompetitionSelection', () => {
  it('expands every normalized form to registry-ordered ids', () => {
    expect(selectedCompetitions('both')).toEqual(['premierLeague', 'championsLeague']);
    expect(selectedCompetitions('all')).toEqual([...ALL_COMPETITIONS]);
    expect(selectedCompetitions(['serieA', 'premierLeague', 'serieA'])).toEqual(['premierLeague', 'serieA']);
    expect(selectedCompetitions(asView(['fra.1']))).toEqual(['ligue1']);
  });

  it('toggles leagues on and off while preventing an empty selection', () => {
    expect(toggleCompetitionSelection('laLiga', 'laLiga')).toBe('laLiga');
    expect(toggleCompetitionSelection(['laLiga', 'laLiga'], 'laLiga')).toBe('laLiga');
    expect(toggleCompetitionSelection('laLiga', 'serieA')).toEqual(['laLiga', 'serieA']);
    expect(toggleCompetitionSelection('both', 'premierLeague')).toBe('championsLeague');
    expect(toggleCompetitionSelection(null, 'championsLeague')).toEqual(['premierLeague', 'championsLeague']);
  });

  it('leaves all when one league is toggled off and returns to all when it is toggled back on', () => {
    const five = toggleCompetitionSelection('all', 'premierLeague');
    expect(five).toEqual(['championsLeague', 'laLiga', 'bundesliga', 'serieA', 'ligue1']);
    expect(toggleCompetitionSelection(five, 'premierLeague')).toBe('all');
  });

  it('ignores an unknown league and resolves slug toggles', () => {
    expect(toggleCompetitionSelection('premierLeague', asView('bogus') as Competition)).toBe('premierLeague');
    expect(toggleCompetitionSelection('premierLeague', asView('fra.1') as Competition)).toEqual([
      'premierLeague',
      'ligue1',
    ]);
  });
});

describe('competition selection labels', () => {
  it('labels all, single and multi selections without depending on the input form', () => {
    expect(competitionSelectionLabel('all')).toBe('All leagues');
    expect(competitionSelectionLabel([...ALL_COMPETITIONS].reverse())).toBe('All leagues');
    expect(competitionSelectionLabel('championsLeague')).toBe('Champions League');
    expect(competitionSelectionLabel(asView('uefa.champions'))).toBe('Champions League');
    expect(competitionSelectionLabel('both')).toBe('2 leagues');
    expect(competitionSelectionLabel(['serieA', 'premierLeague', 'serieA'])).toBe('2 leagues');
    expect(competitionSelectionLabel(toggleCompetitionSelection('all', 'ligue1'))).toBe('5 leagues');
  });

  it('names the full subset for assistive technology and summaries', () => {
    expect(competitionSelectionAccessibleName('all')).toBe('Competition: All competitions');
    expect(competitionSelectionAccessibleName('ligue1')).toBe('Competition: Ligue 1');
    expect(competitionSelectionAccessibleName(['championsLeague', 'premierLeague'])).toBe(
      'Competition: 2 leagues (Premier League, Champions League)',
    );
    expect(competitionSelectionSummary('all')).toBe('All competitions');
    expect(competitionSelectionSummary(['serieA', 'laLiga'])).toBe('La Liga, Serie A');
  });
});
