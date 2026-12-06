import { describe, expect, it } from 'vitest';
import { matchesView } from './matchViews';
import { teamCode } from './teams';
import type { Match, Team } from './types';

// Followed-club identity is the provider team id. Short codes are labels, not
// keys: two clubs can share one across competitions, and only a canonical id
// says two team objects are the same club. These tests pin that rule so no
// later change quietly re-keys follow state on a name or an abbreviation.
const kickoff = '2099-01-01T20:00:00Z';
const match = (id: string, league: Match['league'], home: Team, away: Team): Match => ({
  id,
  league,
  home,
  away,
  kickoff,
  status: 'scheduled',
  detail: 'Scheduled',
  competition: league === 'premierLeague' ? 'Premier League' : 'Champions League',
});
const followedOnly = (matches: Match[], favorites: string[]) => matchesView(matches, 'All', favorites, true);

const arsenal: Team = { id: '359', name: 'Arsenal', short: 'ARS' };
const chelsea: Team = { id: '363', name: 'Chelsea', short: 'CHE' };
// Synthetic club that reuses Arsenal's abbreviation under its own provider id.
const rivalWithSharedShort: Team = { id: '9501', name: 'Ashford Rangers', short: 'ARS' };
const realMadrid: Team = { id: '86', name: 'Real Madrid', short: 'RMA' };

const plArsenal = match('pl-1', 'premierLeague', arsenal, chelsea);
const uclSharedShort = match('ucl-1', 'championsLeague', rivalWithSharedShort, realMadrid);
const uclArsenal = match('ucl-2', 'championsLeague', arsenal, realMadrid);

describe('followed club identity', () => {
  it('keeps two clubs that collide on a short code on separate follow state', () => {
    const favorites = ['359'];
    const rows = followedOnly([plArsenal, uclSharedShort], favorites);

    expect(rows).toEqual([plArsenal]);
    expect(rows.some((row) => row.home.id === rivalWithSharedShort.id)).toBe(false);
    // The colliding club keeps its own identity instead of borrowing Arsenal's.
    expect(teamCode(rivalWithSharedShort)).toBe('ARS');
    expect(rivalWithSharedShort.id).not.toBe(arsenal.id);
    expect(followedOnly([uclSharedShort], [rivalWithSharedShort.id])).toEqual([uclSharedShort]);
    expect(favorites).toEqual(['359']);
  });

  it('retains identity for a Champions League tie when the canonical ids agree', () => {
    const rows = followedOnly([plArsenal, uclArsenal], ['359']);

    expect(rows.map((row) => row.id)).toEqual(['pl-1', 'ucl-2']);
    expect(rows.every((row) => row.home.id === arsenal.id)).toBe(true);
  });

  it('does not grant follow state on a matching club name alone', () => {
    // Same club name, different provider id: the provider has told us these are
    // different clubs, and only an id carries that claim.
    const namesake: Team = { id: '9502', name: 'Arsenal', short: 'ARS' };
    const namesakeMatch = match('ucl-3', 'championsLeague', namesake, realMadrid);

    expect(followedOnly([namesakeMatch], ['359'])).toEqual([]);
    expect(followedOnly([namesakeMatch], ['9502'])).toEqual([namesakeMatch]);
  });
});
