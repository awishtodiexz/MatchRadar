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

async function open(page: Page, textSize?: number, width = 390, height = 700) {
  await page.setViewportSize({ width, height });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  const snapshot = structuredClone(mockSnapshot);
  if (textSize) (snapshot.settings as Settings).textSize = textSize as Settings['textSize'];
  await installBridge(page, { snapshot });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
}

for (const size of [125, 150]) {
  test(`filter controls remain readable at 320px and ${size}% text`, async ({ page }) => {
    await open(page, size, 320, 460);
    const input = page.getByRole('searchbox', { name: 'Search matches' });
    const space = await input.evaluate((field: HTMLInputElement) => {
      const style = getComputedStyle(field, '::placeholder');
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return field.clientWidth - context.measureText(field.placeholder).width;
    });
    expect(space).toBeGreaterThanOrEqual(0);
    const competition = page.locator('.filter-strip .competition-trigger');
    const label = competition.locator('.competition-trigger-label:visible, .competition-abbreviation:visible');
    expect(await label.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(competition).toHaveAccessibleName(/Premier League/);
    await input.fill('Arsenal');
    await expect(page.locator('.match-card').first()).toContainText('Arsenal');
    await input.press('Escape');
    await expect(input).toBeEmpty();
  });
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

const tabsIntact = (page: Page, selector: string) =>
  page.locator(selector).evaluate((strip) => {
    const tabs = [...strip.querySelectorAll('button')];
    const boxes = tabs.map((tab) => tab.getBoundingClientRect());
    return {
      overlap: boxes.some((box, index) => index > 0 && box.left < boxes[index - 1].right - 0.5),
      clipped: tabs.some((tab) => tab.scrollWidth > tab.clientWidth + 1),
    };
  });

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) return [`document ${de.scrollWidth}>${de.clientWidth}`];
    const bad: string[] = [];
    document.querySelectorAll('.shell,.match-list,.detail-body,.settings-body,.centre-panel').forEach((el) => {
      const e = el as HTMLElement;
      if (e.scrollWidth > e.clientWidth + 1) bad.push(`${el.className} ${e.scrollWidth}>${e.clientWidth}`);
    });
    return bad;
  });
  expect(overflow, label).toEqual([]);
}

for (const width of [320, 390]) {
  test(`at 150% text and ${width}px no tab labels overlap or clip`, async ({ page }) => {
    await open(page, 150, width);
    expect(await tabsIntact(page, '.fixture-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    expect(await tabsIntact(page, '.match-centre > .centre-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    expect(await tabsIntact(page, '.settings-tabs')).toEqual({ overlap: false, clipped: false });
  });
}

// Wider supported window sizes and the taller compact size must keep the same
// contract at the largest text size: no page-level horizontal overflow and no
// clipped tab strip on All, the match centre or Settings.
for (const [width, height] of [
  [390, 900],
  [520, 800],
  [600, 900],
] as const) {
  test(`at 150% text and ${width}x${height} no overflow or tab clipping`, async ({ page }) => {
    await open(page, 150, width, height);
    await expectNoHorizontalOverflow(page, `All ${width}x${height} 150%`);
    expect(await tabsIntact(page, '.fixture-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    await expectNoHorizontalOverflow(page, `MatchCentre ${width}x${height} 150%`);
    expect(await tabsIntact(page, '.match-centre > .centre-tabs')).toEqual({ overlap: false, clipped: false });
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expectNoHorizontalOverflow(page, `Settings ${width}x${height} 150%`);
    expect(await tabsIntact(page, '.settings-tabs')).toEqual({ overlap: false, clipped: false });
  });
}

test('at 125% text and 390x900 rows keep long club names in bounds', async ({ page }) => {
  await open(page, 125, 390, 900);
  const names = await page.locator('.match-row').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const name = row.querySelector('.team-name') as HTMLElement | null;
      return name ? [{ text: name.textContent?.trim(), sw: name.scrollWidth, cw: name.clientWidth }] : [];
    }),
  );
  // Ellipsis is the designed 320px behaviour; a name must never be squeezed
  // below a readable slice (the gate the ordering suite already uses).
  for (const name of names) {
    if (name.sw > name.cw) expect(name.cw, name.text).toBeGreaterThanOrEqual(60);
  }
  await expectNoHorizontalOverflow(page, 'All 390x900 125%');
});

// Playwright deviceScaleFactor scales only the raster backing store: CSS
// layout stays in CSS pixels (window.devicePixelRatio reports the factor).
// It is NOT Windows per-monitor DPI scaling, where Tauri/WebView2 presents a
// DIP-sized viewport and the app's scale-factor bridge (stubbed to 1 in
// verification/browser/bridge.ts) reports the real factor. Native DPI can
// therefore only be proven with the isolated native run (npm run dev:isolated
// at 125%/150%/200% display scaling); these cases pin the CSS-pixel contract
// so a future native regression is not masked by raster changes.
for (const dsf of [1.25, 1.5, 2]) {
  test.describe(`deviceScaleFactor ${dsf}`, () => {
    test.use({ deviceScaleFactor: dsf });
    test('390x900 at 150% text keeps CSS-pixel layout and intact tabs', async ({ page }) => {
      await open(page, 150, 390, 900);
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(dsf);
      expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(390);
      await expectNoHorizontalOverflow(page, `All dsf=${dsf} 150%`);
      expect(await tabsIntact(page, '.fixture-tabs')).toEqual({ overlap: false, clipped: false });
      await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
      await expectNoHorizontalOverflow(page, `MatchCentre dsf=${dsf} 150%`);
      expect(await tabsIntact(page, '.match-centre > .centre-tabs')).toEqual({ overlap: false, clipped: false });
    });

    test('390x900 at 100% text is unchanged by raster scale', async ({ page }) => {
      await open(page, 100, 390, 900);
      await expectNoHorizontalOverflow(page, `All dsf=${dsf} 100%`);
      expect(await tabsIntact(page, '.fixture-tabs')).toEqual({ overlap: false, clipped: false });
    });
  });
}

test('150% text with reduced motion keeps tabs intact and the shell reduced', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', (route) => route.abort());
  const snapshot = structuredClone(mockSnapshot);
  snapshot.settings = { ...snapshot.settings, textSize: 150, reducedMotion: true };
  await installBridge(page, { snapshot });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
  await expect(page.locator('.shell.reduced')).toHaveCount(1);
  await expectNoHorizontalOverflow(page, 'All 390x900 150% reducedMotion');
  expect(await tabsIntact(page, '.fixture-tabs')).toEqual({ overlap: false, clipped: false });
});
