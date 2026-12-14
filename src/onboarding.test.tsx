// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { firstRunSnapshot, mockSnapshot } from './test-fixtures/fixtures';
import { useApp } from './store';
import type { Snapshot } from './types';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), enable: vi.fn(), disable: vi.fn() }));

async function load(snapshot: Snapshot) {
  useApp.setState({ snapshot, loading: false, error: null });
  await useApp.getState().load();
}
const saved = () => useApp.getState().snapshot?.settings;
const card = () => screen.getByRole('region', { name: 'Pick your clubs' });
afterEach(cleanup);

describe('first-run onboarding', () => {
  it('offers a skippable card only while nothing is followed and setup is pending', async () => {
    await load(structuredClone(firstRunSnapshot));
    const first = render(<App />);
    expect(card()).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Skip' })).toBeTruthy();
    first.unmount();

    // An install that already finished setup never sees the card again.
    await load(structuredClone(mockSnapshot));
    const returning = render(<App />);
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
    returning.unmount();

    // A legacy save without the field is treated as completed, not as first run.
    const legacy = structuredClone(mockSnapshot);
    delete legacy.settings.onboardingCompleted;
    await load(legacy);
    render(<App />);
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
  });

  it('offers the commit action only once a club is picked, and names it for the count', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    expect(within(card()).queryByRole('button', { name: /^Follow \d/ })).toBeNull();
    expect(within(card()).queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(within(card()).getByText(/Pick at least one club/)).toBeTruthy();

    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    expect(within(card()).getByRole('button', { name: 'Follow 1 club' })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'Chelsea' }));
    expect(within(card()).getByRole('button', { name: 'Follow 2 clubs' })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'Follow 2 clubs' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
  });

  it('hides the fixture filters while setup is on screen', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    // One search field and one competition choice during setup, not three.
    expect(screen.queryByRole('searchbox', { name: 'Search matches' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Following only' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Search matches' })).toBeTruthy();
  });

  it('persists the chosen clubs with their identity and finishes setup', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Follow 1 club' }));

    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.favorites).toEqual(['359']);
    expect(saved()?.favoriteClubs?.['359']).toMatchObject({ id: '359', name: 'Arsenal' });
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
  });

  it('skipping finishes setup without following anything', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.favorites).toEqual([]);
    expect(saved()?.favoriteClubs).toEqual({});
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
  });

  it('asks before a skip throws away picked clubs', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Skip' }));
    expect(saved()?.onboardingCompleted).not.toBe(true);

    fireEvent.click(within(card()).getByRole('button', { name: 'Keep picking' }));
    await waitFor(() => expect(document.activeElement).toBe(within(card()).getByRole('button', { name: 'Skip' })));
    expect(within(card()).getByRole('button', { name: 'Arsenal' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(card()).getByRole('button', { name: 'Skip' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Discard 1 pick' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.favorites).toEqual([]);
  });

  it('lands on the All tab with all supported leagues enabled after finishing or skipping', async () => {
    await load(structuredClone(firstRunSnapshot));
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Follow 1 club' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.competitionView).toBe('all');
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    first.unmount();

    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.competitionView).toBe('all');
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('can be reopened explicitly from Settings', async () => {
    await load(structuredClone(mockSnapshot));
    render(<App />);
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'App' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick your clubs' }));
    await waitFor(() => expect(card()).toBeTruthy());
  });

  it('searches every bundled club and states how many match', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    const input = within(card()).getByRole('searchbox', { name: 'Search clubs to follow' });
    fireEvent.change(input, { target: { value: 'united' } });
    expect(within(card()).getByText('3 clubs match “united”')).toBeTruthy();
    for (const name of ['Manchester United', 'Newcastle United', 'Leeds United']) {
      expect(within(card()).getByRole('button', { name })).toBeTruthy();
    }
    fireEvent.change(input, { target: { value: 'Benfica' } });
    expect(within(card()).getByRole('button', { name: 'Benfica' })).toBeTruthy();
    fireEvent.change(input, { target: { value: 'no such club' } });
    expect(within(card()).getByText('No clubs match “no such club”.')).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: 'Benfica' })).toBeNull();
  });

  it('browses the whole club list on request instead of stopping at the featured eight', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    expect(within(card()).queryByRole('button', { name: 'Everton' })).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: /^Browse all \d+ clubs$/ }));
    expect(within(card()).getByRole('button', { name: 'Everton' })).toBeTruthy();
    expect(within(card()).getByText(/^All \d+ clubs$/)).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Show featured clubs' })).toBeTruthy();
  });

  it('summarises the selection and removes a pick from the summary', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    expect(within(card()).getByText('Selected (1)')).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Follow 1 club' })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'Remove Arsenal from your selection' }));
    expect(within(card()).queryByText('Selected (1)')).toBeNull();
    expect(within(card()).queryByRole('button', { name: /^Follow \d/ })).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
  });

  it('keeps picks while the app opens Settings and comes back', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to matches' }));
    expect(within(card()).getByRole('button', { name: 'Arsenal' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(card()).getByRole('button', { name: 'Follow 1 club' })).toBeTruthy();

    fireEvent.click(within(card()).getByRole('button', { name: 'Follow 1 club' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
  });

  it('does not restore a draft after setup finished', async () => {
    await load(structuredClone(firstRunSnapshot));
    const first = render(<App />);
    fireEvent.click(within(card()).getByRole('button', { name: 'Arsenal' }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Follow 1 club' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    first.unmount();

    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    expect(within(card()).getByRole('button', { name: 'Arsenal' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(card()).queryByText('Selected (1)')).toBeNull();
  });
});
