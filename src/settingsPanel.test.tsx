// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from './components/SettingsPanel';
import { defaults, mockMatches } from './test-fixtures/fixtures';
import type { Settings } from './types';

afterEach(cleanup);

function show(settings: Settings = defaults) {
  const save = vi.fn<(patch: Partial<Settings>) => Promise<void>>(async () => {});
  const onKeyDown = vi.fn();
  const view = render(
    <div onKeyDown={onKeyDown}>
      <SettingsPanel settings={settings} save={save} back={() => {}} matches={mockMatches} />
    </div>,
  );
  view.container.querySelectorAll('.badge img').forEach((image) => fireEvent.load(image));
  return { save, onKeyDown, ...view };
}

describe('settings panel', () => {
  it('clears a nonempty search before letting Escape reach the parent', () => {
    const { onKeyDown } = show();
    const search = screen.getByRole('searchbox', { name: 'Search clubs' });
    fireEvent.change(search, { target: { value: 'Arsenal' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect((search as HTMLInputElement).value).toBe('');
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: 'Escape' });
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
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search clubs' })));
  });

  it('keeps names for legacy followed clubs without listing them as Champions League clubs', () => {
    show({ ...defaults, favorites: ['371'], favoriteClubs: {} });
    const followed = screen.getByRole('region', { name: /Followed clubs/ });
    expect(within(followed).getByText('West Ham United')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Follow West Ham United' })).toBeNull();
  });

  it('keeps reminder timing available for enabled match bells', () => {
    const { rerender } = show({ ...defaults, reminders: false });
    fireEvent.click(screen.getByRole('tab', { name: 'Alerts' }));
    expect((screen.getByRole('combobox', { name: 'Reminder time' }) as HTMLSelectElement).disabled).toBe(true);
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
    expect((screen.getByRole('combobox', { name: 'Reminder time' }) as HTMLSelectElement).disabled).toBe(false);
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
    fireEvent.click(screen.getByRole('button', { name: 'System' }));
    expect(save).toHaveBeenCalledWith({ theme: 'system' });
  });
});
