import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { LeagueTable, StandingsRow } from '../../src/types';
import { installBridge } from './bridge';

const PL_20_ROWS: StandingsRow[] = [
  {
    team: { id: '359', name: 'Arsenal', short: 'ARS' },
    rank: 1,
    played: 14,
    wins: 9,
    draws: 4,
    losses: 1,
    goalsFor: 26,
    goalsAgainst: 16,
    goalDifference: 10,
    points: 31,
    zone: 'ucl',
    form: ['W', 'D', 'D', 'D', 'D'],
  },
  {
    team: { id: '382', name: 'Manchester City', short: 'MCI' },
    note: 'Champions League',
    rank: 2,
    played: 14,
    wins: 8,
    draws: 3,
    losses: 3,
    goalsFor: 28,
    goalsAgainst: 18,
    goalDifference: 10,
    points: 27,
    zone: 'ucl',
    form: ['L', 'D', 'D', 'W', 'D'],
  },
  {
    team: { id: '364', name: 'Liverpool', short: 'LIV' },
    rank: 3,
    played: 14,
    wins: 7,
    draws: 4,
    losses: 3,
    goalsFor: 22,
    goalsAgainst: 16,
    goalDifference: 6,
    points: 25,
    zone: 'ucl',
    form: ['W', 'W', 'D', 'W', 'L'],
  },
  {
    team: { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' },
    rank: 4,
    played: 14,
    wins: 7,
    draws: 3,
    losses: 4,
    goalsFor: 30,
    goalsAgainst: 14,
    goalDifference: 16,
    points: 24,
    zone: 'ucl',
    form: ['W', 'L', 'L', 'D', 'D'],
  },
  {
    team: { id: '357', name: 'Leeds United', short: 'LEE' },
    rank: 5,
    played: 14,
    wins: 7,
    draws: 2,
    losses: 5,
    goalsFor: 24,
    goalsAgainst: 17,
    goalDifference: 7,
    points: 23,
    zone: 'uel',
    form: ['W', 'W', 'W', 'L', 'W'],
  },
  {
    team: { id: '337', name: 'Brentford', short: 'BRE' },
    rank: 6,
    played: 14,
    wins: 6,
    draws: 4,
    losses: 4,
    goalsFor: 27,
    goalsAgainst: 14,
    goalDifference: 13,
    points: 22,
    zone: null,
    form: ['L', 'W', 'W', 'D', 'D'],
  },
  {
    team: { id: '363', name: 'Chelsea', short: 'CHE' },
    rank: 7,
    played: 14,
    wins: 6,
    draws: 4,
    losses: 4,
    goalsFor: 20,
    goalsAgainst: 17,
    goalDifference: 3,
    points: 22,
    zone: null,
    form: ['L', 'L', 'L', 'W', 'W'],
  },
  {
    team: { id: '349', name: 'Bournemouth', short: 'BOU' },
    rank: 8,
    played: 14,
    wins: 6,
    draws: 4,
    losses: 4,
    goalsFor: 19,
    goalsAgainst: 16,
    goalDifference: 3,
    points: 22,
    zone: null,
    form: ['W', 'W', 'W', 'D', 'L'],
  },
  {
    team: { id: '306', name: 'Hull City', short: 'HUL' },
    rank: 9,
    played: 14,
    wins: 6,
    draws: 3,
    losses: 5,
    goalsFor: 21,
    goalsAgainst: 16,
    goalDifference: 5,
    points: 21,
    zone: null,
    form: ['L', 'W', 'W', 'D', 'W'],
  },
  {
    team: { id: '367', name: 'Tottenham Hotspur', short: 'TOT' },
    rank: 10,
    played: 14,
    wins: 6,
    draws: 2,
    losses: 6,
    goalsFor: 18,
    goalsAgainst: 15,
    goalDifference: 3,
    points: 20,
    zone: null,
    form: ['L', 'W', 'W', 'D', 'D'],
  },
  {
    team: { id: '362', name: 'Aston Villa', short: 'AVL' },
    rank: 11,
    played: 14,
    wins: 5,
    draws: 4,
    losses: 5,
    goalsFor: 15,
    goalsAgainst: 17,
    goalDifference: -2,
    points: 19,
    zone: null,
    form: ['D', 'D', 'D', 'W', 'D'],
  },
  {
    team: { id: '361', name: 'Newcastle United', short: 'NEW' },
    rank: 12,
    played: 14,
    wins: 5,
    draws: 4,
    losses: 5,
    goalsFor: 14,
    goalsAgainst: 16,
    goalDifference: -2,
    points: 19,
    zone: null,
    form: ['D', 'D', 'W', 'W', 'L'],
  },
  {
    team: { id: '368', name: 'Everton', short: 'EVE' },
    rank: 13,
    played: 14,
    wins: 5,
    draws: 3,
    losses: 6,
    goalsFor: 14,
    goalsAgainst: 17,
    goalDifference: -3,
    points: 18,
    zone: null,
    form: ['W', 'L', 'D', 'L', 'D'],
  },
  {
    team: { id: '388', name: 'Coventry City', short: 'COV' },
    rank: 14,
    played: 14,
    wins: 4,
    draws: 3,
    losses: 7,
    goalsFor: 12,
    goalsAgainst: 23,
    goalDifference: -11,
    points: 15,
    zone: null,
    form: ['L', 'W', 'L', 'W', 'L'],
  },
  {
    team: { id: '393', name: 'Nottingham Forest', short: 'NFO' },
    rank: 15,
    played: 14,
    wins: 4,
    draws: 2,
    losses: 8,
    goalsFor: 13,
    goalsAgainst: 18,
    goalDifference: -5,
    points: 14,
    zone: null,
    form: ['W', 'L', 'W', 'D', 'D'],
  },
  {
    team: { id: '370', name: 'Fulham', short: 'FUL' },
    rank: 16,
    played: 14,
    wins: 3,
    draws: 4,
    losses: 7,
    goalsFor: 13,
    goalsAgainst: 16,
    goalDifference: -3,
    points: 13,
    zone: null,
    form: ['D', 'D', 'L', 'D', 'D'],
  },
  {
    team: { id: '373', name: 'Ipswich Town', short: 'IPS' },
    rank: 17,
    played: 14,
    wins: 3,
    draws: 3,
    losses: 8,
    goalsFor: 11,
    goalsAgainst: 21,
    goalDifference: -10,
    points: 12,
    zone: null,
    form: ['L', 'L', 'D', 'L', 'L'],
  },
  {
    team: { id: '366', name: 'Sunderland', short: 'SUN' },
    rank: 18,
    played: 14,
    wins: 3,
    draws: 3,
    losses: 8,
    goalsFor: 10,
    goalsAgainst: 21,
    goalDifference: -11,
    points: 12,
    zone: 'relegation',
    form: ['W', 'D', 'L', 'L', 'W'],
  },
  {
    team: { id: '360', name: 'Manchester United', short: 'MUN' },
    rank: 19,
    played: 14,
    wins: 3,
    draws: 2,
    losses: 9,
    goalsFor: 11,
    goalsAgainst: 23,
    goalDifference: -12,
    points: 11,
    zone: 'relegation',
    form: ['D', 'L', 'L', 'L', 'W'],
  },
  {
    team: { id: '384', name: 'Crystal Palace', short: 'CRY' },
    rank: 20,
    played: 14,
    wins: 2,
    draws: 2,
    losses: 10,
    goalsFor: 8,
    goalsAgainst: 25,
    goalDifference: -17,
    points: 8,
    zone: 'relegation',
    form: ['L', 'L', 'L', 'L', 'D'],
  },
];

const buildSnapshot = (theme: 'light' | 'dark') => {
  const snap = structuredClone(mockSnapshot);
  snap.settings.theme = theme;
  snap.settings.favorites = ['382'];
  snap.settings.competitionView = 'premierLeague';
  // No live matches so we inspect the 0-live state matching the screenshot.
  snap.matches = snap.matches.filter((m) => m.status !== 'live' && m.status !== 'halftime' && m.status !== 'suspended');
  snap.updatedAt = new Date().toISOString();
  return snap;
};

const fullTable = (): LeagueTable => ({
  league: 'premierLeague',
  name: 'Premier League',
  season: '2026-27',
  updatedAt: new Date().toISOString(),
  stale: false,
  error: null,
  rows: PL_20_ROWS,
});

for (const theme of ['light', 'dark'] as const) {
  test(`table view visual inspection (${theme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 880 });
    await installBridge(page, { snapshot: buildSnapshot(theme) });
    await page.addInitScript((tablePayload) => {
      const orig = (window as unknown as { __TAURI_INTERNALS__: { invoke: (...a: unknown[]) => Promise<unknown> } })
        .__TAURI_INTERNALS__;
      if (!orig) return;
      const prev = orig.invoke;
      orig.invoke = async (command: unknown, args?: unknown) => {
        if (command === 'get_standings') return tablePayload;
        return prev(command, args);
      };
    }, fullTable());

    await page.goto('/');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Premier League standings' })).toBeVisible();
    await expect(page.locator('.league-table-row')).toHaveCount(20);

    // Header & navigation: Live shows consistent muted 0 count when no matches are live; no separator on Table tab.
    await expect(page.getByRole('button', { name: 'Live', exact: true }).locator('.tab-count.is-zero')).toHaveText('0');
    const tableSeparatorWidth = await page.locator('.table-view-tab').evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      return style.content === 'none' ? 0 : parseFloat(style.borderLeftWidth || '0');
    });
    expect(tableSeparatorWidth).toBe(0);

    // Legend: redundant Form key line is removed.
    await expect(page.locator('.legend-form-key')).toHaveCount(0);

    // Form indicators: the latest result is boxed, as in pre-match form.
    await expect(page.locator('.lt-form i:last-child.is-latest')).toHaveCount(await page.locator('.lt-form').count());

    // Footer: omits redundant league name from standings status and keeps honest freshness tooltip.
    const statusText = (await page.locator('.status-copy').textContent())?.trim() ?? '';
    expect(statusText).toMatch(/^Standings updated/);
    expect(statusText).not.toContain('Premier League');

    // Zone boundaries: only 3 structural dividers (after 4th, after 5th, after 17th).
    await expect(page.locator('.league-table-row[data-zone-boundary="true"]')).toHaveCount(3);

    const phase = process.env.MATCHRADAR_CAPTURE_PHASE;
    const outDir = resolve('verification/artifacts/table-audit');
    if (phase) {
      mkdirSync(outDir, { recursive: true });
      await page.screenshot({ path: resolve(outDir, `${phase}-${theme}.png`) });
    }
    await page.getByRole('button', { name: 'Man City breakdown' }).click();
    await expect(page.locator('.lt-detail-form')).toBeHidden();
    await expect(page.getByRole('button', { name: /Next.*United/ })).toBeVisible();
    if (phase) {
      await page.screenshot({ path: resolve(outDir, `${phase}-${theme}-expanded.png`) });
    }
    await page.setViewportSize({ width: 320, height: 700 });
    const detail = page.locator('.league-table-detail');
    await expect(detail).toBeVisible();
    expect(await detail.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });
}
