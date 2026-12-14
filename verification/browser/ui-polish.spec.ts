import { expect, test } from '@playwright/test';
import { firstRunSnapshot, mockSnapshot } from '../../src/test-fixtures/fixtures';
import { installBridge } from './bridge';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.route('https://**/*', (route) => route.abort());
});

test('a failed first-run save keeps the club selection ready to retry', async ({ page }) => {
  await installBridge(page, { snapshot: firstRunSnapshot, failures: { save: 1 }, saveDelayMs: 200 });
  await page.goto('/');
  const setup = page.getByRole('region', { name: 'Pick your clubs' });
  await setup.getByRole('searchbox').fill('Arsenal');
  await setup.getByRole('button', { name: 'Arsenal', exact: true }).click();
  await page.screenshot({ path: test.info().outputPath('first-run.png') });
  await setup.getByRole('button', { name: 'Follow 1 club' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not save settings');
  await expect(setup.getByRole('searchbox')).toHaveValue('Arsenal');
  await expect(setup.getByRole('button', { name: 'Arsenal', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await setup.getByRole('button', { name: 'Follow 1 club' }).press('Enter');
  await expect(setup).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Following Arsenal' })).toBeFocused();
  const saved = await page.evaluate(() => Reflect.get(window, '__MATCHRADAR_BRIDGE_STATS__').lastSavedSettings);
  expect(saved).toMatchObject({ onboardingCompleted: true, favorites: ['359'] });
});

test('switches competition from an empty Live view and dates the upcoming preview', async ({ page }) => {
  const now = new Date();
  const upcoming = {
    ...mockSnapshot.matches[2],
    kickoff: new Date(now.getTime() + 3 * 86_400_000).toISOString(),
    status: 'scheduled' as const,
  };
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [upcoming] } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Up next' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('live-empty.png') });
  const preview = page.locator('.empty-up-next');
  const date = await page.evaluate(
    (kickoff) => new Date(kickoff).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
    upcoming.kickoff,
  );
  const competition = page.getByRole('button', { name: /Competition: Premier League/ });
  await expect(preview).toContainText(date);
  await expect(competition).toBeVisible();
  await competition.click();
  await page.getByRole('option', { name: 'Champions League', exact: true }).click();
  await page.getByRole('option', { name: 'Premier League', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Competition: Champions League/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Tab continues from the competition picker into fixture search', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  const trigger = page.getByRole('button', { name: /Competition: Premier League/ });
  await trigger.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Premier League', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('searchbox', { name: 'Search matches' })).toBeFocused();
  await trigger.press('ArrowDown');
  await page.keyboard.press('Shift+Tab');
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('listbox', { name: 'Competition' })).toHaveCount(0);
});

test('a pasted club filter keeps the empty state readable and clearable', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Search matches' });
  await search.fill('a'.repeat(500));
  const heading = page.locator('.empty h2');
  await expect(heading).toBeVisible();
  const box = await heading.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: /^Match details:/ }).first()).toBeFocused();
});

test('a filter cannot hide an update failure when it matches no saved fixtures', async ({ page }) => {
  const snapshot = { ...mockSnapshot, error: 'Scores unavailable', scoreError: 'Scores unavailable' };
  await installBridge(page, { snapshot });
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Search matches' }).fill('No such club');
  await expect(page.getByRole('heading', { name: 'Unable to update matches' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('a shortcut conflict before startup can be retried without changing settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await installBridge(page, { shortcutTaken: true });
  await page.goto('/');
  const tray = page.getByRole('button', { name: 'Hide to tray' });
  await expect(tray).toHaveAttribute('title', /use the tray icon to reopen/);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'App', exact: true }).click();
  await page.getByRole('button', { name: 'Retry shortcut' }).click();
  await expect(tray).toHaveAttribute('title', /Ctrl\+Shift\+M/);
  await expect(page.getByRole('combobox', { name: 'Global shortcut' })).toHaveValue('Ctrl+Shift+M');
});

test('the tray hint tells users how to reopen when the Windows shortcut is taken', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  const tray = page.getByRole('button', { name: 'Hide to tray' });
  await expect(tray).toHaveAttribute('title', /Ctrl\+Shift\+M/);
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('test:emit', { detail: { event: 'shortcut-unavailable', payload: null } })),
  );
  await expect(tray).toHaveAttribute('title', /use the tray icon to reopen/);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'App', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Widget controls' })).toContainText('System tray icon');
});

test('a failed refresh visibly marks the retained standings and offers recovery', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const table = page.getByRole('table', { name: 'Premier League standings' });
  await expect(table).toBeVisible();
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__');
    const invoke = bridge.invoke;
    let fail = true;
    bridge.invoke = (command: string, args: unknown) => {
      if (command === 'get_standings' && fail) {
        fail = false;
        return Promise.reject('Standings connection interrupted');
      }
      return invoke(command, args);
    };
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('.status-copy')).toContainText('Saved standings');
  await page.screenshot({ path: test.info().outputPath('standings-refresh-failure.png') });
  await expect(table).toBeVisible();
  await expect(page.getByText(/Standings connection interrupted/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.status-copy')).toContainText('Standings updated');
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeFocused();
});

test('Back returns to the expanded standings club and the match shortcut', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const club = page.getByRole('button', { name: 'Arsenal breakdown' });
  await club.click();
  const match = page.locator('.lt-match-link');
  await match.click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(club).toHaveAttribute('aria-expanded', 'true');
  await expect(match).toBeFocused();
});

