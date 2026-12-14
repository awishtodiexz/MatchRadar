import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';

async function open(page: Page, width = 320, height = 460) {
  await page.setViewportSize({ width, height });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
}

test('a new fixture view or competition starts the list at the top', async ({ page }) => {
  await open(page);
  const list = page.locator('.match-list');
  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Following only', exact: true }).click();
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);

  await page.getByRole('button', { name: 'Following only', exact: true }).click();
  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.getByRole('button', { name: /^Competition:/ }).click();
  await page.getByRole('option', { name: 'Champions League', exact: true }).click();
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
});

test('showing filtered-out matches returns keyboard focus to the first card', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, favorites: [], followedOnly: true } },
  });
  await page.goto('/');
  const show = page.getByRole('button', { name: 'Show all matches' });
  await show.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeFocused();
});

test('every in-progress card keeps its action button reachable inside the minimum viewport', async ({ page }) => {
  await open(page);
  for (const id of ['demo-1', 'demo-2', 'demo-7', 'demo-11']) {
    const bell = page.locator(`[data-match-id="${id}"] .card-more`);
    await bell.focus();
    await expect(bell).not.toHaveCSS('opacity', '0');
    const boxes = await page.evaluate((matchId) => {
      const card = document.querySelector(`[data-match-id="${matchId}"]`);
      const control = card?.querySelector('.card-more');
      if (!card || !control) return null;
      return { card: card.getBoundingClientRect(), control: control.getBoundingClientRect(), width: innerWidth };
    }, id);
    if (!boxes) throw new Error(`Missing alert control for ${id}`);
    expect(boxes.control.left).toBeGreaterThanOrEqual(boxes.card.left);
    expect(boxes.control.right).toBeLessThanOrEqual(boxes.card.right + 1);
    expect(boxes.control.right).toBeLessThanOrEqual(boxes.width);
  }
});

test('finished scores stay aligned with live scores when the alert control is absent', async ({ page }) => {
  await open(page);
  const rows = await page.evaluate(() =>
    ['demo-1', 'demo-5', 'demo-3'].map((id) => {
      const card = document.querySelector(`[data-match-id="${id}"]`);
      const open = card?.querySelector('.match-open')?.getBoundingClientRect();
      const score = card?.querySelector('.scores')?.getBoundingClientRect();
      return {
        id,
        hasBell: !!card?.querySelector('.card-more[data-alert-state]'),
        openRight: open?.right ?? null,
        scoreRight: score?.right ?? null,
      };
    }),
  );
  expect(rows.map((row) => row.hasBell)).toEqual([true, false, true]);
  const [live, finished, scheduled] = rows;
  expect(live.openRight).toBeCloseTo(scheduled.openRight!, 0);
  expect(finished.openRight).toBeCloseTo(live.openRight!, 0);
  expect(finished.scoreRight).toBeCloseTo(live.scoreRight!, 0);
});

test('fixture tab positions stay fixed when counts gain digits', async ({ page }) => {
  await open(page);
  const positions = () =>
    page.locator('.fixture-tabs button').evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { left: rect.left, width: rect.width };
      }),
    );
  const before = await positions();
  const updated = structuredClone(mockSnapshot);
  const base = updated.matches.find((match) => match.status === 'scheduled');
  if (!base) throw new Error('Missing scheduled fixture');
  for (let index = 0; index < 9; index += 1) {
    updated.matches.push({
      ...base,
      id: `extra-upcoming-${index}`,
      kickoff: new Date(Date.parse(base.kickoff) + (index + 1) * 3600000).toISOString(),
    });
  }
  await page.evaluate(
    (snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })),
    updated,
  );
  await expect(page.getByRole('button', { name: 'Upcoming', exact: true })).toHaveAttribute(
    'aria-description',
    '11 matches',
  );
  const after = await positions();
  expect(after).toHaveLength(before.length);
  after.forEach((position, index) => {
    expect(Math.abs(position.left - before[index].left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(position.width - before[index].width)).toBeLessThanOrEqual(0.5);
  });
});

