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
afterEach(cleanup);

describe('first-run onboarding', () => {
  it('offers a skippable card only while nothing is followed and setup is pending', async () => {
    await load(structuredClone(firstRunSnapshot));
    const first = render(<App />);
    expect(screen.getByRole('region', { name: 'Pick your clubs' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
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
    const card = screen.getByRole('region', { name: 'Pick your clubs' });
    fireEvent.click(within(card).getByRole('button', { name: /Arsenal/ }));
    fireEvent.click(within(card).getByRole('button', { name: /Follow 1 club/ }));

    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.favorites).toEqual(['359']);
    expect(saved()?.favoriteClubs?.['359']).toMatchObject({ id: '359', name: 'Arsenal' });
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
  });

  it('skipping finishes setup without following anything', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.favorites).toEqual([]);
    expect(saved()?.favoriteClubs).toEqual({});
    expect(screen.queryByRole('region', { name: 'Pick your clubs' })).toBeNull();
  });

  it('stores the competition picked during setup and filters the club list by it', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    const card = screen.getByRole('region', { name: 'Pick your clubs' });
    fireEvent.click(within(card).getByRole('button', { name: 'Champions League' }));
    expect(within(card).getByRole('button', { name: 'Champions League' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(card).getByRole('button', { name: /Real Madrid/ })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(saved()?.onboardingCompleted).toBe(true));
    expect(saved()?.competitionView).toBe('championsLeague');
  });

  it('searches clubs outside the featured eight', async () => {
    await load(structuredClone(firstRunSnapshot));
    render(<App />);
    const card = screen.getByRole('region', { name: 'Pick your clubs' });
    fireEvent.change(within(card).getByRole('searchbox', { name: 'Search clubs to follow' }), {
      target: { value: 'Benfica' },
    });
    expect(within(card).getByRole('button', { name: /Benfica/ })).toBeTruthy();
    fireEvent.change(within(card).getByRole('searchbox', { name: 'Search clubs to follow' }), {
      target: { value: 'no such club' },
    });
    expect(within(card).queryByRole('button', { name: /Benfica/ })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Continue' })).toBeTruthy();
  });
});
