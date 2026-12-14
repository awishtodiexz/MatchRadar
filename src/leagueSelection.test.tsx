// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const setCompetitions = (target: string[]) => {
  fireEvent.click(compTrigger());
  const options = screen.getAllByRole('option');
  const wanted = new Set(target);
  for (const opt of options) {
    const label = opt.getAttribute('aria-label') ?? '';
    if (wanted.has(label) && opt.getAttribute('aria-selected') !== 'true') fireEvent.click(opt);
  }
  for (const opt of options) {
    const label = opt.getAttribute('aria-label') ?? '';
    if (label === 'All competitions') continue;
    if (!wanted.has(label) && opt.getAttribute('aria-selected') === 'true') fireEvent.click(opt);
  }
  fireEvent.mouseDown(document.body);
};
const selectCompetition = (label: string) => setCompetitions([label]);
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
const tablePicker = () => screen.getByRole('button', { name: /^Table competition:/ });

beforeEach(async () => {
  await load(leagueSnapshot());
});
afterEach(cleanup);

describe('multi-competition filtering and single-select standings', () => {
  it('keeps the Premier League default and offers All competitions plus every registry league', () => {
    render(<App />);
    expect(compTrigger().textContent).toContain('Premier League');
    expect(view()).toBe('premierLeague');
    expect(details('Arsenal', 'Chelsea')).toBeTruthy();
    expect(details('Barcelona', 'Atletico Madrid')).toBeNull();

    fireEvent.click(compTrigger());
    expect(screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))).toEqual([
      'All competitions',
      ...LEAGUES.map((league) => league.name),
    ]);
    expect(screen.queryByRole('option', { name: 'Premier League + Champions League' })).toBeNull();
  });

  it.each([
    ['Premier League', 'Arsenal', 'Chelsea', 'premierLeague'],
    ['La Liga', 'Barcelona', 'Atletico Madrid', 'laLiga'],
    ['Bundesliga', 'Bayer Leverkusen', 'RB Leipzig', 'bundesliga'],
    ['Serie A', 'Inter Milan', 'Juventus', 'serieA'],
    ['Ligue 1', 'Paris Saint-Germain', 'Marseille', 'ligue1'],
  ])('shows only %s fixtures once it is selected alone', async (label, home, away, id) => {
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

  it('supports arbitrary multi-competition combinations and All competitions with accurate tab counts', async () => {
    render(<App />);
    setCompetitions(['Premier League', 'La Liga', 'Serie A']);
    await waitFor(() => expect(compTrigger().textContent).toContain('3 leagues'));
    expect(view()).toEqual(['premierLeague', 'laLiga', 'serieA']);
    expect(visibleFixtures()).toHaveLength(3);
    expect(details('Arsenal', 'Chelsea')).toBeTruthy();
    expect(details('Barcelona', 'Atletico Madrid')).toBeTruthy();
    expect(details('Inter Milan', 'Juventus')).toBeTruthy();
    expect(details('Bayer Leverkusen', 'RB Leipzig')).toBeNull();
    expect(screen.getByRole('button', { name: 'All' }).textContent).toContain('3');

    // Search works alongside multi-competition filtering
    const search = screen.getByRole('searchbox', { name: 'Search matches' });
    fireEvent.change(search, { target: { value: 'Inter' } });
    expect(visibleFixtures()).toHaveLength(1);
    expect(details('Inter Milan', 'Juventus')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });

    // Select All competitions
    fireEvent.click(compTrigger());
    fireEvent.click(screen.getByRole('option', { name: 'All competitions' }));
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(compTrigger().textContent).toContain('All'));
    expect(view()).toBe('all');
    expect(visibleFixtures()).toHaveLength(LEAGUES.length);
    expect(screen.getByRole('button', { name: 'All' }).textContent).toContain(String(LEAGUES.length));
  });

  it('migrates legacy "both" snapshots to Premier League and Champions League', async () => {
    const legacy = leagueSnapshot();
    legacy.settings.competitionView = 'both';
    await load(legacy);
    render(<App />);
    expect(compTrigger().textContent).toContain('2 leagues');
    expect(details('Arsenal', 'Chelsea')).toBeTruthy();
    expect(details('Real Madrid', 'Bayern Munich')).toBeTruthy();
    expect(details('Barcelona', 'Atletico Madrid')).toBeNull();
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
    expect(screen.getByText(/No live matches/)).toBeTruthy();
  });

  it('uses a single-select competition dropdown derived from the same registry on the Table tab', async () => {
    render(<App />);
    selectCompetition('La Liga');
    await waitFor(() => expect(compTrigger().textContent).toContain('La Liga'));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await waitFor(() => expect(tablePicker().textContent).toContain('La Liga'));

    fireEvent.click(tablePicker());
    const listbox = screen.getByRole('listbox', { name: 'Table competition' });
    expect(listbox.getAttribute('aria-multiselectable')).toBeNull();
    expect(within(listbox).queryByRole('option', { name: 'All competitions' })).toBeNull();
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((o) => o.getAttribute('aria-label')),
    ).toEqual(LEAGUES.map((league) => league.name));
  });

  it('offers to switch to an unselected domestic league when searching for its club', async () => {
    render(<App />);
    const search = screen.getByRole('searchbox', { name: 'Search matches' });
    fireEvent.change(search, { target: { value: 'Sevilla' } });
    expect(screen.getByRole('button', { name: /Search La Liga/ })).toBeTruthy();
  });
});
