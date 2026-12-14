import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';

// The gate pins reducedMotion: 'reduce' globally, so this spec emulates the OS
// preference explicitly in both directions and proves the in-app Reduce motion
// setting honours the same contract.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('https://**/*', (route) => route.abort());
  await page.clock.install({ time: new Date('2026-10-28T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-10-28T12:01:00Z'));
});

const bumped = (bump: number) => {
  const snapshot = structuredClone(mockSnapshot);
  snapshot.updatedAt = '2026-10-28T12:01:00Z';
  snapshot.matches = snapshot.matches.map((match) =>
    match.id === 'demo-1' ? { ...match, homeScore: (match.homeScore ?? 0) + bump } : match,
  );
  return snapshot;
};

const pushSnapshot = (page: import('@playwright/test').Page, snapshot: unknown) =>
  page.evaluate((value) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: value })), snapshot);

const card = (page: import('@playwright/test').Page) => page.locator('[data-match-id="demo-1"]');
const cue = (page: import('@playwright/test').Page) => card(page).locator('.scores strong.score-cue');
const flipRuns = (page: import('@playwright/test').Page) =>
  card(page)
    .locator('.scores strong')
    .evaluateAll((digits) => digits.some((digit) => getComputedStyle(digit).animationName === 'score-digit-flip'));

test('the changed score digit flips only while the OS preference allows motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page);
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await pushSnapshot(page, bumped(1));
  const changed = card(page).locator('.scores strong.just-changed');
  await expect(changed).toHaveCount(1);
  await expect(cue(page)).toHaveCount(1);
  expect(await flipRuns(page)).toBe(true);
  // The media-query blanket rule must cut the same animation when the OS asks.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await flipRuns(page)).toBe(false);
});

test('the in-app Reduce motion setting stops the same animation', async ({ page }) => {
  const inApp = structuredClone(mockSnapshot);
  inApp.settings = { ...inApp.settings, reducedMotion: true };
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page, { snapshot: inApp });
  await page.goto('/');
  await expect(page.locator('.shell.reduced')).toHaveCount(1);
  // A pushed snapshot's settings replace the confirmed ones, so the fixture
  // must carry the flag it is testing.
  await pushSnapshot(page, { ...bumped(1), settings: inApp.settings });
  await expect(card(page).locator('.scores strong.just-changed')).toHaveCount(1);
  expect(await flipRuns(page)).toBe(false);
  await expect(card(page).locator('.score-mark')).toHaveCount(1);
  await expect(card(page).locator('.score-mark')).toBeVisible();
  await expect(cue(page)).toHaveCount(0);
});

test('a second goal on the same side cues again, and never replays on return', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page);
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await card(page).evaluate((row) => {
    row.addEventListener('animationstart', (event) => {
      if (
        event instanceof AnimationEvent &&
        event.animationName === 'score-digit-flip' &&
        event.target instanceof HTMLElement
      ) {
        row.dataset.lastFlip = event.target.dataset.scoreCue;
      }
    });
  });
  await pushSnapshot(page, bumped(1));
  await expect(cue(page)).toHaveCount(1);
  const first = await cue(page).getAttribute('data-score-cue');
  expect(first).not.toBeNull();
  await expect(card(page)).toHaveAttribute('data-last-flip', first!);
  await page.clock.runFor(800);
  await expect(cue(page)).toHaveCount(0);
  await pushSnapshot(page, bumped(2));
  await expect(cue(page)).toHaveCount(1);
  const second = await cue(page).getAttribute('data-score-cue');
  expect(second).not.toBeNull();
  expect(second).not.toBe(first);
  await expect(card(page)).toHaveAttribute('data-last-flip', second!);
  await page.clock.resume();
  await card(page)
    .getByRole('button', { name: /Match details:/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Match details' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cue(page)).toHaveCount(0);
  await expect(card(page).locator('.scores strong.just-changed')).toHaveCount(1);
  await expect(card(page).locator('.score-mark')).toBeVisible();
});

test('a corrected score moves the marker down instead of cueing a goal', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page);
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await pushSnapshot(page, bumped(1));
  await expect(cue(page)).toHaveCount(1);
  await page.clock.runFor(800);
  await expect(cue(page)).toHaveCount(0);
  await pushSnapshot(page, bumped(-1));
  await expect(card(page).locator('.scores strong.just-changed .score-mark.is-down')).toHaveCount(1);
  await expect(cue(page)).toHaveCount(0);
  await expect(card(page).locator('.match-open')).toHaveAttribute('title', /just corrected/);
});
