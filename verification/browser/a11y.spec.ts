import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { MatchSummary } from '../../src/useMatchSummary';

// WCAG 2.1 A/AA. Contrast, names, roles and landmark structure are checked on
// every screen a user can reach from the widget.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return result.violations
    .filter((rule) => rule.impact === 'serious' || rule.impact === 'critical')
    .map((rule) => `${rule.id}: ${rule.nodes.map((node) => node.target.join(' ')).join(' | ')}`);
}

async function setTheme(page: Page, theme: 'dark' | 'light') {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light', exact: true }).click();
  await page.getByRole('button', { name: 'Back to matches' }).click();
}

// Horizontal overflow is checked at the document and on each scroll surface.
// Deliberate ellipsis inside .team-name (src/base.css) is not overflow: the row
// itself stays in bounds and the accessible name carries the full club name.
async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const bad: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) bad.push(`document ${de.scrollWidth}>${de.clientWidth}`);
    document
      .querySelectorAll('.shell,.match-list,.league-table,.detail-body,.settings-body,.centre-panel,.live-empty-state')
      .forEach((el) => {
        const e = el as HTMLElement;
        if (e.scrollWidth > e.clientWidth + 1) bad.push(`${el.className} ${e.scrollWidth}>${e.clientWidth}`);
      });
    return bad;
  });
  expect(overflow, label).toEqual([]);
}

const LONG_HOME = 'Jordan Alexander West-Northumberland';

// A realistic rich summary for the default Arsenal-Chelsea live fixture:
// 4-5-1 formations (five across), long player names, a brace-free goal, a
// second yellow, a bench dismissal and a substitution off a long-named starter.
function richSummary(): MatchSummary {
  const line = (teamId: string, prefix: string, longAt: number, longName: string) =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((place) => ({
      teamId,
      name: place === longAt ? longName : `${prefix} Player ${place}`,
      position: place === 1 ? 'GK' : place <= 5 ? 'DF' : place <= 10 ? 'MF' : 'FW',
      jersey: String(place),
      starter: true,
      formationPlace: place,
    }));
  return {
    matchId: 'demo-1',
    updatedAt: '2026-10-29T12:00:00Z',
    stale: false,
    error: null,
    venue: 'Test Stadium',
    formations: { '359': '4-5-1', '363': '4-5-1' },
    events: [
      {
        id: 'e1',
        minute: "15'",
        period: 1,
        seconds: 900,
        kind: 'goal',
        text: 'Goal! Arsenal 1, Chelsea 0.',
        teamId: '359',
        participants: [LONG_HOME],
      },
      {
        id: 'e2',
        minute: "44'",
        period: 1,
        seconds: 2640,
        kind: 'yellow-card',
        text: 'Yellow card.',
        teamId: '363',
        participants: ['Away Player 7'],
      },
      {
        id: 'e3',
        minute: "70'",
        period: 2,
        seconds: 4200,
        kind: 'second-yellow-card',
        text: 'Second yellow card. Away Player 7 sent off.',
        teamId: '363',
        participants: ['Away Player 7'],
      },
      {
        id: 'e4',
        minute: "88'",
        period: 2,
        seconds: 5280,
        kind: 'red-card',
        text: 'Red card.',
        teamId: '359',
        participants: ['Bench Player With A Very Long Name Indeed'],
        benchDismissal: true,
        reason: 'Violent conduct',
      },
    ],
    statistics: [
      { teamId: '359', name: 'possessionPct', label: 'Possession', value: '62' },
      { teamId: '363', name: 'possessionPct', label: 'Possession', value: '38' },
      { teamId: '359', name: 'expectedGoals', label: 'Expected goals', value: '2.4' },
      { teamId: '363', name: 'expectedGoals', label: 'Expected goals', value: '1.1' },
    ],
    players: [
      ...line('359', 'Home', 8, LONG_HOME),
      ...line('363', 'Away', 7, 'Jean-Philippe Mateta-Batoumbe'),
      { teamId: '359', name: 'Bench Player With A Very Long Name Indeed', position: 'MF', starter: false },
    ],
    leaders: [
      { teamId: '359', category: 'Goals', name: LONG_HOME, position: 'FW', value: '12' },
      { teamId: '363', category: 'Goals', name: 'Away Player 7', position: 'FW', value: '9' },
      { teamId: '359', category: 'Assists', name: 'Home Player 10', position: 'MF', value: '7' },
      { teamId: '363', category: 'Assists', name: 'Away Player 6', position: 'MF', value: '5' },
    ],
    substitutions: [
      { teamId: '359', playerIn: 'Bench Player With A Very Long Name Indeed', playerOut: LONG_HOME, minute: "78'" },
    ],
  };
}