test('a failed Match Centre refresh keeps the stats and offers one retry', async ({ page }) => {
  await installBridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  const statistics = page.getByRole('table', { name: 'Team statistics' });
  await expect(statistics).toBeVisible();
  await page.evaluate(() => {
    const bridge = Reflect.get(window, '__TAURI_INTERNALS__');
    const invoke = bridge.invoke;
    let fail = true;
    bridge.invoke = (command: string, args: { force?: boolean }) => {
      if (command === 'get_match_details' && args.force && fail) {
        fail = false;
        return Promise.reject('Details connection interrupted');
      }
      return invoke(command, args);
    };
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText(/Saved details · updated/)).toBeVisible();
  await expect(statistics).toBeVisible();
  const centre = page.getByRole('region', { name: 'Match centre' });
  await expect(centre.getByRole('button', { name: 'Retry details' })).toHaveCount(0);
  await centre.getByRole('button', { name: 'Refresh match details' }).click();
  await expect(page.getByText(/Saved details · updated/)).toHaveCount(0);
  await expect(statistics).toBeVisible();
});

test('Match Centre steps in the order of the visible fixture rows across competitions', async ({ page }) => {
  const now = Date.now();
  const upcoming = [0, 1, 2].map((position) => ({
    ...mockSnapshot.matches[position],
    league: position === 1 ? ('championsLeague' as const) : ('premierLeague' as const),
    kickoff: new Date(now + (position + 1) * 60_000).toISOString(),
    status: 'scheduled' as const,
  }));
  await installBridge(page, {
    snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, competitionView: 'both' }, matches: upcoming },
  });
  await page.goto('/');
  const cards = page.getByRole('button', { name: /^Match details:/ });
  await expect(cards).toHaveCount(3);
  const names = await cards.evaluateAll((elements) => elements.map((element) => element.textContent));
  const next = upcoming.find((match) => names[1]?.includes(match.home.name));
  expect(next).toBeDefined();
  await cards.first().click();
  await page.getByRole('button', { name: /Next match/ }).click();
  await expect(page.locator('.detail-hero')).toContainText(next!.home.name);
});

test('switching between All and Upcoming keeps tab and list alignment stable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const now = Date.now();
  const matches = Array.from({ length: 12 }, (_, index) => ({
    ...mockSnapshot.matches[index % 2],
    id: `align-${index}`,
    kickoff: new Date(now + (index - 10) * 6 * 3600_000).toISOString(),
    status: index < 10 ? ('fulltime' as const) : ('scheduled' as const),
    detail: index < 10 ? 'Full-time' : 'Scheduled',
    homeScore: index < 10 ? 2 : undefined,
    awayScore: index < 10 ? 1 : undefined,
  }));
  await installBridge(page, { snapshot: { ...mockSnapshot, matches } });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const snapshotLayout = () =>
    page.evaluate(() => {
      const tabs = [...document.querySelectorAll('.fixture-tabs button')].map((button) => {
        const rect = button.getBoundingClientRect();
        return { left: rect.left, width: rect.width };
      });
      const list = document.querySelector<HTMLElement>('.match-list');
      const following = document.querySelector<HTMLElement>('.following-filter')?.getBoundingClientRect();
      return {
        tabs,
        listClientWidth: list?.clientWidth ?? 0,
        followingLeft: following?.left ?? 0,
      };
    });

  const before = await snapshotLayout();
  await page.getByRole('button', { name: 'Upcoming', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Upcoming', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const after = await snapshotLayout();

  expect(after.tabs).toHaveLength(before.tabs.length);
  for (let i = 0; i < before.tabs.length; i++) {
    expect(after.tabs[i].left).toBeCloseTo(before.tabs[i].left, 1);
    expect(after.tabs[i].width).toBeCloseTo(before.tabs[i].width, 1);
  }
  expect(after.listClientWidth).toBe(before.listClientWidth);
  expect(after.followingLeft).toBeCloseTo(before.followingLeft, 1);
});

for (const textSize of [100, 150]) {
  test(`switching between All and Upcoming keeps match text on the same raster grid at ${textSize}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await installBridge(page, {
      snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, textSize } },
    });
    await page.goto('/');
    const teamName = page.locator('[data-match-id="demo-3"] .team-line .team-name').first();
    await expect(teamName).toBeVisible();
    const verticalPhase = () =>
      teamName.evaluate((element) => {
        const top = element.getBoundingClientRect().y;
        return top - Math.floor(top);
      });
    const rowOffsets = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.match-card')].map((card) => {
          const name = card.querySelector('.team-name');
          if (!name) return null;
          return name.getBoundingClientRect().y - card.getBoundingClientRect().y;
        }),
      );
    const expectOneRowOffset = async () => {
      const offsets = (await rowOffsets()).filter((offset): offset is number => offset != null);
      expect(new Set(offsets.map((offset) => Math.round(offset * 1000))).size).toBe(1);
    };

    const before = await verticalPhase();
    await expectOneRowOffset();
    await page.getByRole('button', { name: 'Upcoming', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Upcoming', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const after = await verticalPhase();
    await expectOneRowOffset();

    expect(Math.abs(after - before)).toBeLessThan(0.01);
  });
}
