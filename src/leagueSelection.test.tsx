// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { LEAGUES } from './leagues';
import { useApp } from './store';
import { leagueSnapshot } from './test-fixtures/leagueFixtures';
import type { CompetitionView, Snapshot } from './types';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), enable: vi.fn(), disable: vi.fn() }));

async function load(snapshot: Snapshot) {
  useApp.setState({ snapshot, loading: false, error: null });
  await useApp.getState().load();
}
const now = () => new Date().toISOString();
const compTrigger = () => screen.getByRole('button', { name: /^Competition:/ });
const selectCompetition = (label: string) => {
  fireEvent.click(compTrigger());
  fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${label}`) }));
};
const details = (home: string, away: string) =>
  screen.queryByRole('button', { name: new RegExp(`Match details:.*${home}.*${away}`) });
const visibleFixtures = () => screen.getAllByRole('button', { name: /Match details:/ });
const view = (): CompetitionView => useApp.getState().snapshot!.settings.competitionView;
// One fixture per competition in leagueSnapshot, used to prove a selection
// hides every other competition rather than only the Premier League.
const leagueFixtureSides: Record<string, [string, string]> = {
  premierLeague: ['Arsenal', 'Chelsea'],
  championsLeague: ['Real Madrid', 'Bayern Munich'],
  laLiga: ['Barcelona', 'Atletico Madrid'],
  bundesliga: ['Bayer Leverkusen', 'RB Leipzig'],
  serieA: ['Inter Milan', 'Juventus'],
  ligue1: ['Paris Saint-Germain', 'Marseille'],
};
const tableSwitcher = () =>
  [...screen.getByRole('group', { name: 'Table competition' }).querySelectorAll('button')].map(
    (button) => button.textContent,
  );

beforeEach(async () => {
  await load(leagueSnapshot());
});
afterEach(cleanup);

describe('selectable domestic leagues', () => {
  it('keeps the Premier League default and offers every supported competition', () => {
    render(<App />);
    expect(compTrigger().textContent).toContain('Premier League');
    expect(view()).toBe('premierLeague');
    expect(details('Arsenal', 'Chelsea')).toBeTruthy();
    expect(details('Barcelona', 'Atletico Madrid')).toBeNull();

    fireEvent.click(compTrigger());
    expect(screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))).toEqual([
      ...LEAGUES.map((league) => league.name),
      'Both competitions',
    ]);
  });

  it.each([
    ['Premier League', 'Arsenal', 'Chelsea', 'premierLeague'],
    ['La Liga', 'Barcelona', 'Atletico Madrid', 'laLiga'],
    ['Bundesliga', 'Bayer Leverkusen', 'RB Leipzig', 'bundesliga'],
    ['Serie A', 'Inter Milan', 'Juventus', 'serieA'],
    ['Ligue 1', 'Paris Saint-Germain', 'Marseille', 'ligue1'],
  ])('shows only %s fixtures once it is selected', async (label, home, away, id) => {
    render(<App />);
    selectCompetition(label);
    await waitFor(() => expect(compTrigger().textContent).toContain(label));
    expect(visibleFixtures()).toHaveLength(1);
    expect(details(home, away)).toBeTruthy();
    for (const [other, [otherHome, otherAway]] of Object.entries(leagueFixtureSides)) {
      if (other === id) continue;
      expect(details(otherHome, otherAway)).toBeNull();
    }
    expect(view()).toBe(id);
  });

  it('keeps the Champions League and the original both-competitions view unchanged', async () => {
    render(<App />);
    selectCompetition('Champions League');
    await waitFor(() => expect(compTrigger().textContent).toContain('Champions League'));
    expect(details('Real Madrid', 'Bayern Munich')).toBeTruthy();
    expect(details('Barcelona', 'Atletico Madrid')).toBeNull();

    selectCompetition('Both competitions');
    await waitFor(() => expect(compTrigger().textContent).toContain('Both competitions'));
    expect(details('Arsenal', 'Chelsea')).toBeTruthy();
    expect(details('Real Madrid', 'Bayern Munich')).toBeTruthy();
    // `both` stays the historical Premier League + Champions League pairing.
    expect(details('Barcelona', 'Atletico Madrid')).toBeNull();
    expect(view()).toBe('both');
  });

  it('reports a failed La Liga score check as unavailable, not as an empty league', async () => {
    await load(
      leagueSnapshot({
        leagueStatus: {
          ...leagueSnapshot().leagueStatus,
          'esp.1': { fixtureUpdatedAt: now(), scoreError: 'HTTP 503' },
        },
      }),
    );
    render(<App />);
    selectCompetition('La Liga');
    await waitFor(() => expect(compTrigger().textContent).toContain('La Liga'));
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText('Live status unavailable')).toBeTruthy();
    expect(screen.getByText(/Could not check the latest La Liga scores/)).toBeTruthy();
  });

  it('reports a confirmed quiet La Liga score check as no live matches', async () => {
    await load(
      leagueSnapshot({
        leagueStatus: {
          ...leagueSnapshot().leagueStatus,
          'esp.1': { fixtureUpdatedAt: now(), updatedAt: now() },
        },
      }),
    );
    render(<App />);
    selectCompetition('La Liga');
    await waitFor(() => expect(compTrigger().textContent).toContain('La Liga'));
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText(/No La Liga matches are live right now/)).toBeTruthy();
  });

  it('names the active domestic league in the standings switcher', async () => {
    render(<App />);
    selectCompetition('La Liga');
    await waitFor(() => expect(compTrigger().textContent).toContain('La Liga'));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(tableSwitcher()).toEqual(['La Liga', 'Champions League']);
    expect(screen.getByRole('button', { name: 'La Liga', pressed: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Premier League', pressed: true })).toBeNull();
  });

  it('keeps the Premier League and Champions League switcher for the shipped views', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(tableSwitcher()).toEqual(['Premier League', 'Champions League']);
    expect(screen.getByRole('button', { name: 'Premier League', pressed: true })).toBeTruthy();
  });

  it('keeps the shipped switcher pair while the Champions League is selected', async () => {
    render(<App />);
    selectCompetition('Champions League');
    await waitFor(() => expect(compTrigger().textContent).toContain('Champions League'));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(tableSwitcher()).toEqual(['Premier League', 'Champions League']);
    expect(screen.getByRole('button', { name: 'Champions League', pressed: true })).toBeTruthy();
  });
});
