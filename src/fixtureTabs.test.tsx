// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { clubs, mockSnapshot, mockSnapshotWithUcl } from './test-fixtures/fixtures';
import { useApp } from './store';
import { shortCountdown } from './countdown';
import { formatMinute, relativeAge } from './presentation';
import { teamCode } from './teams';
import type { Match, Snapshot } from './types';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), enable: vi.fn(), disable: vi.fn() }));

afterEach(cleanup);

async function load(snapshot: Snapshot) {
  useApp.setState({ snapshot, loading: false, error: null });
  await useApp.getState().load();
}
const inDays = (days: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const fixture = (id: string, home: number, away: number, kickoff: string): Match => ({
  id,
  league: 'premierLeague',
  competition: 'Premier League',
  home: clubs[home],
  away: clubs[away],
  kickoff,
  status: 'scheduled',
  detail: 'Scheduled',
});

describe('fixture list tabs and grouping', () => {
  it('shows a match count on each tab without changing its accessible name', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const live = screen.getByRole('button', { name: 'Live' });
    // demo-1, demo-2, demo-7 and the suspended demo-11 are in progress.
    expect(within(live).getByText('4')).toBeTruthy();
    expect(live.getAttribute('title')).toMatch(/^4 matches · /);
  });

  it('dims tabs with no matches and shows a muted 0 badge next to Live without changing its name', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.matches = [fixture('a', 9, 10, inDays(3, 15))];
    await load(snapshot);
    render(<App />);
    const live = screen.getByRole('button', { name: 'Live' });
    expect(live.className).toContain('is-empty');
    const count = live.querySelector('.tab-count');
    expect(count?.textContent).toBe('0');
    expect(count?.className).toContain('is-zero');
    expect(live.getAttribute('aria-description')).toBe('0 matches');
    expect(live.getAttribute('title')).toMatch(/^0 matches · /);
    expect(screen.getByRole('button', { name: 'Upcoming' }).className).not.toContain('is-empty');
    expect(document.querySelector('.tab-live-dot')).toBeNull();
  });

  it('keeps tab counts accurate across search and following filters', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const tabCount = (name: string) => within(screen.getByRole('button', { name })).getByText(/^\d+$/).textContent;
    expect(tabCount('All')).toBe('12');
    expect(tabCount('Live')).toBe('4');
    expect(tabCount('Upcoming')).toBe('2');
    expect(tabCount('Results')).toBe('3');
    // The live dot tracks the visible live count, not the unfiltered feed.
    expect(document.querySelectorAll('.tab-live-dot')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search matches' }), { target: { value: 'Arsenal' } });
    expect(tabCount('All')).toBe('1');
    expect(tabCount('Live')).toBe('1');
    expect(tabCount('Upcoming')).toBe('0');
    expect(tabCount('Results')).toBe('0');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search matches' }), { target: { value: 'zzz' } });
    expect(tabCount('All')).toBe('0');
    expect(tabCount('Live')).toBe('0');
    expect(document.querySelector('.tab-live-dot')).toBeNull();
  });

  it('counts following-only matches on every tab', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.settings = { ...snapshot.settings, favorites: ['359'], followedOnly: true };
    await load(snapshot);
    render(<App />);
    expect(within(screen.getByRole('button', { name: 'All' })).getByText('1')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Live' })).getByText('1')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Upcoming' })).getByText('0')).toBeTruthy();
  });

  it('restores scroll independently for each home tab', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const list = () => document.querySelector('.match-list') as HTMLElement;
    list().scrollTop = 120;
    fireEvent.scroll(list());
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(list().scrollTop).toBe(0);
    list().scrollTop = 45;
    fireEvent.scroll(list());
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(list().scrollTop).toBe(120);
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(list().scrollTop).toBe(45);
  });

  it('highlights followed clubs with a star in chronological order without redundant sub-headings', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.matches = [fixture('other', 9, 10, inDays(3, 13)), fixture('followed', 0, 6, inDays(3, 17))];
    await load(snapshot);
    render(<App />);
    expect(screen.queryByText('Your clubs')).toBeNull();
    expect(screen.queryByText('Other matches')).toBeNull();
    expect(document.querySelector('[data-match-id="followed"]')?.querySelector('.fav')).not.toBeNull();
    expect(document.querySelector('[data-match-id="other"]')?.querySelector('.fav')).toBeNull();
    expect(screen.queryByText('2 matches')).toBeNull();
    // 17:00 follows 13:00 even though the followed club sorts last by name.
    expect([...document.querySelectorAll('[data-match-id]')].map((row) => row.getAttribute('data-match-id'))).toEqual([
      'other',
      'followed',
    ]);
  });

  it('does not add sub-headings when a day has only one kind of match', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.matches = [fixture('x', 9, 10, inDays(3, 13)), fixture('y', 11, 12, inDays(3, 15))];
    await load(snapshot);
    render(<App />);
    expect(screen.queryByText('Your clubs')).toBeNull();
    expect(screen.queryByText('Other matches')).toBeNull();
  });

  it('matches compact, short and slug competition searches', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const search = screen.getByRole('searchbox', { name: 'Search matches' });
    for (const value of ['premierleague', 'PL', 'eng1']) {
      fireEvent.change(search, { target: { value } });
      expect(within(screen.getByRole('button', { name: 'All' })).getByText('12')).toBeTruthy();
      expect(document.querySelector('[data-match-id="demo-1"]')).not.toBeNull();
    }
  });

  it('treats a whitespace-only search as no search', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const search = screen.getByRole('searchbox', { name: 'Search matches' }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: '   ' } });
    expect(within(screen.getByRole('button', { name: 'All' })).getByText('12')).toBeTruthy();
    expect(document.querySelector('.search-shortcut')).not.toBeNull();
    search.focus();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(document.activeElement).not.toBe(search);
    expect(search.value).toBe('   ');
  });

  it('offers Show in All before clearing a search that only matches outside the active view', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    const search = screen.getByRole('searchbox', { name: 'Search matches' });
    fireEvent.change(search, { target: { value: 'Arsenal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show in All' }));
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect((search as HTMLInputElement).value).toBe('Arsenal');
    expect(document.querySelector('[data-match-id="demo-1"]')).not.toBeNull();
  });

  it('points a short competition code at the other competition and can search all competitions', async () => {
    await load(structuredClone(mockSnapshotWithUcl));
    render(<App />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search matches' }), { target: { value: 'ucl' } });
    expect(screen.getByRole('heading', { name: /No Premier League matches for/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Search Champions League' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search all competitions' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.competitionView).toBe('all'));
    expect(document.querySelector('[data-match-id="ucl-demo-1"]')).not.toBeNull();
  });

  it('previews up next from a globally quiet live view', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.matches = snapshot.matches.filter((match) => match.status === 'scheduled');
    await load(snapshot);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByRole('heading', { name: 'No live matches' })).toBeTruthy();
    expect(document.querySelector('.live-empty-state')).not.toBeNull();
    expect(document.querySelector('.empty-up-next')?.querySelectorAll('article')).toHaveLength(2);
    expect(screen.queryByText(/^Next: /)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View all upcoming →' }));
    expect(screen.getByRole('button', { name: 'Upcoming' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('explains live matches hidden by the search and recovers by clearing it', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search matches' }), { target: { value: 'zzz' } });
    expect(screen.getByRole('heading', { name: /No live matches for/ })).toBeTruthy();
    expect(screen.getByText('4 live matches outside this search.')).toBeTruthy();
    expect(document.querySelector('.tab-live-dot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(document.querySelector('[data-match-id="demo-1"]')).not.toBeNull();
  });

  it('explains live matches in other competitions and recovers by showing all competitions', async () => {
    const snapshot = structuredClone(mockSnapshot);
    const championsLeagueLive: Match = {
      ...fixture('cl-live', 0, 6, inDays(0, 15)),
      league: 'championsLeague',
      competition: 'Champions League',
      status: 'live',
      detail: "30'",
      homeScore: 1,
      awayScore: 0,
    };
    snapshot.matches = [championsLeagueLive, fixture('pl-upcoming', 9, 10, inDays(3, 15))];
    await load(snapshot);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByRole('heading', { name: 'No live matches in selected competitions' })).toBeTruthy();
    expect(screen.getByText('1 live match in other competitions.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all competitions' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.competitionView).toBe('all'));
    expect(document.querySelector('[data-match-id="cl-live"]')).not.toBeNull();
  });

  it('explains live matches outside Following and recovers by showing all matches', async () => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.settings = { ...snapshot.settings, favorites: [], followedOnly: true };
    await load(snapshot);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByRole('heading', { name: 'No followed clubs are live' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all matches' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.followedOnly).toBe(false));
    expect(document.querySelector('[data-match-id="demo-1"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Live' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('display helpers', () => {
  const now = new Date('2026-11-13T10:00:00Z');
  it('shortCountdown preserves hours and minutes under a day', () => {
    expect(shortCountdown('2026-11-21T14:30:00Z', now)).toBe('8d');
    expect(shortCountdown('2026-11-13T15:30:00Z', now)).toBe('5h 30m');
    expect(shortCountdown('2026-11-13T14:44:00Z', now)).toBe('4h 44m');
    expect(shortCountdown('2026-11-13T15:00:00Z', now)).toBe('5h');
    expect(shortCountdown('2026-11-13T10:40:00Z', now)).toBe('40m');
    expect(shortCountdown('2026-11-13T10:02:00Z', now)).toBe('Soon');
    expect(shortCountdown('not a date', now)).toBeNull();
  });
  it('relativeAge reads as elapsed time', () => {
    const t = now.getTime();
    expect(relativeAge('2026-11-13T09:59:40Z', t)).toBe('just now');
    expect(relativeAge('2026-11-13T09:51:00Z', t)).toBe('9m ago');
    expect(relativeAge('2026-11-13T07:00:00Z', t)).toBe('3h ago');
    expect(relativeAge('bad', t)).toBe('time unavailable');
    expect(relativeAge('2026-11-13T11:00:00Z', t)).toBe('time unavailable');
  });
  it('formatMinute normalises added time', () => {
    expect(formatMinute("90'+7'")).toBe("90+7'");
    expect(formatMinute('45 + 2')).toBe("45+2'");
    expect(formatMinute('34')).toBe("34'");
    expect(formatMinute('HT')).toBe('HT');
  });
  it('teamCode disambiguates the Manchester clubs', () => {
    expect(teamCode({ id: '360', name: 'Manchester United', short: 'MAN' })).toBe('MUN');
    expect(teamCode({ id: '382', name: 'Manchester City', short: 'MAN' })).toBe('MCI');
    expect(teamCode({ id: '86', name: 'Real Madrid', short: 'RMA' })).toBe('RMA');
  });
});