async function openRich(page: Page, theme: 'dark' | 'light') {
  await installBridge(page, {
    snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, theme } },
    summary: richSummary(),
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Overview' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
});

test('home has no serious accessibility violations in either theme', async ({ page }) => {
  // Score and clock stay available to assistive tech through the description.
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toHaveAccessibleDescription(
    /2 to 1, 67′/,
  );
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('button', { name: 'Back to matches' }).click();
  expect(await violations(page)).toEqual([]);
});

test('the match centre tabs have no serious accessibility violations in either theme', async ({ page }) => {
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    for (const tab of ['Overview', 'Commentary', 'Stats', 'Lineups']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    }
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
  }
});

test('match centre headings never skip a level', async ({ page }) => {
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  for (const tab of ['Overview', 'Commentary', 'Stats', 'Lineups']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
    const result = await new AxeBuilder({ page }).withRules(['heading-order']).analyze();
    expect(result.violations.map((rule) => `${tab}: ${rule.nodes.map((node) => node.target.join(' '))}`)).toEqual([]);
  }
});

test('settings sections have no serious accessibility violations in either theme', async ({ page }) => {
  for (const theme of ['dark', 'light'] as const) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
    await page.getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light', exact: true }).click();
    for (const section of ['Teams', 'Appearance', 'Alerts', 'App']) {
      await page.getByRole('tab', { name: section, exact: true }).click();
      await expect(page.getByRole('tabpanel', { name: section })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    }
    await page.getByRole('button', { name: 'Back to matches' }).click();
  }
});

test('ticker mode at 112px has no serious accessibility violations in either theme', async ({ page }) => {
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    await page.getByRole('button', { name: 'Ticker mode' }).click();
    await page.setViewportSize({ width: 320, height: 112 });
    expect(await violations(page)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 460 });
    await page.getByRole('button', { name: 'Ticker mode' }).click();
  }
});

test('the existing 320px layout stays accessible in either theme', async ({ page }) => {
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await violations(page)).toEqual([]);
    await page.setViewportSize({ width: 390, height: 700 });
  }
});

