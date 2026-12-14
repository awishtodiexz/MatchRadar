// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { mockSnapshotWithUcl, uclMatch } from './test-fixtures/fixtures';
import { competitionStatus, resultsStatus } from './freshness';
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
const compTrigger = () => screen.getByRole('button', { name: /^Competition:/ });
const setCompetitions = (target: string[]) => {
  fireEvent.click(compTrigger());
  const options = screen.getAllByRole('option');
  const wanted = new Set(target);
  // First select any wanted option that isn't selected yet (avoids hitting the 1-left guard)
  for (const opt of options) {
    const label = opt.getAttribute('aria-label') ?? '';
    if (wanted.has(label) && opt.getAttribute('aria-selected') !== 'true') fireEvent.click(opt);
  }
  // Then uncheck any currently selected league that isn't wanted
  for (const opt of options) {
    const label = opt.getAttribute('aria-label') ?? '';
    if (label === 'All competitions') continue;
    if (!wanted.has(label) && opt.getAttribute('aria-selected') === 'true') fireEvent.click(opt);
  }
  fireEvent.mouseDown(document.body);
};
const selectCompetition = (name: 'Premier League' | 'Champions League') => setCompetitions([name]);

beforeEach(async () => {
  await load(structuredClone(mockSnapshotWithUcl));
});
afterEach(cleanup);

