// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { useApp } from './store';
import { leagueSnapshot } from './test-fixtures/leagueFixtures';
import { emptyTable, standingsByLeague } from './test-fixtures/standingsFixtures';
import type { Competition, LeagueTable, Settings, Snapshot } from './types';

// The standings data path driven the way the app drives it: the competition
// picker sets the view, the table's own switcher moves between tables, and the
// table view asks `get_standings` for the league on screen.
const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: bridge.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), enable: vi.fn(), disable: vi.fn() }));

const snapshot: Snapshot = leagueSnapshot();
const ids: Record<string, Competition> = {
  'Premier League': 'premierLeague',
  'Champions League': 'championsLeague',
  'La Liga': 'laLiga',
  'Serie A': 'serieA',
};

// The mocked bridge: the standings answer is keyed by the league the panel asked
// for; the widget's boot reads answer their own shapes. No endpoint is reached.
function serve(answer: (league: Competition) => LeagueTable) {
  bridge.invoke.mockImplementation(async (command: string, args?: { league?: Competition; settings?: Settings }) => {
    if (command === 'get_snapshot') return snapshot;
    if (command === 'save_settings') return args?.settings ?? snapshot.settings;
    if (command === 'get_recent_results') return { matches: [], updatedAt: null, error: null, leagues: {} };
    if (command === 'get_standings') return answer(args!.league!);
    throw new Error('Unexpected command ' + command);
  });
}

const standingsCalls = () =>
  bridge.invoke.mock.calls
    .filter(([command]) => command === 'get_standings')
    .map(([, args]) => (args as { league: Competition }).league);
const picker = () => screen.getByRole('button', { name: /^Competition:/ });
const panel = () => screen.getByRole('region', { name: 'League table' });
const tablePicker = () => within(panel()).getByRole('button', { name: /^Table competition:/ });
const pickTableLeague = (label: string) => {
  fireEvent.click(tablePicker());
  fireEvent.click(screen.getByRole('option', { name: label }));
};
// The row's full provider name: the table shortens some clubs on screen, so the
// title is what proves which club the bridge delivered.
const rows = () => [...panel().querySelectorAll('.lt-name')].map((node) => node.getAttribute('title'));

async function pickLeague(label: string) {
  fireEvent.click(picker());
  const options = screen.getAllByRole('option');
  for (const opt of options) {
    if (opt.getAttribute('aria-label') === label && opt.getAttribute('aria-selected') !== 'true') fireEvent.click(opt);
  }
  for (const opt of options) {
    const name = opt.getAttribute('aria-label') ?? '';
    if (name === 'All competitions' || name === label) continue;
    if (opt.getAttribute('aria-selected') === 'true') fireEvent.click(opt);
  }
  fireEvent.mouseDown(document.body);
  await waitFor(() => expect(picker().textContent).toContain(label));
}

async function openTable() {
  render(<App />);
  await waitFor(() => expect(picker().textContent).toContain('Premier League'));
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  await waitFor(() => expect(standingsCalls().length).toBeGreaterThan(0));
}

beforeEach(async () => {
  bridge.invoke.mockReset();
  serve((league) => standingsByLeague[league] ?? emptyTable(league, ''));
  // Start every test from a settled Premier League view: a save left queued by
  // the previous test would otherwise land in this one's projection.
  useApp.setState({ snapshot: null, loading: true, error: null });
  await useApp.getState().load();
  await useApp.getState().save({ competitionView: 'premierLeague' });
  await useApp.getState().load();
});
afterEach(cleanup);

describe('standings through the competition picker and the table switcher', () => {
  it.each([
    ['La Liga', 'Barcelona', 'Arsenal'],
    ['Serie A', 'Inter Milan', 'Barcelona'],
  ])('shows the %s table the bridge returns and no other league rows', async (label, expected, foreign) => {
    render(<App />);
    await waitFor(() => expect(picker().textContent).toContain('Premier League'));
    await pickLeague(label);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    await waitFor(() => expect(rows()).toContain(expected));
    expect(rows()).not.toContain(foreign);
    expect(standingsCalls()).toEqual([ids[label]]);
    expect(bridge.invoke).toHaveBeenCalledWith('get_standings', { league: ids[label], force: false });
  });

  it('keeps the Premier League and Champions League pair working', async () => {
    await openTable();
    expect(rows()).toContain('Arsenal');
    expect(standingsCalls()).toEqual(['premierLeague']);

    pickTableLeague('Champions League');
    await waitFor(() => expect(standingsCalls()).toEqual(['premierLeague', 'championsLeague']));
    await waitFor(() => expect(rows()).toContain('Real Madrid'));
    expect(rows()).not.toContain('Arsenal');
  });

  it('asks for exactly one league per switch, and never fans out', async () => {
    await openTable();
    expect(standingsCalls()).toEqual(['premierLeague']);

    // Leaving the table and returning asks once for the league now selected.
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await pickLeague('La Liga');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await waitFor(() => expect(standingsCalls()).toEqual(['premierLeague', 'laLiga']));
    await waitFor(() => expect(rows()).toContain('Barcelona'));

    pickTableLeague('Champions League');
    await waitFor(() => expect(standingsCalls()).toEqual(['premierLeague', 'laLiga', 'championsLeague']));
    expect(standingsCalls().filter((league) => league === 'laLiga')).toHaveLength(1);
    expect(standingsCalls()).not.toContain('bundesliga');
    expect(standingsCalls()).not.toContain('serieA');
    expect(standingsCalls()).not.toContain('ligue1');
  });

  it('reports an empty La Liga answer as no table yet, naming the league', async () => {
    serve((league) => emptyTable(league, ''));
    render(<App />);
    await waitFor(() => expect(picker().textContent).toContain('Premier League'));
    await pickLeague('La Liga');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const table = within(panel());
    await waitFor(() => expect(table.getByRole('heading', { name: 'No table yet' })).toBeTruthy());
    expect(table.getByRole('status').textContent).toContain('The La Liga table appears');
    expect(table.queryByRole('alert')).toBeNull();
    expect(rows()).toEqual([]);
  });

  it('reports a rejected La Liga fetch as unavailable with the provider message', async () => {
    serve(() => {
      throw 'esp.1 standings request failed (HTTP 503)';
    });
    render(<App />);
    await waitFor(() => expect(picker().textContent).toContain('Premier League'));
    await pickLeague('La Liga');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const table = within(panel());
    await waitFor(() => expect(table.getByRole('heading', { name: 'Table unavailable' })).toBeTruthy());
    expect(table.getByRole('alert').textContent).toContain('esp.1 standings request failed (HTTP 503)');
    expect(rows()).toEqual([]);
  });

  it('rejects an answer that belongs to another league instead of painting it', async () => {
    serve(() => standingsByLeague.premierLeague!);
    render(<App />);
    await waitFor(() => expect(picker().textContent).toContain('Premier League'));
    await pickLeague('La Liga');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const table = within(panel());
    await waitFor(() => expect(table.getByRole('heading', { name: 'Table unavailable' })).toBeTruthy());
    expect(table.getByRole('alert').textContent).toContain('Standings for this competition are unavailable');
    expect(rows()).toEqual([]);
  });
});
