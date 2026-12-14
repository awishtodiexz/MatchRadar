import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';

async function open(page: Page, options: Parameters<typeof installBridge>[1] = {}) {
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, options);
  await page.goto('/');
}

test('an empty feed explains the window instead of looking broken', async ({ page }) => {
  const empty = structuredClone(mockSnapshot);
  empty.matches = [];
  await open(page, { snapshot: empty });
  const state = page.locator('.empty');
  await expect(state).toContainText('No fixtures in this window');
  await expect(state).toContainText('No Premier League matches are available for the next 14 days');
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

test('a live-zero state previews the next fixtures instead of dead-ending', async ({ page }) => {
  const empty = structuredClone(mockSnapshot);
  empty.matches = empty.matches.filter((match) => match.status === 'scheduled');
  await open(page, { snapshot: empty });
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  const state = page.locator('.empty');
  await expect(state).toContainText('No live matches');
  await expect(state).not.toContainText('Next:');
  await expect(state.locator('.empty-up-next')).toContainText('Up next');
  await expect(state.locator('.empty-up-next article')).toHaveCount(2);
  await expect(page.getByRole('searchbox', { name: 'Search matches' })).toBeVisible();
  await state.getByRole('button', { name: 'View all upcoming →' }).click();
  await expect(page.getByRole('button', { name: 'Upcoming', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Live preview uses the same minute as the row when reopened between ticks', async ({ page }) => {
  const snapshot = structuredClone(mockSnapshot);
  snapshot.settings.theme = 'light';
  snapshot.settings.competitionView = 'all';
  snapshot.settings.timeFormat = '12h';
  snapshot.matches = snapshot.matches.filter((match) => match.status === 'scheduled');
  const start = Date.parse('2026-12-13T10:00:00Z');
  snapshot.matches.forEach((match, index) => {
    match.kickoff = new Date(start + 7_210_000 + index * 600_000).toISOString();
  });
  await page.clock.install({ time: start });
  await open(page, { snapshot });
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await page.clock.fastForward(20_000);
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  const next = page.locator('.live-empty-state-next');
  await expect(next).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('quiet.png') });
  const countdown = await page.locator('.kickoff-countdown').first().innerText();
  expect(await next.innerText()).toContain(countdown);
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 700 });
    const alignments = await page.locator('.fixture-time').evaluateAll((times) =>
      times.map((time) => {
        const kickoff = time.firstElementChild!.getBoundingClientRect();
        const mark = time.querySelector('.competition-tag')!.getBoundingClientRect();
        const wait = time.querySelector('.kickoff-countdown')!.getBoundingClientRect();
        return { logo: mark.left, offset: Math.abs(wait.right - kickoff.right), gap: wait.top - kickoff.bottom };
      }),
    );
    expect(alignments).toHaveLength(2);
    for (const row of alignments) {
      expect(row.offset).toBeLessThanOrEqual(1);
      expect(row.gap).toBeGreaterThanOrEqual(0);
      expect(Math.abs(row.logo - alignments[0].logo)).toBeLessThanOrEqual(1);
    }
  }
  expect(await next.evaluate((el) => getComputedStyle(el.closest('.empty')!, '::before').content)).toBe('none');
});

test('ticker mode reports a dead feed instead of a calm empty state', async ({ page }) => {
  await open(page, { failures: { load: 1 } });
  // The startup read failed, so no snapshot ever loaded; collapsing to the
  // ticker must say so rather than claim there are simply no matches.
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  const empty = page.locator('.ticker-empty');
  await expect(empty).toHaveAttribute('role', 'alert');
  await expect(empty).toContainText('Could not load your matches');
});

test('a results-channel failure does not surface as a ticker feed alert', async ({ page }) => {
  const empty = structuredClone(mockSnapshot);
  empty.matches = [];
  await open(page, { snapshot: empty, failures: { results: 1 } });
  // On the Results view the only failing channel is recent results; the ticker
  // shows fixtures, so that error must not follow the user into ticker mode.
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').results)).toBe(1);
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  const state = page.locator('.ticker-empty');
  await expect(state).not.toHaveAttribute('role', 'alert');
  await expect(state).toContainText('No recent, live or upcoming matches');
});