test('a scheduled match centre has no serious accessibility violations in either theme', async ({ page }) => {
  // Scheduled fixtures dim Stats/Lineups/Commentary via tab-upcoming; the live
  // fixture in the other tests never renders them.
  const scheduled = structuredClone(mockSnapshot);
  scheduled.matches = scheduled.matches.map((match) => ({ ...match, status: 'scheduled' }));
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    await page.evaluate(
      (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
      scheduled,
    );
    await page
      .locator('[data-status="scheduled"]')
      .getByRole('button', { name: /Match details:/ })
      .first()
      .click();
    const stats = page.getByRole('tab', { name: /Stats/ });
    await expect(stats).toHaveAccessibleDescription('Available once the match starts');
    await expect(stats).toBeDisabled();
    expect(await violations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
  }
});

test('the rate-limited header has no serious accessibility violations', async ({ page }) => {
  const limited = structuredClone(mockSnapshot);
  limited.rateLimitedUntil = '2026-10-29T12:10:00Z';
  await page.evaluate(
    (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
    limited,
  );
  await expect(page.getByText(/Paused until/)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('the loading skeleton has no serious accessibility violations', async ({ page }) => {
  await installBridge(page, { loadDelayMs: 3000 });
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Loading fixtures' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.clock.fastForward(3000);
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
});

test('the settings scroller leaves room for the focus ring', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  // The ring is 2px outline + 2px offset; a flush scrollport edge clips it.
  await expect(page.locator('.settings-body')).toHaveCSS('scroll-padding-bottom', '6px');
});

test('the standings table and expanded club breakdown stay accessible and interactive in both themes', async ({
  page,
}) => {
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.locator('.league-table')).toBeVisible();
    expect(await violations(page)).toEqual([]);

    const arsenalRow = page.getByRole('button', { name: 'Arsenal breakdown' });
    await arsenalRow.click();
    await expect(arsenalRow).toHaveAttribute('aria-expanded', 'true');
    const detail = page.locator('.league-table-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('28 Scored');
    await expect(detail).toContainText('9 Conceded');
    expect(await violations(page)).toEqual([]);

    const matchButton = detail.locator('.lt-match-link');
    await expect(matchButton).toBeVisible();
    await matchButton.click();
    await expect(page.locator('.detail-hero')).toBeVisible();
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
    await expect(arsenalRow).toHaveAttribute('aria-expanded', 'true');
    await arsenalRow.click();
    await expect(arsenalRow).toHaveAttribute('aria-expanded', 'false');
  }
});

for (const vp of [
  { width: 390, height: 900 },
  { width: 320, height: 460 },
  { width: 520, height: 800 },
  { width: 600, height: 900 },
]) {
  test(`no horizontal overflow at ${vp.width}x${vp.height} on any surface`, async ({ page }) => {
    await page.setViewportSize(vp);
    await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
    await expectNoHorizontalOverflow(page, `All ${vp.width}x${vp.height}`);

    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.locator('.league-table')).toBeVisible();
    await expect(page.locator('.lt-legend')).toBeVisible();
    await expectNoHorizontalOverflow(page, `Table ${vp.width}x${vp.height}`);

    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    for (const tab of ['Overview', 'Stats', 'Lineups', 'Commentary']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
      await expectNoHorizontalOverflow(page, `${tab} ${vp.width}x${vp.height}`);
    }
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.locator('.settings-body')).toBeVisible();
    await expectNoHorizontalOverflow(page, `Settings ${vp.width}x${vp.height}`);
    await page.getByRole('button', { name: 'Back to matches' }).click();

    const scheduled = structuredClone(mockSnapshot);
    scheduled.matches = scheduled.matches.map((match) => ({ ...match, status: 'scheduled' }));
    await page.evaluate(
      (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
      scheduled,
    );
    await page.getByRole('button', { name: 'Live', exact: true }).click();
    await expect(page.locator('.live-empty-state')).toBeVisible();
    await expectNoHorizontalOverflow(page, `LiveEmpty ${vp.width}x${vp.height}`);
  });
}

test('LiveEmptyState is accessible and does not overflow at 390x900 and 320x460 in either theme', async ({ page }) => {
  const scheduled = structuredClone(mockSnapshot);
  scheduled.matches = scheduled.matches.map((match) => ({ ...match, status: 'scheduled' }));
  for (const theme of ['dark', 'light'] as const) {
    const snapshot = structuredClone(scheduled);
    snapshot.settings = { ...snapshot.settings, theme };
    for (const vp of [
      { width: 390, height: 900 },
      { width: 320, height: 460 },
    ]) {
      await page.setViewportSize(vp);
      await page.evaluate(
        (value) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: value })),
        snapshot,
      );
      await page.getByRole('button', { name: 'Live', exact: true }).click();
      const state = page.locator('.live-empty-state');
      await expect(state).toBeVisible();
      await expect(state.getByRole('heading', { name: 'No live matches' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'View all upcoming →' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `LiveEmpty ${theme} ${vp.width}x${vp.height}`);
      expect(await violations(page)).toEqual([]);
      await page.goto('/');
      await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
    }
  }
});

for (const theme of ['dark', 'light'] as const) {
  test(`rich match centre tabs and alerts are accessible in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await openRich(page, theme);
    await expect(page.locator('.leader-row').first()).toBeVisible();
    await expect(page.locator('.momentum-chart')).toBeVisible();
    for (const tab of ['Overview', 'Stats', 'Lineups', 'Commentary']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    }
    await expect(page.locator('.card-second-yellow')).toHaveCount(1);
    await expect(page.locator('.bench-tag').first()).toBeVisible();

    const alerts = page.getByRole('button', { name: /^Match alerts:/ }).first();
    await alerts.click();
    const dialog = page.getByRole('dialog', { name: 'Match alerts' });
    await expect(dialog).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(alerts).toBeFocused();
  });
}

test('rich match centre tabs fit the minimum window', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await openRich(page, 'dark');
  for (const tab of ['Overview', 'Stats', 'Lineups', 'Commentary']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
    await expectNoHorizontalOverflow(page, `rich ${tab} 320x460`);
  }
});

test('keyboard order, roving centre tabs, focus ring and Escape behaviour', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();

  const order: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return a?.getAttribute('aria-label') || a?.textContent?.trim().slice(0, 40) || a?.tagName || 'none';
      }),
    );
  }
  const at = (needle: string) => order.findIndex((entry) => entry.includes(needle));
  expect(at('All'), order.join(' | ')).toBeGreaterThanOrEqual(0);
  expect(at('Premier League')).toBeGreaterThan(at('Table'));
  expect(at('Search matches')).toBeGreaterThan(at('Premier League'));
  expect(at('Following only')).toBeGreaterThan(at('Search matches'));
  expect(at('Match details:')).toBeGreaterThan(at('Following only'));

  // The first Tab stop carries a visible focus indicator.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const ring = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const cs = getComputedStyle(a);
    return { outline: cs.outlineStyle, shadow: cs.boxShadow };
  });
  expect(ring.outline !== 'none' || ring.shadow !== 'none').toBe(true);

  // Roving tabindex: arrows move selection and focus together.
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  const overview = page.getByRole('tab', { name: 'Overview', exact: true });
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Stats', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Stats', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(overview).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Commentary', exact: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(overview).toBeFocused();
  const tabIndexes = await page
    .locator('.match-centre > .centre-tabs [role="tab"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).tabIndex));
  expect(tabIndexes.filter((value) => value === 0)).toHaveLength(1);

  // Escape closes the row menu and returns focus to its trigger.
  await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
  const more = page.getByRole('button', { name: /More actions: Arsenal versus Chelsea/ });
  await more.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('reduced motion from the OS and from settings suppresses animation on LiveEmptyState', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  // The gate pins the OS preference to reduce (playwright.config.ts).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const scheduled = structuredClone(mockSnapshot);
  scheduled.matches = scheduled.matches.map((match) => ({ ...match, status: 'scheduled' }));
  scheduled.settings = { ...scheduled.settings, reducedMotion: true };
  await page.evaluate(
    (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
    scheduled,
  );
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.locator('.live-empty-state')).toBeVisible();
  await expect(page.locator('.shell.reduced')).toHaveCount(1);
  const transition = await page
    .getByRole('button', { name: 'View all upcoming →' })
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(transition).toBe('0s');
  expect(await violations(page)).toEqual([]);

  // OS reduce alone (in-app setting off) is carried by the blanket
  // @media (prefers-reduced-motion: reduce) rule in base.css, not the
  // .shell.reduced class (that class follows the setting/localStorage hint).
  const osOnly = structuredClone(scheduled);
  osOnly.settings = { ...osOnly.settings, reducedMotion: false };
  await page.goto('/');
  await page.evaluate(
    (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
    osOnly,
  );
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.locator('.live-empty-state')).toBeVisible();
  const osTransition = await page
    .getByRole('button', { name: 'View all upcoming →' })
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(osTransition).toBe('0s');
});