describe('competition selector', () => {
  it('defaults to the Premier League and hides Champions League fixtures', () => {
    render(<App />);
    expect(compTrigger().textContent).toContain('Premier League');
    expect(screen.queryByRole('button', { name: /Match details:.*Real Madrid.*Bayern Munich/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Live' }).textContent).toContain('4');
  });

  it('switches to Champions League and persists the choice optimistically', async () => {
    render(<App />);
    selectCompetition('Champions League');
    await waitFor(() => expect(compTrigger().textContent).toContain('Champions League'));
    expect(screen.getByRole('button', { name: /Match details:.*Real Madrid.*Bayern Munich/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeNull();
    expect(useApp.getState().snapshot?.settings.competitionView).toBe('championsLeague');
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });

  it('keeps a failed Champions League score check unavailable instead of checking', async () => {
    const base = structuredClone(mockSnapshotWithUcl);
    await load({ ...base, leagueStatus: { 'uefa.champions': { scoreError: 'HTTP 503' } } });
    render(<App />);
    selectCompetition('Champions League');
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText('Live status unavailable')).toBeTruthy();
    expect(screen.getByText(/Scores unavailable/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Live' }).textContent).toBe('Live—');
  });

  it('reports a confirmed quiet Champions League score check as no live matches', async () => {
    const base = structuredClone(mockSnapshotWithUcl);
    await load({
      ...base,
      leagueStatus: {
        'uefa.champions': { updatedAt: '2026-10-29T12:00:00Z', fixtureUpdatedAt: '2026-10-29T11:00:00Z' },
      },
    });
    render(<App />);
    selectCompetition('Champions League');
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(screen.getByText(/No live matches/)).toBeTruthy();
    expect(screen.getByText('Scores updated')).toBeTruthy();
  });

  it('tags each fixture with its competition, or groups under headings when asked to', async () => {
    render(<App />);
    setCompetitions(['Premier League', 'Champions League']);
    await waitFor(() => expect(compTrigger().textContent).toContain('2 leagues'));
    expect(screen.getByRole('button', { name: /Match details:.*Real Madrid.*Bayern Munich/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeTruthy();
    const competitionOf = (name: RegExp) => {
      const card = screen.getByRole('button', { name }).closest('article');
      return (
        card?.querySelector('.competition-tag')?.getAttribute('title') ??
        card?.closest('section')?.querySelector('.group-competition')?.textContent?.replace(/^, /, '')
      );
    };
    expect(document.querySelectorAll('.competition-group-title')).toHaveLength(0);
    expect(competitionOf(/Match details:.*Real Madrid.*Bayern Munich/)).toBe('Champions League');
    expect(competitionOf(/Match details:.*Arsenal.*Chelsea/)).toBe('Premier League');
    await act(async () => {
      await useApp.getState().save({ fixtureGrouping: 'competition' });
    });
    expect(document.querySelectorAll('.competition-tag')).toHaveLength(0);
    expect(document.querySelectorAll('.competition-group-title').length).toBeGreaterThan(0);
    const cards = [...document.querySelectorAll<HTMLElement>('[data-match-id]')].map((card) => card.dataset.matchId);
    expect(cards).toContain(uclMatch.id);
    const uclCard = screen.getByRole('button', { name: /Match details:.*Real Madrid.*Bayern Munich/ });
    expect(uclCard.closest('.competition-group')?.textContent).toContain('Champions League');
    expect(uclCard.closest('article')?.getAttribute('aria-labelledby')).toBe(uclCard.id);
    const plCard = screen.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ });
    expect(plCard.closest('.competition-group')?.textContent).toContain('Premier League');
  });

  it('supports keyboard arrow navigation inside the competition menu', async () => {
    render(<App />);
    const trigger = compTrigger();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const plOption = screen.getByRole('option', { name: 'Premier League' });
    fireEvent.keyDown(plOption, { key: 'ArrowDown' });
    const uclOption = screen.getByRole('option', { name: 'Champions League' });
    expect(document.activeElement).toBe(uclOption);
    fireEvent.click(uclOption);
    await waitFor(() => expect(compTrigger().textContent).toContain('2 leagues'));
    expect(screen.getByRole('navigation', { name: 'Fixture views' })).toBeTruthy();
  });

  it('counts live matches only for the selected competitions', async () => {
    const snapshot = structuredClone(mockSnapshotWithUcl);
    snapshot.matches = snapshot.matches.map((match) =>
      match.id === 'demo-1'
        ? { ...match, status: 'live' as const }
        : match.id === uclMatch.id
          ? { ...match, status: 'live' as const, homeScore: 1, awayScore: 0 }
          : match.league === 'premierLeague' && (match.status === 'live' || match.status === 'halftime')
            ? { ...match, status: 'scheduled' as const }
            : match,
    );
    await load(snapshot);
    render(<App />);
    expect(screen.getByRole('button', { name: 'Live' }).textContent).toContain('2');
    selectCompetition('Champions League');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Live' }).textContent).toContain('1'));
    setCompetitions(['Premier League', 'Champions League']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Live' }).textContent).toContain('3'));
  });

  it('tolerates legacy snapshots without a competition view', async () => {
    const legacy = structuredClone(mockSnapshotWithUcl);
    delete (legacy.settings as Partial<Snapshot['settings']>).competitionView;
    await load(legacy);
    render(<App />);
    expect(compTrigger().textContent).toContain('Premier League');
    expect(screen.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeTruthy();
  });
});

describe('consumers of competition status', () => {
  it('keeps a failure in one competition out of the other status', () => {
    const snapshot = structuredClone(mockSnapshotWithUcl);
    snapshot.leagueStatus = {
      'eng.1': { updatedAt: '2026-11-06T10:00:00Z' },
      'uefa.champions': { updatedAt: '2026-11-06T09:00:00Z', scoreError: 'HTTP 500' },
    };
    expect(competitionStatus(snapshot, 'premierLeague').error).toBeNull();
    expect(competitionStatus(snapshot, 'championsLeague').error).toContain('HTTP 500');
    const both = competitionStatus(snapshot, 'both');
    expect(both.partial).toBe(true);
    expect(both.error).toContain('Champions League');
    // Both reports the least fresh source, never the best one.
    expect(both.updatedAt).toBe('2026-11-06T09:00:00Z');
  });

  it('scopes results freshness to the selected competition', () => {
    const results = {
      updatedAt: '2026-11-06T10:00:00Z',
      error: null,
      leagues: {
        'eng.1': { updatedAt: '2026-11-06T10:00:00Z', error: null },
        'uefa.champions': { updatedAt: null, error: 'Results unavailable' },
      },
    };
    expect(resultsStatus(results, 'premierLeague').error).toBeNull();
    expect(resultsStatus(results, 'championsLeague').error).toContain('Results unavailable');
    expect(resultsStatus(results, 'both').error).toContain('Champions League');
  });
});
