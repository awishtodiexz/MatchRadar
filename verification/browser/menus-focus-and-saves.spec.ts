import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installBridge, openRowAlerts } from './bridge';
import { firstRunSnapshot } from '../../src/test-fixtures/fixtures';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
});

test('bottom fixture alert menu stays inside the minimum viewport', async ({ page }) => {
  const last = page.getByRole('button', { name: /^More actions:.*match alerts/ }).last();
  await last.scrollIntoViewIfNeeded();
  await last.hover();
  await openRowAlerts(page, last);
  const menu = page.getByRole('dialog', { name: 'Match alerts' });
  const bounds = await menu.boundingBox();
  if (!bounds) throw new Error('Alert menu has no visible bounds');
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(460);
  await expect(menu.getByRole('button', { name: 'Muted', exact: true })).toBeInViewport();
});

test('minimum viewport keeps pinned navigation, frosted sticky headers, and native corner radius', async ({ page }) => {
  const tabs = page.getByRole('navigation', { name: 'Fixture views' });
  await expect(tabs.getByRole('button', { name: 'Live' })).toHaveAttribute('title', /^4 matches(?: · |$)/);
  await expect(page.locator('.hero')).toHaveCount(0);
  await expect(page.locator('.shell')).toHaveCSS('border-radius', '8px');

  const tabsBefore = await tabs.boundingBox();
  const list = page.locator('.match-list');
  const heading = page.locator('.match-list > section > .group-title').first();
  const restStyles = await page.evaluate(() => {
    const shellTabs = document.querySelector('.fixture-tabs')!;
    const groupTitle = document.querySelector('.match-list > section > .group-title')!;
    const header = document.querySelector('.header')!;
    const footer = document.querySelector('footer')!;
    return {
      tabsBg: getComputedStyle(shellTabs).backgroundColor,
      groupBg: getComputedStyle(groupTitle).backgroundColor,
      groupJustify: getComputedStyle(groupTitle).justifyContent,
      headerBg: getComputedStyle(header).backgroundColor,
      footerBg: getComputedStyle(footer).backgroundColor,
      stuckBeforeBg: getComputedStyle(groupTitle, '::before').backgroundColor,
    };
  });
  expect(restStyles.groupJustify).toBe('space-between');
  // Unstuck headers and chrome blend with the panel opacity rather than painting solid rgb() bars.
  expect(restStyles.tabsBg).toMatch(/^rgba\(/);
  expect(restStyles.groupBg).toMatch(/^rgba\(/);
  expect(restStyles.headerBg).toMatch(/^rgba\(/);
  expect(restStyles.footerBg).toMatch(/^rgba\(/);
  expect(restStyles.stuckBeforeBg).toBe('rgba(0, 0, 0, 0)');

  await list.evaluate((element) => {
    element.scrollTop = 100;
  });
  const tabsAfter = await tabs.boundingBox();
  expect(tabsAfter?.y).toBe(tabsBefore?.y);
  const stuckStyle = await heading.evaluate((node) => ({
    position: getComputedStyle(node).position,
    beforeBg: getComputedStyle(node, '::before').backgroundColor,
  }));
  expect(stuckStyle.position).toBe('sticky');
  expect(stuckStyle.beforeBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Escape clears club search before closing settings', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  const search = page.getByRole('searchbox', { name: 'Search clubs' });
  await search.fill('Arsenal');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeVisible();
  await search.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Fixture views' })).toBeVisible();
});

test('theme selector offers the system preference', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  const sys = page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'System', exact: true });
  await sys.click();
  await expect(sys).toHaveAttribute('aria-pressed', 'true');
});

test('keyboard opacity changes batch into a single debounced save', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  const slider = page.getByRole('slider', { name: 'Panel opacity' });
  const before = await page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').save);
  await slider.focus();
  for (let i = 0; i < 10; i++) await slider.press('ArrowLeft');
  // The 300ms debounce must collapse the burst into one write; the removed
  // onKeyUp commit wrote once per key repeat.
  await page.clock.fastForward(500);
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').save))
    .toBe(before + 1);
});

test('Escape closes an open alert menu even when focus leaves it', async ({ page }) => {
  const bell = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await openRowAlerts(page, bell);
  await expect(page.getByRole('dialog', { name: 'Match alerts' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Match alerts' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Fixture views' })).toBeVisible();
});

test('match-card accessible names pass axe without an exemption', async ({ page }) => {
  const result = await new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).analyze();
  expect(result.violations).toEqual([]);
});

