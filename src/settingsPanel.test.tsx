// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from './components/SettingsPanel';
import { defaults, mockMatches } from './test-fixtures/fixtures';
import type { Settings } from './types';

afterEach(cleanup);

function show(settings: Settings = defaults, shortcutUnavailable = false) {
  const save = vi.fn<(patch: Partial<Settings>) => Promise<void>>(async () => {});
  const onKeyDown = vi.fn();
  const view = render(
    <div onKeyDown={onKeyDown}>
      <SettingsPanel
        settings={settings}
        save={save}
        back={() => {}}
        matches={mockMatches}
        shortcutUnavailable={shortcutUnavailable}
      />
    </div>,
  );
  view.container.querySelectorAll('.badge img').forEach((image) => fireEvent.load(image));
  return { save, onKeyDown, ...view };
}

const search = () => screen.getByRole('searchbox', { name: 'Search clubs' });

describe('settings panel', () => {
  it('clears a nonempty search before letting Escape reach the parent', () => {
    const { onKeyDown } = show();
    const input = search();
    fireEvent.change(input, { target: { value: 'Arsenal' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onKeyDown).toHaveBeenCalledOnce();
    expect(screen.queryByRole('checkbox', { name: 'Following only' })).toBeNull();
  });

  it('sorts club groups and allows removing saved unknown favorites', () => {
    const { save } = show({ ...defaults, favorites: ['363', '359', 'missing'] });
    const followed = screen.getByRole('region', { name: /Followed clubs/ });
    expect(
      within(followed)
        .getAllByRole('button')
        .filter((b) => b.classList.contains('club'))
        .map((button) => button.textContent),
    ).toEqual(['Arsenal', 'Chelsea']);
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow Saved club' }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ favorites: ['363', '359'] }));
  });

  it('visibly distinguishes multiple saved unknown favorites without leaking IDs and preserves removal focus', async () => {
    show({ ...defaults, favorites: ['missing-one', 'missing-two'] });
    expect(screen.getByText('Saved club 1')).toBeTruthy();
    expect(screen.getByText('Saved club 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow Saved club 1' }));
    await waitFor(() => expect(document.activeElement).toBe(search()));
  });

  it('keeps names for legacy followed clubs without listing them as Champions League clubs', () => {
    show({ ...defaults, favorites: ['371'], favoriteClubs: {} });
    const followed = screen.getByRole('region', { name: /Followed clubs/ });
    expect(within(followed).getByText('West Ham United')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Follow West Ham United' })).toBeNull();
  });

  it('keeps league catalogs closed until asked, with the count on the disclosure', () => {
    const { save } = show();
    expect(screen.queryByRole('button', { name: 'Aston Villa' })).toBeNull();
    const disclosure = screen.getByRole('button', { name: /^Show all \d+ Premier League clubs$/ });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('region', { name: /Premier League/ }).textContent).toMatch(/Premier League\s*\d+/);
    fireEvent.click(disclosure);
    expect(screen.getByRole('button', { name: 'Aston Villa' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^Hide all \d+ Premier League clubs$/ }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(save).not.toHaveBeenCalled();
  });

  it('searches every catalog at once, including clubs inside a closed one', () => {
    show();
    expect(screen.queryByRole('region', { name: /Champions League/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Benfica' })).toBeNull();
    fireEvent.change(search(), { target: { value: 'Benfica' } });
    expect(
      within(screen.getByRole('region', { name: /Champions League/ })).getByRole('button', { name: 'Benfica' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Premier League clubs$/ })).toBeNull();
    expect(screen.queryByRole('region', { name: /Premier League/ })).toBeNull();
  });

  it('opens the catalog that receives an unfollowed club and keeps keyboard focus on it', async () => {
    const view = show({ ...defaults, favorites: ['359'], favoriteClubs: {} });
    const followed = screen.getByRole('region', { name: /Followed clubs/ });
    fireEvent.click(within(followed).getByRole('button', { name: 'Arsenal' }));
    view.rerender(
      <div>
        <SettingsPanel
          settings={{ ...defaults, favorites: [], favoriteClubs: {} }}
          save={async () => {}}
          back={() => {}}
          matches={mockMatches}
        />
      </div>,
    );
    const premier = screen.getByRole('region', { name: /Premier League/ });
    await waitFor(() => expect(document.activeElement).toBe(within(premier).getByRole('button', { name: 'Arsenal' })));
  });

  it('confirms before unfollowing every club', async () => {
    const { save } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow all 6' }));
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(save).not.toHaveBeenCalled();
    const trigger = screen.getByRole('button', { name: 'Unfollow all 6' });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(save).toHaveBeenCalledWith({ favorites: [], favoriteClubs: {} });
  });

  it('keeps reminder timing available for enabled match bells', () => {
    const { rerender } = show({ ...defaults, reminders: false });
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    expect((screen.getByRole('combobox', { name: 'Remind me: reminder time' }) as HTMLSelectElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Turn on kick-off reminders or a match bell/)).toBeTruthy();
    rerender(
      <div>
        <SettingsPanel
          settings={{
            ...defaults,
            reminders: false,
            matchAlerts: { game: { enabled: true, expiresAt: '2030-01-01' } },
          }}
          save={async () => {}}
          back={() => {}}
          matches={mockMatches}
        />
      </div>,
    );
    expect((screen.getByRole('combobox', { name: 'Remind me: reminder time' }) as HTMLSelectElement).disabled).toBe(
      false,
    );
  });

  it('describes kick-off alerts as a followed-club setting', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    expect(screen.getByRole('checkbox', { name: 'Match kicks off' })).toBeTruthy();
    expect(screen.getByText(/Notify when a followed club’s match starts/)).toBeTruthy();
    expect(screen.getByText(/match bell set to On sends reminder, kick-off, goal and half-time/)).toBeTruthy();
    expect(screen.getByText(/Full-time result and red-card alerts also need their switches/)).toBeTruthy();
  });

  it('requires confirmation before resetting match overrides', () => {
    const { save } = show({ ...defaults, matchAlerts: { game: { enabled: false, expiresAt: '2030-01-01' } } });
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(save).toHaveBeenCalledWith({ matchAlerts: {} });
  });

  it('saves system theme without changing other preferences', () => {
    const { save } = show({ ...defaults, followedOnly: true });
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'System' }));
    expect(save).toHaveBeenCalledWith({ theme: 'system' });
  });

  it('names the system clock preference the same way as the theme', () => {
    const { save } = show();
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    const clock = within(screen.getByRole('group', { name: 'Clock format' }));
    fireEvent.click(clock.getByRole('button', { name: 'System' }));
    expect(save).toHaveBeenCalledWith({ timeFormat: 'system' });
  });

  it('saves text size, grouping and temperature from the shared segmented control', () => {
    const { save } = show();
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Text size' })).getByRole('button', { name: '125%' }));
    expect(save).toHaveBeenCalledWith({ textSize: 125 });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Group matches by' })).getByRole('button', { name: 'Competition' }),
    );
    expect(save).toHaveBeenCalledWith({ fixtureGrouping: 'competition' });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Temperature unit' })).getByRole('button', { name: '°F' }),
    );
    expect(save).toHaveBeenCalledWith({ temperatureUnit: 'fahrenheit' });
  });

  it('saves live in-app feedback toggles with safe defaults and disables followed-only when highlights are off', () => {
    const { save, rerender } = show();
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    expect(screen.getByText('Live in-app feedback')).toBeTruthy();
    const highlights = screen.getByRole('checkbox', { name: 'Live event highlights' }) as HTMLInputElement;
    const followedOnly = screen.getByRole('checkbox', { name: 'Followed clubs only' }) as HTMLInputElement;
    expect(highlights.checked).toBe(true);
    expect(followedOnly.checked).toBe(false);
    expect(followedOnly.disabled).toBe(false);
    fireEvent.click(highlights);
    expect(save).toHaveBeenCalledWith({ liveEventHighlights: false });
    fireEvent.click(followedOnly);
    expect(save).toHaveBeenCalledWith({ followedOnlyHighlights: true });

    rerender(
      <div>
        <SettingsPanel
          settings={{ ...defaults, liveEventHighlights: false, followedOnlyHighlights: true }}
          save={async () => {}}
          back={() => {}}
          matches={mockMatches}
        />
      </div>,
    );
    expect((screen.getByRole('checkbox', { name: 'Followed clubs only' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('offers the global shortcut presets, saves changes and shows the conflict hint only when active', () => {
    const { save } = show({ ...defaults, globalShortcut: 'Ctrl+Alt+M' }, true);
    fireEvent.click(screen.getByRole('tab', { name: 'App' }));
    const select = screen.getByRole('combobox', { name: 'Global shortcut' }) as HTMLSelectElement;
    expect(select.value).toBe('Ctrl+Alt+M');
    expect([...select.options].map((option) => option.value)).toEqual([
      'Ctrl+Shift+M',
      'Ctrl+Alt+M',
      'Alt+Shift+M',
      'Off',
    ]);
    expect(screen.getByText(/Ctrl\+Alt\+M is unavailable/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Widget controls' }).textContent).toContain('System tray icon');
    fireEvent.change(select, { target: { value: 'Alt+Shift+M' } });
    expect(save).toHaveBeenCalledWith({ globalShortcut: 'Alt+Shift+M' });
    fireEvent.change(select, { target: { value: 'Off' } });
    expect(save).toHaveBeenCalledWith({ globalShortcut: 'Off' });
    cleanup();

    show({ ...defaults, globalShortcut: 'Off' }, true);
    fireEvent.click(screen.getByRole('tab', { name: 'App' }));
    expect(screen.queryByText(/is unavailable/)).toBeNull();
    expect((screen.getByRole('combobox', { name: 'Global shortcut' }) as HTMLSelectElement).value).toBe('Off');
    expect(screen.getByRole('group', { name: 'Widget controls' }).textContent).toContain('Off');
    cleanup();

    show(undefined, false);
    fireEvent.click(screen.getByRole('tab', { name: 'App' }));
    expect((screen.getByRole('combobox', { name: 'Global shortcut' }) as HTMLSelectElement).value).toBe('Ctrl+Shift+M');
    expect(
      [...screen.getByRole('group', { name: 'Widget controls' }).querySelectorAll('kbd')].map((kbd) => kbd.textContent),
    ).toEqual(['Esc', 'Ctrl+=', 'Ctrl+−', 'Ctrl+0', 'Ctrl+Shift+M']);
    expect(screen.queryByText(/is unavailable/)).toBeNull();
  });

  it('shows an error when saving a favorite fails', async () => {
    const failing = vi.fn(async () => {
      throw new Error('disk full');
    });
    render(<SettingsPanel settings={defaults} save={failing} back={() => {}} matches={mockMatches} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arsenal' }));
    expect(await screen.findByText('Could not save settings. Please try again.')).toBeTruthy();
    cleanup();
    render(<SettingsPanel settings={defaults} save={async () => false} back={() => {}} matches={mockMatches} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arsenal' }));
    expect(await screen.findByText('Could not save settings. Please try again.')).toBeTruthy();
  });
});
