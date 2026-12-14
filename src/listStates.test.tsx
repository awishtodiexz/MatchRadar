// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { firstRunSnapshot, mockSnapshot } from './test-fixtures/fixtures';
import { openRowAlerts } from './test-fixtures/rowAlerts';
import { useApp } from './store';
import type { Snapshot } from './types';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), enable: vi.fn(), disable: vi.fn() }));
const detailName = /Match details:.*Arsenal.*Chelsea/;
const inheritName = 'More actions: Arsenal versus Chelsea, match alerts Active via followed club';
it('uses the system-light paint hint before desktop settings load', () => {
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => 'system'), setItem: vi.fn() });
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  useApp.setState({ snapshot: null, loading: true, error: null });
  const { container } = render(<App />);
  expect(container.querySelector('.theme-light')).toBeTruthy();
  vi.unstubAllGlobals();
});
async function load(snapshot: Snapshot) {
  useApp.setState({ snapshot, loading: false, error: null });
  await useApp.getState().load();
}
const openMatchAlerts = () => fireEvent.click(screen.getByRole('button', { name: /^Match alerts: / }));
beforeEach(async () => {
  await load(structuredClone(mockSnapshot));
});
afterEach(cleanup);

describe('list states', () => {
  it('points a search for a club in the other competition at that competition', async () => {
    render(<App />);
    const search = screen.getByRole('searchbox', { name: 'Search matches' }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'Real Madrid' } });
    expect(screen.getByRole('heading', { name: /No Premier League matches for/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search Champions League' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.competitionView).toBe('championsLeague'));
    // The query survives the switch so the club appears as soon as its fixtures load.
    expect(search.value).toBe('Real Madrid');
  });

  it('does not blame competition scope when Following only hides the result', async () => {
    const base = structuredClone(mockSnapshot);
    await load({ ...base, settings: { ...base.settings, followedOnly: true, favorites: ['359'] } });
    render(<App />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search matches' }), {
      target: { value: 'Real Madrid' },
    });
    expect(screen.queryByRole('button', { name: 'Search Champions League' })).toBeNull();
    expect(screen.getByText(/Following only is on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search all clubs' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.followedOnly).toBe(false));
    // With Following off, the next dead-end explanation is the competition.
    expect(screen.getByRole('button', { name: 'Search Champions League' })).toBeTruthy();
  });

  it('distinguishes a quiet live view from a failed scoreboard and hidden live matches', async () => {
    const base = structuredClone(mockSnapshot);
    await load({
      ...base,
      matches: base.matches.filter((m) => m.status === 'scheduled'),
      updatedAt: '2026-10-29T12:00:00Z',
    });
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText('No live matches')).toBeTruthy();
    unmount();
    await load({
      ...base,
      matches: base.matches.filter((m) => m.status === 'scheduled'),
      scoreError: 'HTTP 500',
      error: 'Scores failed',
    });
    const failed = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText('Live status unavailable')).toBeTruthy();
    expect(screen.queryByText('No live matches')).toBeNull();
    failed.unmount();
    await load({ ...base, settings: { ...base.settings, followedOnly: true, favorites: [] } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.queryByRole('button', { name: detailName })).toBeNull();
    expect(screen.getByText('No followed clubs are live')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all matches' }));
    await waitFor(() => expect(screen.getByRole('button', { name: detailName })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Live' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Live' }).textContent).toContain('4');
  });
  it('explains when the Following view has no matching clubs', async () => {
    await load({ ...structuredClone(mockSnapshot), settings: { ...mockSnapshot.settings, favorites: [] } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Following only' }));
    expect(screen.getByText('No matches involving followed clubs')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show all matches' })).toBeTruthy();
  });
  it('does not claim live status is unavailable while the first feed check is in flight', async () => {
    await load({
      ...structuredClone(mockSnapshot),
      matches: [],
      updatedAt: null,
      fixtureUpdatedAt: null,
      refreshing: true,
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByLabelText('Loading fixtures')).toBeTruthy();
    expect(screen.getByText('Updating…')).toBeTruthy();
    expect(screen.queryByText('Live status unavailable')).toBeNull();
  });
  it('presents a failed first load as an error with recovery instead of an empty schedule', async () => {
    useApp.setState({ snapshot: null, loading: false, error: 'Could not load your matches.' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Unable to load matches' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Could not load your matches.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByText('Matches unavailable')).toBeTruthy();
    expect(document.querySelector('.error-banner')).toBeNull();
  });
  it('omits the dead retry action in the browser-only preview', async () => {
    useApp.setState({ snapshot: null, loading: false, error: 'Match data is available in the desktop app.' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Unable to load matches' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Match data is available in the desktop app.');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
  it('says fixtures are being checked when switching to an unchecked competition', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Competition:/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Champions League' }));
    fireEvent.click(screen.getByRole('option', { name: 'Premier League' }));
    fireEvent.mouseDown(document.body);
    expect(await screen.findByRole('heading', { name: 'Checking Champions League fixtures' })).toBeTruthy();
    expect(screen.getByText('Fixtures will appear when the first check completes.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'No fixtures in this window' })).toBeNull();
    expect(screen.queryByText(/No Champions League matches are available/)).toBeNull();
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });
  it('returns focus to the first recovered card after showing filtered-out matches', async () => {
    await load({
      ...structuredClone(mockSnapshot),
      settings: { ...mockSnapshot.settings, favorites: [], followedOnly: true },
    });
    render(<App />);
    const show = screen.getByRole('button', { name: 'Show all matches' });
    show.focus();
    fireEvent.click(show);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: detailName })));
  });
  it('exposes the score and status as the match card description', () => {
    render(<App />);
    const card = screen.getByRole('button', { name: detailName });
    const description = document.getElementById(card.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toContain('2 to 1');
  });
  it('describes an empty Upcoming view as empty rather than as an active filter', async () => {
    const base = structuredClone(mockSnapshot);
    await load({ ...base, matches: base.matches.filter((m) => m.status !== 'scheduled') });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(screen.getByText('No upcoming matches')).toBeTruthy();
    expect(screen.queryByText(/active filters hide/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all matches' }));
    expect(screen.getByRole('button', { name: detailName })).toBeTruthy();
  });
  it('lets a stale followed-club id be removed when it is absent from the feed', async () => {
    await load({ ...structuredClone(mockSnapshot), settings: { ...mockSnapshot.settings, favorites: ['999'] } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByText('Saved club')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow Saved club' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.favorites).not.toContain('999'));
  });
  it('closes the match alert menu when keyboard focus leaves it', () => {
    render(<App />);
    openRowAlerts(inheritName);
    expect(screen.getByRole('dialog', { name: 'Match alerts' })).toBeTruthy();
    fireEvent.focusIn(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('dialog', { name: 'Match alerts' })).toBeNull();
  });
  it('suppresses surface context menus on cards, icons, details and settings', async () => {
    render(<App />);
    expect(fireEvent.contextMenu(screen.getByRole('navigation', { name: 'Fixture views' }))).toBe(false);
    const card = screen.getByRole('button', { name: detailName });
    expect(fireEvent.contextMenu(card)).toBe(false);
    expect(fireEvent.contextMenu(screen.getByRole('button', { name: inheritName }).querySelector('svg')!)).toBe(false);
    fireEvent.click(card);
    expect(fireEvent.contextMenu(await screen.findByRole('heading', { name: 'Match details' }))).toBe(false);
    openMatchAlerts();
    expect(fireEvent.contextMenu(screen.getByRole('heading', { name: 'Match alerts' }))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(fireEvent.contextMenu(await screen.findByRole('heading', { name: 'Your clubs' }))).toBe(false);
    expect(fireEvent.contextMenu(screen.getByRole('searchbox', { name: 'Search clubs' }))).toBe(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search clubs' }), { target: { value: 'Arsenal' } });
    expect(screen.getByRole('button', { name: 'Arsenal' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    expect(fireEvent.contextMenu(screen.getByRole('combobox', { name: 'Remind me: reminder time' }))).toBe(true);
  });

  it('preserves context menus for copyable errors and editable descendants', () => {
    render(<App />);
    act(() => useApp.setState({ error: 'Could not save settings. Please try again.' }));
    expect(fireEvent.contextMenu(screen.getByText('Could not save settings. Please try again.'))).toBe(true);
    const main = screen.getByRole('main');
    const textarea = document.createElement('textarea');
    main.append(textarea);
    expect(fireEvent.contextMenu(textarea)).toBe(true);
    const editor = document.createElement('div');
    const child = document.createElement('span');
    editor.append(child);
    main.append(editor);
    for (const value of ['', 'true', 'plaintext-only']) {
      editor.setAttribute('contenteditable', value);
      expect(fireEvent.contextMenu(child)).toBe(true);
    }
    child.setAttribute('contenteditable', 'false');
    expect(fireEvent.contextMenu(child)).toBe(false);
    editor.remove();
    textarea.remove();
  });

  it('can clear an empty following filter to show all matches', async () => {
    await load({
      ...structuredClone(mockSnapshot),
      settings: { ...mockSnapshot.settings, favorites: [], followedOnly: true },
    });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'No matches involving followed clubs' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: detailName })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all matches' }));
    await waitFor(() => expect(screen.getByRole('button', { name: detailName })).toBeTruthy());
    await waitFor(() => expect(useApp.getState().snapshot?.settings.followedOnly).toBe(false));
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps saved league scores distinct even when the filter hides every card', async () => {
    await load({
      ...structuredClone(mockSnapshot),
      matches: mockSnapshot.matches.map((m) => ({ ...m, scoreStale: true })),
      settings: { ...mockSnapshot.settings, favorites: [], followedOnly: true },
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText('Live scores awaiting confirmation')).toBeTruthy();
  });

  it('resets one match to team settings without deleting other subscriptions', async () => {
    const other = { enabled: false, expiresAt: '2026-12-01T00:00:00Z' };
    await load({
      ...structuredClone(mockSnapshot),
      settings: { ...mockSnapshot.settings, matchAlerts: { 'demo-2': other } },
    });
    render(<App />);
    const bell = screen.getByRole('button', { name: inheritName });
    expect(bell.getAttribute('data-alert-state')).toBe('team-active');
    openRowAlerts(inheritName);
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts['demo-1'].enabled).toBe(true));
    expect(
      screen
        .getByRole('button', { name: 'More actions: Arsenal versus Chelsea, match alerts On' })
        .getAttribute('data-alert-state'),
    ).toBe('on');
    fireEvent.click(screen.getByRole('button', { name: detailName }));
    await screen.findByRole('button', { name: /^Match alerts: / });
    openMatchAlerts();
    expect(screen.getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('true');
    const reset = screen.getByRole('button', { name: 'Club default' });
    reset.focus();
    fireEvent.click(reset);
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts).toEqual({ 'demo-2': other }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to matches' }));
    expect(screen.getByRole('button', { name: inheritName }).getAttribute('data-alert-state')).toBe('team-active');
  });

  it('distinguishes explicit mute from team defaults in names, tooltips and visual state', async () => {
    render(<App />);
    openRowAlerts(inheritName);
    fireEvent.click(screen.getByRole('button', { name: 'Muted' }));
    const muted = await screen.findByRole('button', {
      name: 'More actions: Arsenal versus Chelsea, match alerts Muted',
    });
    expect(muted.getAttribute('data-alert-state')).toBe('muted');
    openRowAlerts('More actions: Arsenal versus Chelsea, match alerts Muted');
    expect(within(screen.getByRole('dialog', { name: 'Match alerts' })).getByText(/No alerts/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Muted' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'More actions: Brighton & Hove Albion versus Everton' })).toBeTruthy();
  });

  it('does not offer ended-match alert actions when no override exists', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Match details:.*Brighton & Hove Albion.*Everton/ }));
    expect(screen.queryByRole('button', { name: /^Match alerts:/ })).toBeNull();
  });

  it('offers no alert actions for ended subscribed matches', async () => {
    const base = structuredClone(mockSnapshot);
    await load({
      ...base,
      settings: { ...base.settings, matchAlerts: { 'demo-5': { enabled: true, expiresAt: '2099-01-01T00:00:00Z' } } },
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Match details:.*Brighton & Hove Albion.*Everton/ }));
    expect(screen.queryByRole('button', { name: /^Match alerts:/ })).toBeNull();
    expect(useApp.getState().snapshot?.settings.matchAlerts['demo-5'].enabled).toBe(true);
  });

  it('labels a cancelled match as cancelled rather than as having ended', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'More actions: Everton versus Wolverhampton Wanderers' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Match details:.*Everton.*Wolverhampton Wanderers/ }));
    expect(screen.queryByRole('button', { name: /^Match alerts:/ })).toBeNull();
    expect(screen.getAllByText(/cancelled/i).length).toBeGreaterThan(0);
  });

  it('explains that a postponed match can alert again after it is rescheduled', () => {
    render(<App />);
    openRowAlerts(/More actions: Wolverhampton Wanderers versus West Ham United/);
    expect(screen.getByText(/Postponed — alerts resume if rescheduled/)).toBeTruthy();
  });

  it('keeps keyboard focus in Settings after resetting all match alerts', async () => {
    const base = structuredClone(mockSnapshot);
    await load({
      ...base,
      settings: { ...base.settings, matchAlerts: { 'demo-1': { enabled: true, expiresAt: '2099-01-01T00:00:00Z' } } },
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Alerts' }));
    const reset = screen.getByRole('button', { name: 'Reset all' });
    reset.focus();
    fireEvent.click(reset);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset all' })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'Alerts' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }));
  });

  it('returns focus to club search after clearing an empty result', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const search = await screen.findByRole('searchbox', { name: 'Search clubs' });
    fireEvent.change(search, { target: { value: 'zzzzzz' } });
    const clear = screen.getByRole('button', { name: 'Clear search' });
    clear.focus();
    fireEvent.click(clear);
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe('');
  });

  it('moves focus into details and restores the originating card and scroll position on Escape', async () => {
    render(<App />);
    const card = screen.getByRole('button', { name: detailName });
    card.focus();
    const list = document.querySelector('.match-list');
    if (list) list.scrollTop = 123;
    fireEvent.click(card);
    expect(document.activeElement).toBe(await screen.findByRole('heading', { name: 'Match details' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: detailName }));
    expect(document.querySelector('.match-list')?.scrollTop).toBe(123);
  });

  it('updates an open match from fresh snapshots and keeps it visible when temporarily absent', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: detailName }));
    await screen.findByRole('heading', { name: 'Match details' });
    act(() =>
      useApp.setState({
        snapshot: {
          ...mockSnapshot,
          matches: mockSnapshot.matches.map((m) => (m.id === 'demo-1' ? { ...m, homeScore: 3, detail: "72'" } : m)),
        },
      }),
    );
    expect(document.querySelector('.detail-score')?.textContent).toContain('3 – 1');
    expect(document.querySelector('.detail-status')?.textContent).toContain("72'");
    act(() =>
      useApp.setState({
        snapshot: { ...mockSnapshot, matches: mockSnapshot.matches.filter((m) => m.id !== 'demo-1') },
      }),
    );
    expect(screen.getByRole('heading', { name: 'Match details' })).toBeTruthy();
    expect(document.querySelector('.detail-score')?.textContent).toContain('3 – 1');
    expect(document.querySelector('.detail-score')?.textContent).toContain('Saved');
    act(() =>
      useApp.setState({
        snapshot: {
          ...mockSnapshot,
          matches: mockSnapshot.matches.map((m) => (m.id === 'demo-1' ? { ...m, homeScore: 4, detail: "80'" } : m)),
        },
      }),
    );
    expect(document.querySelector('.detail-score')?.textContent).toContain('4 – 1');
    expect(document.querySelector('.detail-score')?.textContent).not.toContain('Saved');
  });

  it('marks a scheduled match saved when it disappears while open, but not a full-time result', async () => {
    render(<App />);
    fireEvent.click(document.querySelector('[data-match-id="demo-3"] .match-open')!);
    expect(await screen.findByRole('heading', { name: 'Match details' })).toBeTruthy();
    act(() =>
      useApp.setState({
        snapshot: { ...mockSnapshot, matches: mockSnapshot.matches.filter((m) => m.id !== 'demo-3') },
      }),
    );
    expect(document.querySelector('.detail-status')?.textContent).toContain('Kick-off');
    expect(document.querySelector('.detail-status')?.textContent).toContain('Saved');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(document.querySelector('[data-match-id="demo-5"] .match-open')!);
    await screen.findByRole('heading', { name: 'Match details' });
    act(() =>
      useApp.setState({
        snapshot: { ...mockSnapshot, matches: mockSnapshot.matches.filter((m) => m.id !== 'demo-5') },
      }),
    );
    expect(document.querySelector('.detail-status')?.textContent).toContain('FULL-TIME');
    expect(document.querySelector('.detail-status')?.textContent).not.toContain('Saved');
  });

  it('announces selected tabs, implements arrow/Home/End navigation and restores Settings focus', async () => {
    render(<App />);
    const settings = screen.getByRole('button', { name: 'Settings' });
    fireEvent.click(settings);
    expect(document.activeElement).toBe(await screen.findByRole('heading', { name: 'Settings' }));
    const teams = screen.getByRole('tab', { name: 'Teams' });
    for (const tab of screen.getAllByRole('tab'))
      expect(document.getElementById(tab.getAttribute('aria-controls') ?? '')).toBe(screen.getByRole('tabpanel'));
    expect(teams.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Appearance' }).tabIndex).toBe(-1);
    teams.focus();
    fireEvent.keyDown(teams, { key: 'ArrowRight' });
    const appearance = screen.getByRole('tab', { name: 'Appearance' });
    expect(document.activeElement).toBe(appearance);
    expect(appearance.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Appearance' })).toBeTruthy();
    fireEvent.keyDown(appearance, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'App' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Home' });
    expect(document.activeElement).toBe(teams);
    fireEvent.keyDown(teams, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'App' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(teams);
    fireEvent.keyDown(teams, { key: 'Escape' });
    expect(document.activeElement).toBe(settings);
  });

  it('separates valid empty schedules, startup loading and failed requests while preserving cached matches', async () => {
    await load({ ...structuredClone(mockSnapshot), matches: [] });
    const { unmount } = render(<App />);
    expect(screen.getByRole('heading', { name: 'No fixtures in this window' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    act(() => {
      useApp.setState({ snapshot: { ...mockSnapshot, matches: [], error: 'HTTP 500', scoreError: 'HTTP 500' } });
    });
    expect(screen.getByRole('heading', { name: 'Unable to update matches' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    act(() => {
      useApp.setState({ snapshot: { ...mockSnapshot, error: 'HTTP 500' } });
    });
    expect(screen.getByRole('button', { name: detailName })).toBeTruthy();
    expect(screen.queryByLabelText('Loading fixtures')).toBeNull();
    unmount();
    await load({ ...mockSnapshot, matches: [], updatedAt: null, fixtureUpdatedAt: null, refreshing: true });
    render(<App />);
    expect(screen.getByLabelText('Loading fixtures')).toBeTruthy();
  });

  it('explains native-only controls and provides full club names without changing compact on tab switches', async () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Hide to tray' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByText('Wolverhampton Wanderers')[0].title).toBe('Wolverhampton Wanderers');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compact layout' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.compact).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: 'App' }));
    expect(screen.getByRole('checkbox', { name: 'Launch with Windows' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Teams' }));
    expect(useApp.getState().snapshot?.settings.compact).toBe(true);
  });
  it('keeps match alert controls usable when a saved kickoff is malformed', async () => {
    const broken = { ...structuredClone(mockSnapshot.matches[0]), kickoff: 'not-a-date' };
    await load({ ...structuredClone(mockSnapshot), matches: [broken] });
    render(<App />);
    openRowAlerts(/More actions: Arsenal versus Chelsea/);
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts[broken.id]?.enabled).toBe(true));
    expect(useApp.getState().snapshot?.settings.matchAlerts[broken.id]?.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('announces a real score change once, and never on the first load or a re-render', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    const announcer = () => document.querySelector('[data-score-announcer]');
    expect(announcer()?.textContent).toBe('');
    const base = structuredClone(mockSnapshot);
    const scored = base.matches.map((m) => (m.id === 'demo-1' ? { ...m, homeScore: 3, detail: "72'" } : m));
    act(() => useApp.setState({ snapshot: { ...base, matches: scored } }));
    await waitFor(() => expect(announcer()?.textContent).toBe("Arsenal 3–1 Chelsea, 72'"));
    act(() => useApp.setState({ error: 'Could not save settings. Please try again.' }));
    expect(announcer()?.textContent).toBe("Arsenal 3–1 Chelsea, 72'");
    act(() => useApp.setState({ error: null }));
    expect(announcer()?.textContent).toBe("Arsenal 3–1 Chelsea, 72'");
  });

  it('keeps the Following filter from emptying the app during first run', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Following only' })).toBeNull();
    expect(screen.queryByText('No matches involving followed clubs')).toBeNull();
  });

  it('confirms a completed setup where the card was and leaves focus there', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    const card = screen.getByRole('region', { name: 'Pick your clubs' });
    fireEvent.click(within(card).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Follow 1 club' }));
    const confirmation = await screen.findByText(/^Following Arsenal/);
    expect(confirmation.textContent).toBe('Following Arsenal · 1 live now');
    await waitFor(() => expect(document.activeElement).toBe(confirmation.closest('.notice')));
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show followed clubs' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.followedOnly).toBe(true));
    await waitFor(() => expect(screen.queryByText(/^Following Arsenal/)).toBeNull());
  });

  it('acknowledges a skipped setup without claiming clubs were followed', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Pick your clubs' })).getByRole('button', { name: 'Skip' }),
    );
    expect(await screen.findByText('Setup done. Follow a club any time in Settings.')).toBeTruthy();
  });

  it('shows upcoming fixtures without duplicating the next match in the quiet live intro', async () => {
    const base = structuredClone(mockSnapshot);
    await load({
      ...base,
      matches: base.matches.filter((match) => match.status === 'scheduled'),
      updatedAt: '2026-10-29T12:00:00Z',
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByRole('heading', { name: 'No live matches' })).toBeTruthy();
    expect(screen.queryByText(/^Next: /)).toBeNull();
    const preview = document.querySelector('.empty-up-next');
    expect(preview?.querySelectorAll('article')).toHaveLength(2);
    expect(preview?.textContent).toContain('Manchester City');
  });

  it('says where postponed and cancelled fixtures are listed when Upcoming is empty', async () => {
    const base = structuredClone(mockSnapshot);
    await load({
      ...base,
      matches: base.matches.filter((match) => match.status === 'postponed' || match.status === 'cancelled'),
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(screen.getByText(/scheduled in the next 14 days/).textContent).toContain(
      'Postponed and cancelled fixtures are listed under All.',
    );
  });
});
