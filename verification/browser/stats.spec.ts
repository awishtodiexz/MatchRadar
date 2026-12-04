import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';
import raw from '../../tests/fixtures/summary-brighton-full.json' with { type: 'json' };

const METRICS = [
  'expectedGoals',
  'expectedGoalsNonPenalty',
  'expectedGoalsOnTarget',
  'expectedAssists',
  'bigChanceCreated',
  'bigChanceMissed',
  'totalShots',
  'shotsOnTarget',
  'shotsOffTarget',
  'attemptsIbox',
  'attemptsObox',
  'blockedShots',
  'hitWoodwork',
  'shotPct',
  'penaltyKickGoals',
  'penaltyKickShots',
  'possessionPct',
  'wonCorners',
  'touches',
  'touchesInOppBox',
  'finalThirdEntries',
  'penAreaEntries',
  'totalPasses',
  'accuratePasses',
  'passPct',
  'totalCrosses',
  'accurateCrosses',
  'crossPct',
  'totalLongBalls',
  'accurateLongBalls',
  'longballPct',
  'totalThroughBalls',
  'accurateThroughBalls',
  'successfulFinalThirdPasses',
  'totalFinalThirdPasses',
  'shotAssists',
  'totalContest',
  'wonContest',
  'duels',
  'duelsWon',
  'duelsLost',
  'duelWinPct',
  'aerialsWon',
  'aerialsLost',
  'aerialDuelPct',
  'totalTackles',
  'effectiveTackles',
  'tacklePct',
  'interceptions',
  'totalClearance',
  'effectiveClearance',
  'ballRecovery',
  'possWonAtt3rd',
  'possWonMid3rd',
  'possWonDef3rd',
  'ppda',
  'dispossessed',
  'saves',
  'goalsPrevented',
  'expectedGoalsOnTargetConceded',
  'crossesCaught',
  'punches',
  'accurateKeeperSweeper',
  'foulsCommitted',
  'foulsSuffered',
  'offsides',
  'yellowCards',
  'redCards',
  'secondYellow',
];

const percentageText = (name: string, value: number) => {
  const percent = name === 'possessionPct' ? value : value * 100;
  return `${Number(percent.toFixed(1))}%`;
};

const statistics = raw.teamStatistics.flatMap((team) => {
  const teamId = /teams\/(\d+)/.exec(team.team.$ref)?.[1];
  if (!teamId) throw new Error('Fixture team id missing');
  return team.splits.categories.flatMap((category) =>
    (category.stats ?? [])
      .filter((entry) => METRICS.includes(entry.name))
      .map((entry) => ({
        teamId,
        name: entry.name,
        label: entry.displayName ?? entry.name,
        value: entry.name.endsWith('Pct') ? percentageText(entry.name, entry.value) : entry.displayValue,
      })),
  );
});
if (new Set(statistics.map((entry) => entry.name)).size !== 69)
  throw new Error('Expected the real fixture to supply 69 metrics');

