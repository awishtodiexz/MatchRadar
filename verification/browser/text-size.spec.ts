import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Settings } from '../../src/types';

const teamName = (page: Page) =>
  page
    .getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })
    .locator('.team-name')
    .first()
    .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));

const savedTextSize = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __MATCHRADAR_BRIDGE_STATS__: { lastSavedSettings: Settings | null } })
        .__MATCHRADAR_BRIDGE_STATS__.lastSavedSettings?.textSize,
  );

async function open(page: Page, textSize?: number, width = 390) {
  await page.setViewportSize({ width, height: 700 });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  const snapshot = structuredClone(mockSnapshot);
  if (textSize) (snapshot.settings as Settings).textSize = textSize as Settings['textSize'];
  await installBridge(page, { snapshot });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
}

test('the Text size setting enlarges the type and is saved', async ({ page }) => {
  await open(page);
  const base = await teamName(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  const sizes = page.getByRole('group', { name: 'Text size' });
  await expect(sizes.getByRole('button', { name: '100%' })).toHaveAttribute('aria-pressed', 'true');
  await sizes.getByRole('button', { name: '150%' }).click();
  await expect(sizes.getByRole('button', { name: '150%' })).toHaveAttribute('aria-pressed', 'true');
  expect(await savedTextSize(page)).toBe(150);
  await page.getByRole('button', { name: 'Back to matches' }).click();
  expect(await teamName(page)).toBeCloseTo(base * 1.5, 1);
});

test('Ctrl+= and Ctrl+- step the text size and Ctrl+0 resets it', async ({ page }) => {
  await open(page);
  const base = await teamName(page);
  await page.locator('body').click({ position: { x: 5, y: 690 } });
  await page.keyboard.press('Control+Equal');
  await expect.poll(() => savedTextSize(page)).toBe(125);
  await page.keyboard.press('Control+Equal');
  await expect.poll(() => savedTextSize(page)).toBe(150);
  await page.keyboard.press('Control+Equal');
  expect(await savedTextSize(page)).toBe(150);
  expect(await teamName(page)).toBeCloseTo(base * 1.5, 1);
  await page.keyboard.press('Control+Minus');
  await expect.poll(() => savedTextSize(page)).toBe(125);
  await page.keyboard.press('Control+0');
  await expect.poll(() => savedTextSize(page)).toBe(100);
  expect(await teamName(page)).toBeCloseTo(base, 1);
});

for (const width of [320, 390]) {
  test(`at 150% text and ${width}px no tab labels overlap or clip`, async ({ page }) => {
    await open(page, 150, width);
    const intact = (selector: string) =>
      page.locator(selector).evaluate((strip) => {
        const tabs = [...strip.querySelectorAll('button')];
        const boxes = tabs.map((tab) => tab.getBoundingClientRect());
        return {
          overlap: boxes.some((box, index) => index > 0 && box.left < boxes[index - 1].right - 0.5),
          clipped: tabs.some((tab) => tab.scrollWidth > tab.clientWidth + 1),
        };
      });
    expect(await intact('.fixture-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    expect(await intact('.match-centre > .centre-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    expect(await intact('.settings-tabs')).toEqual({ overlap: false, clipped: false });
  });
}
