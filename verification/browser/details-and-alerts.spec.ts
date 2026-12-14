import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installBridge, openRowAlerts } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';

async function openApp(page: import('@playwright/test').Page, options: Parameters<typeof installBridge>[1] = {}) {
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, options);
  await page.goto('/');
}

for (const [width, theme, compact] of [
  [320, 'light', true],
  [390, 'dark', false],
] as const) {
  test(`details and alerts walkthrough ${width} ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: compact ? 460 : 700 });
    await openApp(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
    if (compact) await page.getByText('Compact layout', { exact: true }).click();
    await page.getByRole('button', { name: 'Back to matches' }).click();
    for (const [name, status] of [
      ['Arsenal versus Chelsea', 'LIVE'],
      ['Liverpool versus Newcastle United', 'HALF-TIME'],
      ['Manchester City versus Manchester United', 'Kick-off'],
      ['Brighton & Hove Albion versus Everton', 'FULL-TIME'],
    ]) {
      const card = page.getByRole('button', { name: new RegExp(`Match details:.*${name.replace(' versus ', '.*')}`) });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await expect(page.getByRole('heading', { name: 'Match details' })).toBeFocused();
      await expect(page.locator('.detail-status')).toContainText(status);
      await expect(page.locator('.detail-body')).toBeVisible();
      expect(await page.locator('.detail-body').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      if (status === 'FULL-TIME') {
        await expect(page.getByRole('button', { name: /^Match alerts: / })).toHaveCount(0);
      }
      await page.screenshot({
        path: info.outputPath(`${status.replace(/[^a-z0-9]/gi, '')}.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(card).toBeFocused();
    }
  });
}

test('keyboard bell and details stay synchronized with team preferences', async ({ page }) => {
  await openApp(page);
  const bell = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await bell.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Match alerts' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Club default', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'On', exact: true }).click();
  await expect(bell).toHaveAttribute('data-alert-state', 'on');
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  await page.getByRole('button', { name: /^Match alerts: / }).click();
  await expect(page.getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Match alerts: / })).toHaveAttribute('data-alert-state', 'muted');
  await page.getByRole('button', { name: /^Match alerts: / }).click();
  await expect(page.getByRole('button', { name: 'Muted', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Club default', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(bell).toHaveAttribute('data-alert-state', 'team-active');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Alerts' }).click();
  await expect(page.getByText('Match bells use this time too.')).toBeVisible();
  await page.getByText('Goals', { exact: true }).click();
  await page.getByRole('button', { name: 'Back to matches' }).click();
  await expect(bell).toHaveAttribute('data-alert-state', 'team-active');
  await openRowAlerts(page, bell);
  await page.getByRole('button', { name: 'On', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Alerts' }).click();
  await page.getByRole('button', { name: 'Reset all' }).click();
  await expect(page.getByRole('group', { name: 'Confirm reset match bells' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Alerts' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
});

test('toolbar and settings expose consistent status and preferences', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('status').filter({ hasText: 'Updated' })).toBeVisible();
  const pin = page.getByRole('button', { name: 'Always on top' });
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(pin).toHaveAttribute('title', /unpin/);
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  const following = page.getByRole('button', { name: 'Following only', exact: true });
  await following.click();
  await expect(following).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeFocused();
  await expect(page.getByRole('checkbox', { name: 'Following only' })).toHaveCount(0);
  const teams = page.getByRole('tab', { name: 'Teams' });
  await teams.focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'App', exact: true })).toBeFocused();
  await expect(page.getByRole('checkbox', { name: 'Always on top' })).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
  await expect(following).toHaveAttribute('aria-pressed', 'true');
});

