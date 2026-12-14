import { expect, test } from '@playwright/test';
import { mockSnapshotWithUcl } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import { installBridge } from './bridge';

const withLaLiga = (): Snapshot => {
  const snapshot = structuredClone(mockSnapshotWithUcl);
  const live: Match = {
    ...snapshot.matches[0],
    id: 'audit-la-liga',
    league: 'laLiga',
    competition: 'La Liga',
    home: { id: '99', name: 'Málaga', short: 'MGA' },
    away: { id: '243', name: 'Sevilla', short: 'NEW' },
    homeScore: 1,
    awayScore: 0,
    status: 'live',
    detail: "30'",
  };
  snapshot.matches = [live, ...snapshot.matches];
  snapshot.settings.competitionView = 'all';
  snapshot.settings.followedOnly = false;
  return snapshot;
};

test('crest initials stay inside the badge when crests cannot load', async ({ page }) => {
  await page.route(/espncdn/, (route) => route.abort());
  await installBridge(page, { snapshot: withLaLiga() });
  await page.goto('/');
  const initials = page.locator('.match-list .team-line .badge > span');
  await expect(initials.first()).toBeVisible();
  const overflow = await initials.evaluateAll((spans) =>
    spans.map((span) => {
      const range = document.createRange();
      range.selectNodeContents(span);
      return range.getBoundingClientRect().width - span.parentElement!.getBoundingClientRect().width;
    }),
  );
  expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
});

test('club names leave room for descenders', async ({ page }) => {
  await installBridge(page, { snapshot: withLaLiga() });
  await page.goto('/');
  const room = await page
    .locator('.match-list .team-name')
    .evaluateAll((names) => names.map((name) => name.clientHeight / parseFloat(getComputedStyle(name).fontSize)));
  expect(room.length).toBeGreaterThan(0);
  expect(Math.min(...room)).toBeGreaterThan(1.35);
});

for (const size of [
  { width: 390, height: 700 },
  { width: 320, height: 460 },
])
  test(`the competition menu shows every league at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await installBridge(page, { snapshot: withLaLiga() });
    await page.goto('/');
    await page.getByRole('button', { name: /^Competition:/ }).click();
    await expect(page.getByRole('option', { name: 'Ligue 1' })).toBeInViewport({ ratio: 1 });
  });

test('the Live dot goes away when the search hides every live match', async ({ page }) => {
  await installBridge(page, { snapshot: withLaLiga() });
  await page.goto('/');
  await expect(page.locator('.tab-live-dot')).toHaveCount(1);
  await page.getByLabel('Search matches').fill('zzz');
  await expect(page.locator('.tab-live-dot')).toHaveCount(0);
});

test('Settings lists a club under its own league', async ({ page }) => {
  await installBridge(page, { snapshot: withLaLiga() });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /^Show all \d+ La Liga clubs$/ }).click();
  await expect(page.getByRole('region', { name: /^La Liga/ }).getByRole('button', { name: 'Málaga' })).toBeVisible();
});

test('commentary does not repeat or contradict the foul in its headline', async ({ page }) => {
  const snapshot = withLaLiga();
  const foul = (id: string, text: string) => ({
    id,
    minute: "20'",
    seconds: 1200,
    period: 1,
    kind: 'foul',
    teamId: '99',
    participants: ['Álex Berenguer', 'Vinícius Júnior'],
    text,
  });
  await installBridge(page, {
    snapshot,
    summary: {
      matchId: 'audit-la-liga',
      updatedAt: new Date().toISOString(),
      stale: false,
      error: null,
      venue: null,
      events: [
        foul('accent', 'Foul by Alex Berenguer (Málaga).'),
        foul('placeholder', "Álex Berenguer (Málaga) Foul at 20'"),
        foul('other-player', 'Yan Diomande (Sevilla) wins a free kick in the defensive half.'),
      ],
      statistics: [],
      players: [],
    },
  });
  await page.goto('/');
  await page.locator('[data-match-id="audit-la-liga"] .match-open').click();
  await page.getByRole('tab', { name: 'Commentary' }).click();
  const rows = page.locator('.commentary .event-body');
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: /^Foul by Álex Berenguer on Vinícius Júnior/ })).toHaveCount(2);
  await expect(rows.filter({ hasText: /^Foul by Álex Berenguer\S*\s*Yan Diomande/ })).toHaveCount(1);
});

test('sticky detail mini-score does not collide with back or stepper controls at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await installBridge(page, { snapshot: withLaLiga() });
  await page.goto('/');
  await page.locator('[data-match-id="audit-la-liga"] .match-open').click();
  await page.getByRole('tab', { name: 'Stats', exact: true }).waitFor();
  await page.locator('.detail-body').evaluate((el) => {
    el.scrollTop = 260;
  });
  await expect(page.locator('.mini-score')).toBeVisible();
  const boxes = await page.evaluate(() => ({
    left: document.querySelector('.detail-route-left')!.getBoundingClientRect(),
    mini: document.querySelector('.mini-score')!.getBoundingClientRect(),
    actions: document.querySelector('.detail-route-actions')!.getBoundingClientRect(),
  }));
  expect(boxes.left.right).toBeLessThanOrEqual(boxes.mini.left + 0.5);
  expect(boxes.mini.right).toBeLessThanOrEqual(boxes.actions.left + 0.5);
});

test('selecting Table at 150% text size scrolls the active tab into view', async ({ page }) => {
  const snapshot = withLaLiga();
  snapshot.settings.textSize = 150;
  await installBridge(page, { snapshot });
  await page.goto('/');
  const tableTab = page.locator('.fixture-tabs button', { hasText: 'Table' });
  await tableTab.click();
  await expect(tableTab).toBeInViewport({ ratio: 1 });
});
