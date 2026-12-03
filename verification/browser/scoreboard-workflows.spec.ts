import { expect, test } from '@playwright/test';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import { installBridge } from './bridge';

test('finds the same club by its table name or its unaccented name', async ({ page }) => {
  const united = mockSnapshot.matches[2];
  const atletico = { ...united, id: 'madrid', home: { id: '1068', name: 'Atlético Madrid', short: 'ATM' } };
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [united, atletico] } });
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Search matches' });
  await search.fill('Man Utd');
  await expect(page.locator('.match-card')).toHaveCount(2);
  await search.fill('atletico');
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Atlético Madrid');
});

test('a loaded league table has its own status during a scoreboard outage', async ({ page }) => {
  await installBridge(page, {
    snapshot: { ...mockSnapshot, error: 'Scores unavailable', scoreError: 'Scores unavailable' },
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Premier League standings' })).toBeVisible();
  await expect(page.locator('.status-copy')).toContainText('Standings updated');
  await expect(page.locator('.connection-info')).not.toHaveAttribute('title', /Scores unavailable|every 60 seconds/);
});

test('opens a specific fixture directly in a locked ticker at minimum window size', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: /More actions: Liverpool versus Newcastle/ }).click();
  await page.getByRole('menuitem', { name: 'Watch in ticker' }).click();
  await page.setViewportSize({ width: 320, height: 112 });
  await expect(page.locator('.ticker-team.home')).toHaveText('LIV');
  await expect(page.getByRole('button', { name: 'Lock ticker match' })).toHaveAttribute('aria-pressed', 'true');
  const centre = await page.locator('.ticker-centre').boundingBox();
  expect(Math.abs(centre!.x + centre!.width / 2 - 160)).toBeLessThan(2);
  await expect(page.getByRole('button', { name: 'Next ticker match' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'verification/artifacts/ticker-watch.png' });
});

test('a silent live feed ages into saved scores and recovers on the next confirmation', async ({ page }) => {
  const start = new Date();
  const live = { ...mockSnapshot.matches[0], scoreUpdatedAt: start.toISOString() };
  const snapshot = { ...mockSnapshot, matches: [live], updatedAt: start.toISOString() };
  await page.clock.install({ time: start });
  await installBridge(page, { snapshot });
  await page.goto('/');
  await expect(page.locator('.live-group')).toContainText('LIVE NOW');
  await page.clock.fastForward(181_000);
  await expect(page.locator('.match-card .saved-tag')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await expect(page.locator('.ticker-meta')).toContainText('SAVED');
  const confirmed = new Date(start.getTime() + 181_000).toISOString();
  await page.evaluate((next) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: next })), {
    ...snapshot,
    matches: [{ ...live, scoreUpdatedAt: confirmed, homeScore: 3 }],
    updatedAt: confirmed,
  });
  await expect(page.locator('.ticker-score')).toContainText('3');
  await expect(page.locator('.ticker-meta')).not.toContainText('SAVED');
});

test('standings identify a suspended fixture in the club breakdown', async ({ page }) => {
  const match = { ...mockSnapshot.matches[0], status: 'suspended' as const, detail: 'Suspended' };
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [match] } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('button', { name: 'Arsenal breakdown' }).click();
  await expect(page.locator('.lt-match-tag')).toHaveText('Suspended');
});