test('failed alert saves report failure and retain the inherited state', async ({ page }) => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test:set-failures', { detail: { save: 1 } })));
  await openRowAlerts(page, page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ }));
  const menu = page.getByRole('dialog', { name: 'Match alerts' });
  await menu.getByRole('button', { name: 'On', exact: true }).click();
  await expect(menu.getByRole('status')).toHaveText('Could not save alert preference. Please try again.');
  await expect(menu.getByRole('button', { name: 'Club default', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a successful queued alert save reports its own outcome after an earlier failure', async ({ page }) => {
  await installBridge(page, { saveDelayMs: 150, failures: { save: 1 } });
  await page.reload();
  const bell = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await openRowAlerts(page, bell);
  const menu = page.getByRole('dialog', { name: 'Match alerts' });
  await menu.getByRole('button', { name: 'On', exact: true }).click();
  await menu.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(bell).toHaveAttribute('data-alert-state', 'muted');
});

test('Following selection rolls back when its preference cannot be saved', async ({ page }) => {
  const tabs = page.getByRole('navigation', { name: 'Fixture views' });
  const list = page.locator('.match-list');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test:set-failures', { detail: { save: 1 } })));
  await list.getByRole('button', { name: 'Following only', exact: true }).click();
  await expect(page.getByText('Could not save settings. Please try again.', { exact: true })).toBeVisible();
  await expect(tabs.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: 'Following only', exact: true }).click();
  await expect(list.getByRole('button', { name: 'Following only', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test:set-failures', { detail: { save: 1 } })));
  await list.getByRole('button', { name: 'Following only', exact: true }).click();
  await expect(page.getByText('Could not save settings. Please try again.', { exact: true })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Following only', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('reset confirmation moves and returns keyboard focus', async ({ page }) => {
  await openRowAlerts(page, page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ }));
  await page.getByRole('dialog', { name: 'Match alerts' }).getByRole('button', { name: 'On', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Alerts' }).click();
  const trigger = page.getByRole('button', { name: 'Reset all' });
  await trigger.click();
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(trigger).toBeFocused();
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`list, Settings and Match Centre pass axe in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByRole('button', { name: colorScheme === 'dark' ? 'Dark' : 'Light', exact: true }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('tab', { name: 'Alerts' }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Back to matches' }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('first run keeps both first-run actions reachable in the minimum window', async ({ page }) => {
  await installBridge(page, { snapshot: firstRunSnapshot });
  await page.reload();
  const setup = page.getByRole('region', { name: 'Pick your clubs' });
  await expect(setup).toBeVisible();
  await expect(setup.getByRole('button', { name: 'Skip' })).toBeInViewport();

  await page.keyboard.press('/');
  await expect(setup.getByRole('searchbox', { name: 'Search clubs to follow' })).toBeFocused();
  await page.keyboard.type('Arsenal');
  await setup.getByRole('button', { name: 'Arsenal', exact: true }).click();
  const cta = setup.getByRole('button', { name: 'Follow 1 club' });
  await expect(cta).toBeInViewport();
  await expect(setup.getByText('Selected (1)')).toBeVisible();

  await cta.click();
  await expect(setup).toHaveCount(0);
  const saved = await page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').lastSavedSettings);
  expect(saved).toMatchObject({ onboardingCompleted: true, favorites: ['359'] });
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Search matches' })).toBeFocused();
});

test('first-run search states its scope and a skip cannot discard picks silently', async ({ page }) => {
  await installBridge(page, { snapshot: firstRunSnapshot });
  await page.reload();
  const setup = page.getByRole('region', { name: 'Pick your clubs' });
  const search = setup.getByRole('searchbox', { name: 'Search clubs to follow' });

  await search.fill('united');
  await expect(setup.getByText('3 clubs match “united”')).toBeVisible();
  for (const name of ['Manchester United', 'Newcastle United', 'Leeds United'])
    await expect(setup.getByRole('button', { name, exact: true })).toHaveCount(1);

  await setup.getByRole('button', { name: 'Leeds United', exact: true }).click();
  await search.fill('');
  await expect(setup.getByText('Selected (1)')).toBeVisible();
  await expect(setup.getByRole('button', { name: 'Follow 1 club' })).toBeVisible();

  await setup.getByRole('button', { name: 'Skip' }).click();
  await expect(setup.getByRole('button', { name: 'Discard 1 pick' })).toBeFocused();
  await setup.getByRole('button', { name: 'Keep picking' }).click();
  await expect(setup.getByRole('button', { name: 'Skip' })).toBeFocused();
  await expect(setup.getByText('Selected (1)')).toBeVisible();
});

test('Teams keeps league catalogs closed, searchable and its bulk unfollow guarded', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const premier = page.getByRole('region', { name: /Premier League/ });
  const disclosure = premier.getByRole('button', { name: /^(Show|Hide) all \d+ Premier League clubs$/ });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(premier.getByRole('button', { name: 'Aston Villa', exact: true })).toHaveCount(0);

  await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await expect(disclosure).toBeFocused();
  await expect(premier.getByRole('button', { name: 'Aston Villa', exact: true })).toHaveCount(1);

  const search = page.getByRole('searchbox', { name: 'Search clubs' });
  await search.fill('Benfica');
  await expect(
    page.getByRole('region', { name: /Champions League/ }).getByRole('button', { name: 'Benfica', exact: true }),
  ).toHaveCount(1);
  await search.fill('');

  const trigger = page.getByRole('button', { name: 'Unfollow all 6' });
  const saves = () => page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').save);
  const before = await saves();
  await trigger.click();
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(trigger).toBeFocused();
  expect(await saves()).toBe(before);
  await expect(page.getByRole('heading', { name: /Followed clubs/ })).toBeVisible();
});

test('the first-run card and every Settings section pass axe in both themes', async ({ page }) => {
  await installBridge(page, { snapshot: firstRunSnapshot });
  await page.reload();
  const setup = page.getByRole('region', { name: 'Pick your clubs' });
  await expect(setup).toBeVisible();
  const cardViolations = async () =>
    (await new AxeBuilder({ page }).include('.onboarding-card').analyze()).violations.map((rule) => rule.id);
  expect(await cardViolations()).toEqual([]);
  await setup.getByRole('button', { name: 'Arsenal', exact: true }).click();
  await expect(setup.getByText('Selected (1)')).toBeVisible();
  expect(await cardViolations()).toEqual([]);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settingsViolations = async () =>
    (await new AxeBuilder({ page }).include('.settings-body').analyze()).violations.map((rule) => rule.id);
  expect(await settingsViolations()).toEqual([]);
  await page.getByRole('button', { name: /^(Show|Hide) all \d+ Premier League clubs$/ }).click();
  expect(await settingsViolations()).toEqual([]);
  const search = page.getByRole('searchbox', { name: 'Search clubs' });
  await search.fill('united');
  expect(await settingsViolations()).toEqual([]);
  await search.fill('');
  for (const section of ['Appearance', 'Alerts', 'App']) {
    await page.getByRole('tab', { name: section, exact: true }).click();
    expect(await settingsViolations()).toEqual([]);
  }
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('tab', { name: 'Teams' }).click();
  expect(await settingsViolations()).toEqual([]);
});

test('a failed first-run save keeps its draft across Settings and the retry', async ({ page }) => {
  await installBridge(page, { snapshot: firstRunSnapshot, failures: { save: 1 } });
  await page.reload();
  const setup = page.getByRole('region', { name: 'Pick your clubs' });
  await setup.getByRole('searchbox', { name: 'Search clubs to follow' }).fill('Arsenal');
  await setup.getByRole('button', { name: 'Arsenal', exact: true }).click();
  await setup.getByRole('button', { name: 'Follow 1 club' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not save settings');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(setup).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to matches' }).click();
  await expect(setup.getByRole('button', { name: 'Arsenal', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(setup.getByText('Selected (1)')).toBeVisible();

  await setup.getByRole('button', { name: 'Follow 1 club' }).click();
  await expect(setup).toHaveCount(0);
  const saved = await page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').lastSavedSettings);
  expect(saved).toMatchObject({ onboardingCompleted: true, favorites: ['359'] });
});