const home = { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' };
const away = { id: '337', name: 'Brentford', short: 'BRE' };
const match: Match = {
  id: 'stats-full-69',
  league: 'premierLeague',
  competition: 'Premier League',
  home,
  away,
  homeScore: 2,
  awayScore: 0,
  kickoff: '2026-10-29T10:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};
const snapshot: Snapshot = {
  ...mockSnapshot,
  updatedAt: '2026-10-29T12:00:00Z',
  matches: [match],
  settings: { ...mockSnapshot.settings, theme: 'dark', favorites: [], favoriteClubs: {} },
};
const summary: MatchSummary = {
  matchId: match.id,
  matchState: 'post',
  updatedAt: '2026-10-29T12:00:00Z',
  stale: false,
  error: null,
  venue: 'American Express Stadium',
  events: [],
  statistics,
  players: [],
};

const phase = process.env.MATCHRADAR_W4_PHASE ?? 'after';
const artifactDir =
  process.env.MATCHRADAR_W4_ARTIFACTS ?? join(process.cwd(), 'verification', 'artifacts', 'targeted-ui', 'w4');
const capture = async (page: Page, name: string) => {
  await mkdir(artifactDir, { recursive: true });
  await page.screenshot({ path: join(artifactDir, `${phase}-${name}.png`), animations: 'disabled' });
};

const crestSvg = (url: string) => {
  const id = /soccer\/500(?:-dark)?\/(\d+)\.png/.exec(url)?.[1] ?? '0';
  const code = id === '331' ? 'BHA' : id === '337' ? 'BRE' : 'PL';
  const hue = id === '331' ? 210 : id === '337' ? 356 : 150;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="18" fill="hsl(${hue} 62% 28%)"/><circle cx="48" cy="48" r="32" fill="none" stroke="white" stroke-opacity=".72" stroke-width="4"/><text x="48" y="56" text-anchor="middle" font-family="Arial" font-size="22" font-weight="700" fill="white">${code}</text></svg>`;
};

const openStats = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Brighton.*Brentford/ }).click();
  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Team statistics' })).toBeVisible();
};

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => {
    const detail = document.querySelector<HTMLElement>('.detail-body');
    return {
      document: document.documentElement.scrollWidth > window.innerWidth,
      detail: detail ? detail.scrollWidth > detail.clientWidth : false,
    };
  });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
  await page.route('https://**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('https://a.espncdn.com/')) {
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: crestSvg(url) });
      return;
    }
    await route.abort();
  });
  await installBridge(page, { snapshot, summary });
});

test('key statistics fit 392x756 with quiet stable team colors and accessible explanations', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openStats(page);
  await capture(page, 'stats-key-392x756');

  await expect(page.getByRole('button', { name: 'Key', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.stats-toolbar button')).toHaveText([
    'Key',
    'All (69)',
    'Match',
    'Attack',
    'Passing',
    'Defending',
    'Goalkeeping',
    'Discipline',
  ]);
  const strip = page.locator('.stats-toolbar');
  await expect
    .poll(() => strip.evaluate((el) => getComputedStyle(el, '::after').backgroundImage))
    .toContain('linear-gradient');
  await strip.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect.poll(() => strip.evaluate((el) => getComputedStyle(el, '::after').backgroundImage)).toBe('none');
  await strip.evaluate((el) => {
    el.scrollLeft = 0;
  });
  const categoryBoxes = await page.locator('.stats-toolbar button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        text: button.textContent,
        left: rect.left,
        right: rect.right,
        top: Math.round(rect.top),
        bottom: rect.bottom,
      };
    }),
  );
  expect(new Set(categoryBoxes.map((box) => box.top)).size).toBe(1);
  expect(categoryBoxes[0].left).toBeGreaterThanOrEqual(0);
  for (const box of categoryBoxes) {
    expect(box.bottom, `${box.text} is visible vertically`).toBeLessThanOrEqual(756);
  }
  expect(await horizontalOverflow(page)).toEqual({ document: false, detail: false });

  const visual = await page.evaluate(() => {
    const row = (label: string) =>
      [...document.querySelectorAll('.stat-row')].find((element) => element.textContent?.includes(label));
    const values = (element: Element | undefined) => {
      if (!element) return [];
      const cells = [...element.children].filter((child) => child.getAttribute('role') === 'cell');
      return [cells[0], cells[cells.length - 1]].filter(Boolean).map((cell) => getComputedStyle(cell).color);
    };
    const shots = row('Shots');
    const fouls = row('Fouls');
    const bar = shots?.querySelector('.bar-away');
    const all = [...document.querySelectorAll('.stats-toolbar button')].find((button) =>
      button.textContent?.includes('All'),
    );
    const value = shots?.querySelector('[role="cell"]');
    return {
      shots: values(shots),
      fouls: values(fouls),
      awayBar: bar ? getComputedStyle(bar).backgroundColor : null,
      valueSize: value ? getComputedStyle(value).fontSize : null,
      count: all?.querySelector('.stats-count') !== null,
      dotted: document.querySelector('.stat-abbr') !== null || document.querySelector('abbr') !== null,
    };
  });
  expect(visual.shots).toHaveLength(2);
  expect(visual.shots[0]).not.toBe(visual.shots[1]);
  expect(visual.fouls[0]).toBe(visual.fouls[1]);
  expect(visual.shots).toContain(visual.fouls[0]);
  expect(visual.awayBar).toBe('rgb(139, 147, 161)');
  expect(Number.parseFloat(visual.valueSize ?? '99')).toBeLessThanOrEqual(15.5);
  expect(visual.count).toBe(true);
  expect(visual.dotted).toBe(false);

  const explain = page.getByRole('button', { name: 'Explain Expected goals (xG)' });
  await expect(explain).toBeVisible();
  await explain.click();
  await expect(page.getByText(/quality of shots a team takes/)).toBeVisible();
});

test('all 69 source metrics survive and Defending is reachable at 392x756', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openStats(page);
  await page.getByRole('button', { name: 'All (69)', exact: true }).click();
  await expect(page.locator('.stat-row')).toHaveCount(69);
  const labels = await page.locator('.stat-row .stat-label').allTextContents();
  expect(new Set(labels).size).toBe(69);
  for (const label of [
    'Expected assists (xA)',
    'Passes per defensive action',
    'Sweeper actions',
    'Second yellow cards',
    'Possession won · defensive third',
  ]) {
    expect(labels).toContain(label);
  }

  await page.getByRole('button', { name: 'Defending', exact: true }).click();
  await capture(page, 'stats-defending-392x756');
  await expect(page.locator('.stat-row')).toHaveCount(20);
  await expect(page.getByRole('row', { name: /Blocked shots/ })).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Passes per defensive action/ })).toHaveCount(1);
  expect(await horizontalOverflow(page)).toEqual({ document: false, detail: false });
});

test('key statistics scale to the largest supported window', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 1100 });
  await openStats(page);
  await capture(page, 'stats-key-600x1100');
  await expect(page.getByRole('button', { name: 'Key', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await horizontalOverflow(page)).toEqual({ document: false, detail: false });
  const bar = await page.locator('.stats-toolbar').evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(bar).toBe(false);
});

test('category chips show no scrollbar and scroll sideways with the mouse wheel', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openStats(page);
  const strip = page.locator('.stats-toolbar');
  expect(await strip.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
  const page0 = await page.locator('.detail-body').evaluate((el) => el.scrollTop);
  await strip.hover();
  await page.mouse.wheel(0, 240);
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await page.locator('.detail-body').evaluate((el) => el.scrollTop)).toBe(page0);
  await page.getByRole('button', { name: 'Discipline', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Discipline', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
