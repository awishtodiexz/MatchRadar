// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { mockSnapshot } from './test-fixtures/fixtures';
import { openRowAlerts } from './test-fixtures/rowAlerts';
import { useApp } from './store';
import App from './App';
import { MatchCard } from './components/MatchCard';
import type { Settings } from './types';
import { isEnabled } from '@tauri-apps/plugin-autostart';

const bridge = vi.hoisted(() => ({ native: false, invoke: vi.fn(), minimize: vi.fn(), hide: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => bridge.native, invoke: bridge.invoke }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ minimize: bridge.minimize, hide: bridge.hide }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/plugin-autostart', () => ({
  isEnabled: vi.fn().mockResolvedValue(false),
  enable: vi.fn(),
  disable: vi.fn(),
}));
beforeEach(async () => {
  bridge.native = false;
  bridge.invoke.mockReset();
  bridge.minimize.mockReset();
  bridge.hide.mockReset();
  useApp.setState({
    snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings } },
    loading: false,
    error: null,
  });
  await useApp.getState().load();
});
afterEach(cleanup);
describe('widget controls', () => {
  it('keeps a Windows startup read failure visible when opening the App tab', async () => {
    bridge.native = true;
    vi.mocked(isEnabled).mockRejectedValueOnce(new Error('Startup unavailable'));
    bridge.invoke.mockImplementation((command: string) =>
      Promise.resolve(command === 'get_snapshot' ? mockSnapshot : undefined),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await waitFor(() => expect(isEnabled).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('tab', { name: 'App' }));
    expect(
      await screen.findByText('Could not read the Windows startup setting. Reopen Settings to try again.'),
    ).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Launch with Windows' }).hasAttribute('disabled')).toBe(true);
  });
  it('persists an opacity change when Settings is left before the debounce', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const slider = screen.getByLabelText(/Panel opacity/);
    fireEvent.change(slider, { target: { value: '70' } });
    expect(useApp.getState().snapshot?.settings.opacity).toBe(96);
    expect(useApp.getState().opacityPreview).toBe(70);
    fireEvent.click(screen.getByRole('button', { name: 'Back to matches' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.opacity).toBe(70));
    expect(useApp.getState().opacityPreview).toBeNull();
  });
  it('compacts stoppage time so the live clock pill can contain it', () => {
    render(
      <MatchCard
        match={{ ...mockSnapshot.matches[0], status: 'live', detail: "90'+2'", scoreStale: false }}
        settings={mockSnapshot.settings}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText("90+2'")).toBeTruthy();
  });
  it('labels forfeit and abandoned cards by their real outcome', () => {
    const { unmount } = render(
      <MatchCard
        match={{ ...mockSnapshot.matches[0], status: 'fulltime', detail: 'Forfeit', homeScore: 3, awayScore: 0 }}
        settings={mockSnapshot.settings}
        onOpen={vi.fn()}
      />,
    );
    expect(document.querySelector('.fixture-time')?.textContent).toBe('FF');
    expect(screen.getByRole('button', { name: /Match details:/, description: /3 to 0, Forfeit/ })).toBeTruthy();
    unmount();
    render(
      <MatchCard
        match={{
          ...mockSnapshot.matches[0],
          status: 'cancelled',
          detail: 'Abandoned',
          homeScore: null,
          awayScore: null,
        }}
        settings={mockSnapshot.settings}
        onOpen={vi.fn()}
      />,
    );
    expect(document.querySelector('.fixture-time')?.textContent).toBe('Abandoned');
    expect(screen.getByRole('button', { name: /^More actions:/ }).hasAttribute('data-alert-state')).toBe(false);
  });

  it('shows partial fixture success and saved live scores without claiming they were freshly confirmed', async () => {
    bridge.native = true;
    const snapshot = {
      ...mockSnapshot,
      settings: { ...mockSnapshot.settings },
      partial: true,
      error: 'Scores: HTTP 500',
      scoreError: 'HTTP 500',
      updatedAt: '2026-10-28T11:00:00Z',
      fixtureUpdatedAt: '2026-10-28T12:00:00Z',
      matches: mockSnapshot.matches.map((m) => ({
        ...m,
        scoreStale: m.status === 'live' || m.status === 'halftime' || m.status === 'suspended',
      })),
    };
    bridge.invoke.mockImplementation((command: string) =>
      Promise.resolve(command === 'get_snapshot' ? snapshot : undefined),
    );
    render(<App />);
    expect(await screen.findByText('Partial update · some data may be stale')).toBeTruthy();
    const card = document.querySelector('[data-match-id="demo-1"]');
    const clock = card?.querySelector('.fixture-time');
    expect(clock?.textContent).toContain('67′');
    expect(clock?.classList.contains('is-live')).toBe(false);
    expect(card?.querySelector('.fixture-time')?.textContent).toContain('Saved');
    expect(screen.getByRole('heading', { name: /SAVED LIVE SCORES/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /SAVED LIVE SCORES/ }).classList.contains('live-group')).toBe(false);
    expect(document.querySelector('footer')?.textContent).toContain('Live scores saved');
    expect(
      bridge.invoke.mock.calls.every(([command]) =>
        [
          'get_snapshot',
          'set_poll_context',
          'check_global_shortcut',
          'get_notification_target',
          'get_recent_results',
        ].includes(command),
      ),
    ).toBe(true);
    expect(bridge.invoke).toHaveBeenCalledWith('check_global_shortcut', { retry: false });
  });
  it('round-trips a match subscription through the native settings bridge', async () => {
    bridge.native = true;
    let persisted = { ...mockSnapshot, settings: { ...mockSnapshot.settings, matchAlerts: {} } };
    bridge.invoke.mockImplementation((command: string, args?: { settings: typeof mockSnapshot.settings }) => {
      if (command === 'save_settings' && args) persisted = { ...persisted, settings: args.settings };
      return Promise.resolve(command === 'get_snapshot' ? persisted : args?.settings);
    });
    render(<App />);
    openRowAlerts(/More actions: Arsenal versus Chelsea, match alerts Active via followed club/);
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    await waitFor(() => expect(persisted.settings.matchAlerts).toHaveProperty('demo-1'));
    await useApp.getState().load();
    expect(screen.getByRole('button', { name: 'More actions: Arsenal versus Chelsea, match alerts On' })).toBeTruthy();
    expect(bridge.invoke.mock.calls.some(([command]) => command === 'refresh')).toBe(false);
  });
  it('sets a match alert from the row menu, persists its override, and can mute team alerts', async () => {
    render(<App />);
    const bell = screen.getByRole('button', {
      name: /More actions: Arsenal versus Chelsea, match alerts Active via followed club/,
    });
    expect(bell.closest('button button')).toBeNull();
    openRowAlerts(/More actions: Arsenal versus Chelsea/);
    expect(useApp.getState().snapshot?.settings.matchAlerts['demo-1']).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts['demo-1'].enabled).toBe(true));
    expect(screen.queryByText('Match details')).toBeNull();
    // Auto-closes after saving; reopen to mute.
    openRowAlerts('More actions: Arsenal versus Chelsea, match alerts On');
    expect(screen.getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Muted' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts['demo-1'].enabled).toBe(false));
    await useApp.getState().load();
    expect(
      screen.getByRole('button', { name: 'More actions: Arsenal versus Chelsea, match alerts Muted' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: /LIVE NOW/ })).toBeTruthy();
    expect(screen.getByText(/Next 14 days and recent results/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByText('Alerts', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.matchAlerts).toEqual({}));
  });
  it('hides to the tray instead of minimizing to the taskbar and leaves compact mode in Appearance', async () => {
    bridge.native = true;
    bridge.hide.mockResolvedValue(undefined);
    bridge.minimize.mockResolvedValue(undefined);
    bridge.invoke.mockImplementation((command: string) =>
      command === 'get_snapshot' ? Promise.resolve(mockSnapshot) : Promise.resolve(),
    );
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Minimize widget' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hide to tray' }));
    await waitFor(() => expect(bridge.invoke).toHaveBeenCalledWith('hide_to_tray'));
    expect(bridge.minimize).not.toHaveBeenCalled();
    expect(useApp.getState().snapshot?.settings.compact).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByText('Appearance'));
    expect(screen.getByLabelText(/Compact layout/)).toBeTruthy();
  });
  it('keeps start-hidden unavailable until launch at sign-in is on', async () => {
    bridge.native = true;
    vi.mocked(isEnabled).mockResolvedValueOnce(true);
    bridge.invoke.mockImplementation((command: string, args?: { settings: Settings }) =>
      Promise.resolve(command === 'get_snapshot' ? mockSnapshot : args?.settings),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'App' }));
    const toggle = await screen.findByRole('checkbox', { name: 'Start hidden in tray' });
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(useApp.getState().snapshot?.settings.startHidden).toBe(true));
  });
  it('preserves update time when appearance changes', async () => {
    const updated = useApp.getState().snapshot?.updatedAt;
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Always on top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'App' }));
    expect(screen.queryByRole('checkbox', { name: /Following only/ })).toBeNull();
    expect((screen.getByRole('checkbox', { name: /Always on top/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    fireEvent.change(screen.getByLabelText(/Panel opacity/), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(useApp.getState().snapshot?.settings.theme).toBe('light'));
    expect(useApp.getState().snapshot?.updatedAt).toBe(updated);
    expect(document.querySelector('.shell')?.classList.contains('theme-light')).toBe(true);
  });
  it('serializes native patches while an older snapshot races the saves', async () => {
    bridge.native = true;
    let releaseSave: (() => void) | undefined;
    let releaseLoad: ((value: typeof mockSnapshot) => void) | undefined;
    bridge.invoke.mockImplementation((command: string, args?: { settings: Settings }) => {
      if (command === 'save_settings' && args && !releaseSave)
        return new Promise<Settings>((resolve) => {
          releaseSave = () => resolve(args.settings);
        });
      if (command === 'get_snapshot')
        return new Promise((resolve) => {
          releaseLoad = resolve;
        });
      return Promise.resolve(args?.settings);
    });
    const first = useApp.getState().save({ alwaysOnTop: false });
    const second = useApp.getState().save({ theme: 'light', opacity: 70 });
    await waitFor(() => expect(releaseSave).toBeDefined());
    const stale = useApp.getState().load();
    releaseSave?.();
    await first;
    await second;
    releaseLoad?.(mockSnapshot);
    await stale;
    const calls = bridge.invoke.mock.calls.filter(([command]) => command === 'save_settings');
    expect(calls).toHaveLength(2);
    expect(calls[1][1].settings).toMatchObject({ alwaysOnTop: false, theme: 'light', opacity: 70 });
    expect(useApp.getState().snapshot?.settings).toMatchObject({ alwaysOnTop: false, theme: 'light', opacity: 70 });
  });
  it('retries a trusted crest through the small variants before showing initials', async () => {
    render(<App />);
    const image = document.querySelector('.match-row .badge img') as HTMLImageElement;
    expect(image.src).toContain('/500-dark/');
    fireEvent.error(image);
    expect(image.src).toContain('/500/');
    fireEvent.error(image);
    // Final fallback is the raw 500px asset before initials.
    expect(image.src).toMatch(/\/teamlogos\/soccer\/500\/\d+\.png$/);
    fireEvent.error(image);
    await waitFor(() => expect(image.isConnected).toBe(false));
    expect(screen.getAllByText('ARS').length).toBeGreaterThan(0);
  });
  it('keeps a later optimistic preference visible when an earlier save finishes', async () => {
    bridge.native = true;
    const releases: Array<() => void> = [];
    bridge.invoke.mockImplementation(
      (_command: string, args: { settings: Settings }) =>
        new Promise<Settings>((resolve) => releases.push(() => resolve(args.settings))),
    );
    const first = useApp.getState().save({ alwaysOnTop: false });
    await waitFor(() => expect(releases).toHaveLength(1));
    const second = useApp.getState().save({ theme: 'light' });
    releases[0]();
    await first;
    expect(useApp.getState().snapshot?.settings.theme).toBe('light');
    await waitFor(() => expect(releases).toHaveLength(2));
    releases[1]();
    await second;
  });
  it('persists compact and theme through the native bridge without requesting refresh', async () => {
    bridge.native = true;
    let persisted = { ...mockSnapshot, settings: { ...mockSnapshot.settings } };
    bridge.invoke.mockImplementation((command: string, args?: { settings: typeof persisted.settings }) => {
      if (command === 'save_settings' && args) persisted = { ...persisted, settings: args.settings };
      return Promise.resolve(command === 'get_snapshot' ? persisted : args?.settings);
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByText('Appearance'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Compact layout/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(persisted.settings).toMatchObject({ compact: true, theme: 'light' }));
    await useApp.getState().load();
    expect(document.querySelector('.shell')?.classList.contains('compact-view')).toBe(true);
    expect(useApp.getState().snapshot?.settings).toMatchObject({ compact: true, theme: 'light' });
    expect(persisted.updatedAt).toBe(mockSnapshot.updatedAt);
    expect(bridge.invoke.mock.calls.some(([command]) => command === 'refresh')).toBe(false);
  });
  it('rolls back a failed native save and keeps a later unrelated edit', async () => {
    bridge.native = true;
    let persisted = { ...mockSnapshot, settings: { ...mockSnapshot.settings } };
    bridge.invoke.mockImplementation((command: string, args?: { settings: typeof persisted.settings }) => {
      if (command === 'get_snapshot') return Promise.resolve(persisted);
      if (args?.settings.alwaysOnTop === false) return Promise.reject(new Error('Disk unavailable'));
      if (args) persisted = { ...persisted, settings: args.settings };
      return Promise.resolve(args?.settings);
    });
    const pin = useApp.getState().save({ alwaysOnTop: false });
    const theme = useApp.getState().save({ theme: 'light' });
    await pin;
    await theme;
    expect(persisted.settings).toMatchObject({ alwaysOnTop: true, theme: 'light' });
    expect(useApp.getState().snapshot?.settings).toMatchObject({ alwaysOnTop: true, theme: 'light' });
    expect(useApp.getState().error).toMatch(/Could not save/);
  });
});