for (const details of ['pending', 'error'] as const) {
  test(`summary ${details} state remains usable`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 460 });
    await openApp(page, { details });
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    await expect(page.getByRole('heading', { name: 'Match details', exact: true })).toBeFocused();
    if (details === 'pending') await expect(page.getByLabel('Loading match details')).toBeVisible();
    else {
      await expect(page.getByText(/Match details unavailable/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Match momentum' })).toHaveCount(0);
      await expect(page.getByText('Match information is unavailable right now.')).toHaveCount(0);
    }
    await page.getByRole('button', { name: /^Match alerts: / }).click();
    await expect(page.getByRole('button', { name: 'Club default', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'On', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Muted', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`${details}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: /^Match alerts: / }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeFocused();
  });
}

test('retrying the first Match Centre load restores the match data', async ({ page }) => {
  await openApp(page, { failures: { details: 1 } });
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  await expect(page.getByText(/Match details unavailable/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText(/Match details unavailable/)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Team statistics' })).toBeVisible();
});

test('cached score failures retain cards and expose retry', async ({ page }) => {
  const snapshot = structuredClone(mockSnapshot);
  snapshot.error = 'Scoreboard unavailable';
  snapshot.scoreError = 'HTTP 503';
  snapshot.partial = true;
  snapshot.matches = snapshot.matches.map((m) => ({
    ...m,
    scoreStale: m.status === 'live' || m.status === 'halftime',
  }));
  await openApp(page, { snapshot });
  await expect(page.getByText('Partial update · some data may be stale')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
});

for (const [width, height] of [
  [320, 460],
  [390, 700],
] as const) {
  test(`each row is named by its own visible text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await openApp(page);
    const live = page.locator('[data-match-id="demo-1"] .match-open');
    await expect(live).toHaveAccessibleName(/^Match details: 67′ (ARS )?Arsenal (CHE )?Chelsea 2 1$/);
    await expect(live).toHaveAccessibleDescription(/2 to 1, 67′/);
    const suspended = page.locator('[data-match-id="demo-11"]');
    const row = suspended.getByRole('button', { name: /^Match details:/ });
    await expect(suspended.locator('.fixture-time')).toContainText('SUSP');
    await expect(suspended.locator('.fixture-time span').first()).toHaveAttribute('title', 'Suspended');
    await expect(row).toHaveAccessibleName(/SUSP (TOT )?Tottenham Hotspur (EVE )?Everton/);
    await expect(row).toHaveAccessibleDescription(/Suspended/);
    const audit = await new AxeBuilder({ page })
      .include('.match-list')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(audit.violations.map((rule) => rule.id)).toEqual([]);
    const mismatch = await new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).analyze();
    expect(mismatch.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`rows-${width}.png`), animations: 'disabled' });
  });
}

test('copying the score confirms it in the row after the menu closes', async ({ page }, info) => {
  await openApp(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const more = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await more.click();
  await page.getByRole('menuitem', { name: 'Copy score' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const note = page.locator('[data-match-id="demo-1"] .match-note');
  await expect(note).toHaveText('Score copied.');
  await expect(note).toHaveAttribute('role', 'status');
  await expect(note).toHaveAttribute('aria-live', 'polite');
  await expect(note).toBeVisible();
  expect(
    await note.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const row = (element.closest('.match-card') as HTMLElement).getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.top >= row.top - 0.5 && box.bottom <= row.bottom + 0.5;
    }),
  ).toBe(true);
  await expect(more).toBeFocused();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Arsenal 2–1 Chelsea');
  await page.screenshot({ path: info.outputPath('copy-confirmed.png'), animations: 'disabled' });
});

test('alert override copy states what native delivery does with the override', async ({ page }) => {
  await openApp(page);
  await openRowAlerts(page, page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ }));
  const menu = page.getByRole('dialog', { name: 'Match alerts' });
  await expect(menu.getByRole('button', { name: 'On', exact: true })).toHaveAccessibleDescription(
    'Always alert for this match. Full-time needs the Full-time result setting.',
  );
  await expect(menu.getByRole('button', { name: 'Muted', exact: true })).toHaveAccessibleDescription(
    'No alerts, even for a followed club.',
  );
  await expect(menu.getByRole('button', { name: 'Club default', exact: true })).toHaveAccessibleDescription(
    'Club alerts for Arsenal & Chelsea: 15m reminder, kick-off, half-time.',
  );
});

test('a missing clipboard names the problem and leaves the control focused', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  const more = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await more.click();
  await page.getByRole('menuitem', { name: 'Copy score' }).click();
  const note = page.locator('[data-match-id="demo-1"] .match-note');
  await expect(note).toHaveText(/clipboard unavailable/);
  await expect(note).toHaveAttribute('data-tone', 'error');
  await expect(more).toBeFocused();
});