async function standingsColumns() {
  const head = document.querySelector('.league-table-head');
  const row = document.querySelector('.league-table-row');
  if (!head || !row) return null;
  const ink = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const box = range.getBoundingClientRect();
    return { left: box.left, right: box.right };
  };
  return {
    tracks: getComputedStyle(head).gridTemplateColumns.split(' ').length,
    rowTracks: getComputedStyle(row).gridTemplateColumns.split(' ').length,
    cells: head.children.length,
    columns: [...head.children].map((cell, index) => ({
      label: (cell.textContent ?? '').trim(),
      align: getComputedStyle(cell).textAlign,
      head: ink(cell),
      value: ink(row.children[index]),
    })),
  };
}

test('the league standings table keeps one header style and aligned columns', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.locator('.league-table')).toBeVisible();
  const geometry = await page.evaluate(() => {
    const head = document.querySelector('.league-table-head');
    const row = document.querySelector('.league-table-row');
    if (!head || !row) return null;
    const cells = [...row.children];
    return {
      headSizes: [...head.children].map((cell) => parseFloat(getComputedStyle(cell).fontSize)),
      rankSize: parseFloat(getComputedStyle(cells[0]).fontSize),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  if (!geometry) throw new Error('standings table missing in fixture');
  expect(new Set(geometry.headSizes).size).toBe(1);
  expect(Math.max(...geometry.headSizes)).toBeLessThanOrEqual(11);
  expect(geometry.rankSize).toBeLessThanOrEqual(16);
  expect(geometry.overflow).toBe(false);

  // One track per column, and every label sits above the edge its values are anchored to.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const columns = await page.evaluate(standingsColumns);
    if (!columns) throw new Error('standings table missing in fixture');
    expect(columns.tracks, `tracks at ${width}px`).toBe(columns.cells);
    expect(columns.rowTracks, `row tracks at ${width}px`).toBe(columns.cells);
    for (const column of columns.columns.slice(2)) {
      const edge = column.align === 'left' ? 'left' : 'right';
      expect(Math.abs(column.head[edge] - column.value[edge]), `${column.label} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});

test('crests show initials while remote artwork is pending', async ({ page }) => {
  await page.route('https://a.espncdn.com/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    await route.fulfill({ status: 404, body: '' });
  });
  await installBridge(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeVisible();
  const badge = await page
    .locator('[data-match-id="demo-1"] .team-line')
    .first()
    .locator('.badge')
    .evaluate((element) => ({ text: element.textContent, image: Boolean(element.querySelector('img')) }));
  expect(badge).toEqual({ text: 'ARS', image: true });
});

test('the match centre score uses a drawn separator', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  // Opening a match lazy-loads the Match Centre chunk before the score
  // renders, so wait for the score line instead of racing the import.
  await expect(page.locator('.detail-score .score-line')).toBeVisible();
  const geometry = await page.evaluate(() => {
    const separator = document.querySelector('.detail-score .score-separator');
    const rule = separator ? getComputedStyle(separator, '::before') : null;
    const transform = getComputedStyle(document.querySelector('.detail-score .score-line') as Element).transform;
    const scoreLine = document.querySelector('.detail-score .score-line') as Element;
    return {
      numbers: document.querySelectorAll('.detail-score .score-number').length,
      separatorWidth: separator?.getBoundingClientRect().width ?? 0,
      ruleWidth: rule ? parseFloat(rule.width) : 0,
      opticalShift:
        (transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).e) /
        parseFloat(getComputedStyle(scoreLine).fontSize),
    };
  });
  expect(geometry.numbers).toBe(2);
  expect(geometry.separatorWidth).toBeGreaterThan(15);
  expect(geometry.ruleWidth).toBeGreaterThan(10);
  expect(geometry.opticalShift).toBeCloseTo(0.053, 2);
});

test('a failed live update offers one retry even with cached upcoming matches', async ({ page }) => {
  const snapshot = structuredClone(mockSnapshot);
  snapshot.matches = snapshot.matches.filter((match) => match.status === 'scheduled');
  snapshot.leagueStatus = { 'eng.1': { scoreError: 'Score feed unavailable' } };
  await installBridge(page, { snapshot });
  await page.goto('/');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Live status unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(1);
});

test('a delayed retry does not take focus back from a control the user moved to', async ({ page }) => {
  await installBridge(page, { failures: { results: 1 }, resultsDelayMs: 500 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const following = page.getByRole('button', { name: 'Following only' });
  await following.focus();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
  await expect(following).toBeFocused();
});

test('single-key shortcuts can be turned off without disabling normal controls or Escape', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'App', exact: true }).click();
  const shortcuts = page.getByRole('checkbox', { name: 'Single-key shortcuts' });
  const navigation = page.getByRole('group', { name: 'Single-key navigation shortcuts' });
  await expect(navigation.locator('kbd')).toHaveText(['1–5', '/', 'R', '[', ']']);
  await expect(page.getByRole('group', { name: 'Widget controls' }).locator('kbd')).toHaveText([
    'Esc',
    'Ctrl+=',
    'Ctrl+−',
    'Ctrl+0',
    'Ctrl+Shift+M',
  ]);
  await shortcuts.press('Space');
  await expect(shortcuts).not.toBeChecked();
  await page.keyboard.press('Escape');
  await page.keyboard.press('2');
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('test:emit', { detail: { event: 'snapshot-updated' } })),
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'App', exact: true }).click();
  await expect(shortcuts).not.toBeChecked();
});

test('a penalty result shows both scores and who won', async ({ page }) => {
  const snapshot = structuredClone(mockSnapshot);
  const match = snapshot.matches.find((match) => match.status === 'fulltime')!;
  match.homeScore = 1;
  match.awayScore = 1;
  match.detail = 'PEN';
  match.shootout = { home: 3, away: 4 };
  await installBridge(page, { snapshot });
  await page.goto('/');
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  const result = page.locator(`[data-match-id="${match.id}"] .match-open`);
  const outcome = `${match.away.name} won 4–3 on penalties`;
  await expect(result).toContainText('3–4');
  await expect(result).toHaveAccessibleDescription(new RegExp(outcome));
  await result.click();
  await expect(page.locator('.detail-score')).toContainText('1 – 1');
  await expect(page.getByText(outcome, { exact: true })).toBeVisible();
});

test('startup says live status is being checked rather than unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.route('https://**/*', (route) => route.abort());
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (command: string) => {
          if (command === 'get_snapshot') return new Promise(() => {});
          if (command === 'plugin:event|listen') return 1;
          return null;
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.getByLabel('Loading fixtures')).toBeVisible();
  await expect(page.locator('footer')).toContainText('Connecting…');
});

test('compact cards grow for long statuses instead of clipping them', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  const match = {
    ...mockSnapshot.matches[0],
    id: 'compact-tall',
    league: 'championsLeague' as const,
    competition: 'Champions League',
    status: 'unknown' as const,
    detail: 'Status unavailable',
    scoreStale: true,
    home: { id: '380', name: 'Wolverhampton Wanderers', short: 'WOL' },
    away: { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' },
  };
  await installBridge(page, {
    snapshot: {
      ...mockSnapshot,
      settings: { ...mockSnapshot.settings, compact: true, competitionView: 'both' },
      matches: [match],
    },
  });
  await page.goto('/');
  const open = page.locator('.match-card .match-open').first();
  await expect(open).toBeVisible();
  expect(await open.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  const status = page.locator('.match-card .fixture-time span').first();
  expect(await status.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
});

test('a failed first load offers an error state and retry', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await page.route('https://**/*', (route) => route.abort());
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (command: string) => {
          if (command === 'get_snapshot') throw new Error('Unavailable');
          if (command === 'plugin:event|listen') return 1;
          return null;
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Unable to load matches' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Could not load your matches.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.locator('footer')).toContainText('Matches unavailable');
  await expect(page.locator('.error-banner')).toHaveCount(0);
});

test('match centre hero, collapsed mini-score and team leaders stay aligned', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
  const home = { id: '1068', name: 'Atlético Madrid', short: 'ATM' };
  const away = { id: '2990', name: 'Viking FK', short: 'VFK' };
  const match = {
    ...mockSnapshot.matches[0],
    id: 'align-check',
    league: 'championsLeague' as const,
    competition: 'Champions League',
    home,
    away,
    homeScore: 2,
    awayScore: 0,
    status: 'fulltime' as const,
    detail: 'Full-time',
  };
  await installBridge(page, {
    snapshot: {
      ...mockSnapshot,
      settings: { ...mockSnapshot.settings, theme: 'light', competitionView: 'championsLeague' },
      matches: [match],
    },
    summary: {
      updatedAt: new Date('2026-10-29T12:00:00Z').toISOString(),
      stale: false,
      error: null,
      venue: 'Riyadh Air Metropolitano',
      venueCity: 'Madrid',
      attendance: 63314,
      events: [],
      statistics: [],
      players: [],
      standings: [
        { teamId: home.id, rank: 18, points: 7, played: 5 },
        { teamId: away.id, rank: 27, points: 4, played: 5 },
      ],
      leaders: [
        { teamId: home.id, category: 'Shots', name: 'Johnny Cardoso', jersey: '5', value: '3' },
        { teamId: away.id, category: 'Shots', name: 'Zlatko Tripic', jersey: '10', value: '3' },
        { teamId: home.id, category: 'Passes', name: 'Koke', jersey: '6', value: '105' },
        { teamId: away.id, category: 'Passes', name: 'Gianni Stensness', jersey: '6', value: '8' },
      ],
    },
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Atlético Madrid.*Viking FK/ }).click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('leaders.png'), animations: 'disabled' });
  const leaderBars = await page.evaluate(() =>
    [...document.querySelectorAll('.leader-rows .leader-row')].map((row) => {
      const bar = row.querySelector('.leader-bar')!.getBoundingClientRect();
      const track = row.querySelector('.comparison-track')!.getBoundingClientRect();
      return { left: bar.left, right: bar.right, trackLeft: track.left, trackRight: track.right };
    }),
  );
  expect(leaderBars.length).toBeGreaterThan(0);
  for (const bars of leaderBars) {
    // Every leader bar spans the same full width, its track flush with the bar.
    expect(Math.abs(bars.left - leaderBars[0].left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bars.right - leaderBars[0].right)).toBeLessThanOrEqual(1);
    expect(Math.abs(bars.trackLeft - bars.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bars.trackRight - bars.right)).toBeLessThanOrEqual(1);
  }

  const hero = await page.evaluate(() => {
    const crests = [...document.querySelectorAll('.versus .crest-ring')].map((el) => el.getBoundingClientRect());
    const pills = [...document.querySelectorAll('.versus .table-pill')].map((el) => el.getBoundingClientRect());
    const categories = [...document.querySelectorAll('.leader-category')].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right };
    });
    return { crests, pills, categories };
  });
  expect(Math.abs(hero.crests[0].top - hero.crests[1].top)).toBeLessThanOrEqual(1);
  expect(hero.pills).toHaveLength(0);
  expect(Math.abs(hero.categories[0].left - hero.categories[1].left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(hero.categories[0].right - hero.categories[1].right)).toBeLessThanOrEqual(0.5);

  await page.locator('.detail-body').evaluate((el) => {
    el.scrollTop = 320;
  });
  await expect(page.locator('.mini-score')).toBeVisible();
  const route = await page.evaluate(() => {
    const bar = document.querySelector('.detail-route')!.getBoundingClientRect();
    const mini = document.querySelector('.mini-score')!.getBoundingClientRect();
    const center = document.querySelector('.mini-center')!.getBoundingClientRect();
    return {
      barCenter: (bar.left + bar.right) / 2,
      miniCenter: (mini.left + mini.right) / 2,
      scoreCenter: (center.left + center.right) / 2,
      miniRight: mini.right,
      barRight: bar.right,
    };
  });
  expect(Math.abs(route.miniCenter - route.barCenter)).toBeLessThanOrEqual(2);
  expect(Math.abs(route.scoreCenter - route.barCenter)).toBeLessThanOrEqual(2);
  expect(route.miniRight).toBeLessThanOrEqual(route.barRight);
});

test('competition picker names Ligue 1 and suppresses its trigger tooltip while open', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 700 },
    { width: 360, height: 910 },
  ]) {
    await open(page, viewport.width, viewport.height);
    const trigger = page.getByRole('button', { name: /^Competition:/ });
    await expect(trigger).toHaveAttribute('title', /Premier League/);
    await trigger.click();
    await expect(trigger).not.toHaveAttribute('title', /.+/);
    await page.getByRole('option', { name: 'Ligue 1', exact: true }).click();
    await page.getByRole('option', { name: 'Premier League', exact: true }).click();
    await page.keyboard.press('Escape');
    const label = trigger.locator('.competition-trigger-label');
    await expect(label).toHaveText('Ligue 1');
    const fitsWithoutTruncation = await label.evaluate((node) => node.scrollWidth <= node.clientWidth);
    expect(fitsWithoutTruncation).toBe(true);
    await expect(trigger).toHaveAttribute('title', 'Ligue 1 · filter competitions');
  }
});

for (const viewport of [
  { width: 390, height: 700 },
  { width: 360, height: 910 },
]) {
  test(`results align scores near the right edge and equalize draws at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await open(page, viewport.width, viewport.height);
    await page.getByRole('button', { name: 'Results', exact: true }).click();
    await expect(page.locator('.match-card')).toHaveCount(3);

    const drawMetrics = await page.locator('[data-match-id="demo-5"]').evaluate((card) => {
      const cardRect = card.getBoundingClientRect();
      const scoresRect = card.querySelector('.scores')!.getBoundingClientRect();
      const names = [...card.querySelectorAll('.team-name')].map((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, fontWeight: s.fontWeight };
      });
      const lines = [...card.querySelectorAll('.team-line')].map((el) => {
        const r = el.getBoundingClientRect();
        return (r.top + r.bottom) / 2;
      });
      const scoreNums = [...card.querySelectorAll('.scores strong')].map((el) => {
        const r = el.getBoundingClientRect();
        return (r.top + r.bottom) / 2;
      });
      return {
        rightMargin: cardRect.right - scoresRect.right,
        names,
        homeDeltaY: Math.abs(lines[0] - scoreNums[0]),
        awayDeltaY: Math.abs(lines[1] - scoreNums[1]),
      };
    });
    expect(drawMetrics.rightMargin).toBeLessThanOrEqual(36);
    expect(drawMetrics.homeDeltaY).toBeLessThanOrEqual(2);
    expect(drawMetrics.awayDeltaY).toBeLessThanOrEqual(2);
    expect(drawMetrics.names[0]).toEqual(drawMetrics.names[1]);

    const decisive = await page.locator('[data-match-id="demo-8"]').evaluate((card) => {
      const names = [...card.querySelectorAll('.team-name')].map((el) => Number(getComputedStyle(el).fontWeight));
      return { homeWeight: names[0], awayWeight: names[1] };
    });
    expect(decisive.homeWeight).toBeGreaterThan(decisive.awayWeight);
  });

  test(`standings show badges, integrated stars, legend and untruncated short names at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const snapshot = structuredClone(mockSnapshot);
    snapshot.settings = { ...snapshot.settings, favorites: ['359', '393'] };
    await page.setViewportSize(viewport);
    await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, { snapshot });
    await page.addInitScript(() => {
      const orig = (
        window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }
      ).__TAURI_INTERNALS__.invoke;
      (
        window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }
      ).__TAURI_INTERNALS__.invoke = async (command: string, args: unknown) => {
        if (command === 'get_standings') {
          return {
            league: 'premierLeague',
            name: 'Premier League',
            season: '2026-27',
            updatedAt: new Date('2026-10-29T12:00:00Z').toISOString(),
            stale: false,
            error: null,
            rows: [
              ['359', 'Arsenal', 'ARS', 1, 'ucl'],
              ['349', 'Bournemouth', 'BOU', 2, 'ucl'],
              ['393', 'Nottingham Forest', 'NFO', 3, 'ucl'],
              ['384', 'Crystal Palace', 'CRY', 4, 'ucl'],
              ['373', 'Ipswich Town', 'IPS', 5, 'uel'],
              ['388', 'Coventry City', 'COV', 18, 'relegation'],
            ].map(([id, name, short, rank, zone]) => ({
              team: { id, name, short },
              rank,
              played: 12,
              wins: 6,
              draws: 3,
              losses: 3,
              goalsFor: 20,
              goalsAgainst: 14,
              goalDifference: 6,
              points: 21,
              zone,
              form: ['W', 'D', 'L', 'W', 'W'],
            })),
          };
        }
        return orig(command, args);
      };
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Form, oldest to newest, latest last' })).toBeVisible();
    const metrics = await page.locator('.league-table-row').evaluateAll((rows) =>
      rows.map((row) => {
        const name = row.querySelector<HTMLElement>('.lt-name')!;
        const badge = row.querySelector<HTMLElement>('.badge')!.getBoundingClientRect();
        return {
          text: name.textContent?.trim(),
          truncated: name.scrollWidth > name.clientWidth + 1,
          badgeWidth: badge.width,
        };
      }),
    );
    expect(metrics).toHaveLength(6);
    for (const row of metrics) {
      expect(row.truncated, `${row.text} truncated`).toBe(false);
      expect(row.badgeWidth, `${row.text} badge visible`).toBeGreaterThanOrEqual(16);
    }
  });
}
