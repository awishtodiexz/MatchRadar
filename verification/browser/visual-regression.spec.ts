import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Snapshot } from '../../src/types';

// Freeze time and use synthetic crests so network and clock changes cannot
// alter the screenshots. Review the PNG diffs after --update-snapshots.

const NOW = new Date('2026-10-29T12:00:00Z');
const SHOT = { animations: 'disabled' as const, caret: 'hide' as const, threshold: 0.2, maxDiffPixelRatio: 0.01 };

const crestSvg = (url: string) => {
  const id = /soccer\/500(?:-dark)?\/(\d+)\.png/.exec(url)?.[1] ?? '0';
  const hue = (Number(id) * 47) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="18" fill="hsl(${hue} 62% 28%)"/><circle cx="48" cy="48" r="32" fill="none" stroke="white" stroke-opacity=".72" stroke-width="4"/><text x="48" y="56" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700" fill="white">${id}</text></svg>`;
};

const absoluteSnapshot = (theme: 'dark' | 'light'): Snapshot => {
  const snap = structuredClone(mockSnapshot);
  const [live, scheduled, finished, upcoming] = snap.matches;
  live.kickoff = '2026-10-29T10:53:00Z';
  live.status = 'live';
  live.detail = "67'";
  live.period = 2;
  live.clockSeconds = 4020;
  live.homeScore = 2;
  live.awayScore = 1;
  scheduled.kickoff = '2026-10-29T15:00:00Z';
  scheduled.status = 'scheduled';
  scheduled.detail = 'Scheduled';
  scheduled.homeScore = null;
  scheduled.awayScore = null;
  finished.kickoff = '2026-10-28T17:00:00Z';
  finished.status = 'fulltime';
  finished.detail = 'Full-time';
  finished.homeScore = 1;
  finished.awayScore = 1;
  upcoming.kickoff = '2026-10-30T18:00:00Z';
  upcoming.status = 'scheduled';
  upcoming.detail = 'Scheduled';
  upcoming.homeScore = null;
  upcoming.awayScore = null;
  snap.matches = [live, scheduled, finished, upcoming];
  snap.updatedAt = NOW.toISOString();
  snap.settings = { ...snap.settings, theme, onboardingCompleted: true };
  return snap;
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await page.route('https://**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('https://a.espncdn.com/')) {
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: crestSvg(url) });
      return;
    }
    await route.abort();
  });
});

test('widget list dark golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
  await expect(page).toHaveScreenshot('widget-dark.png', SHOT);
});

test('widget list light golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('light') });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
  await expect(page).toHaveScreenshot('widget-light.png', SHOT);
});

test('match centre overview golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.goto('/');
  await page.locator('.match-card[data-status="live"] .match-open').first().click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await expect(page).toHaveScreenshot('centre-overview.png', SHOT);
});

test('ticker golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.setViewportSize({ width: 390, height: 112 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await expect(page.locator('.ticker-card')).toBeVisible();
  await expect(page).toHaveScreenshot('ticker.png', SHOT);
});

test('widget list dark 320 golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.setViewportSize({ width: 320, height: 460 });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
  await expect(page).toHaveScreenshot('widget-320.png', SHOT);
});

test('settings appearance dark golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
  await page.locator('#settings-control').click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Appearance' })).toBeVisible();
  await expect(page).toHaveScreenshot('settings.png', SHOT);
});

test('standings dark golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Premier League standings' })).toBeVisible();
  await expect(page).toHaveScreenshot('standings.png', SHOT);
});

test('match centre stats golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('dark') });
  await page.goto('/');
  await page.locator('.match-card[data-status="live"] .match-open').first().click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Team statistics' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Shots/ }).first()).toBeVisible();
  await expect(page).toHaveScreenshot('centre-stats.png', SHOT);
});

test('ticker light golden', async ({ page }) => {
  await installBridge(page, { snapshot: absoluteSnapshot('light') });
  await page.setViewportSize({ width: 390, height: 112 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await expect(page.locator('.ticker-card')).toBeVisible();
  await expect(page).toHaveScreenshot('ticker-light.png', SHOT);
});
