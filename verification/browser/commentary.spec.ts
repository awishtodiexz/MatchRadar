import { test, expect, type Page } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const coventry = { id: '388', name: 'Coventry City', short: 'COV' };
const ipswich = { id: '373', name: 'Ipswich Town', short: 'IPS' };
const match: Match = {
  id: 'commentary-regression',
  league: 'premierLeague',
  competition: 'Premier League',
  home: coventry,
  away: ipswich,
  homeScore: 2,
  awayScore: 0,
  kickoff: '2026-12-01T22:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};
const ev = (
  id: string,
  minute: string,
  period: number,
  seconds: number,
  kind: string,
  text: string,
  teamId: string | null,
  participants?: string[],
): MatchSummary['events'][number] => ({ id, minute, period, seconds, kind, text, teamId, participants });
const summary: MatchSummary = {
  matchId: match.id,
  matchState: 'post',
  updatedAt: '2026-12-02T09:00:00Z',
  stale: false,
  error: null,
  venue: null,
  events: [
    ev('lineups', 'Before', 0, 0, 'pre-match', 'Lineups are announced and players are warming up.', null),
    ev('kickoff', "0'", 1, 0, 'kickoff', 'First Half begins.', null),
    ev(
      'foul-5',
      "5'",
      1,
      300,
      'foul',
      'Maxim De Cuyper (Ipswich Town) wins a free kick in the attacking half.',
      coventry.id,
      ['Gustavo Hamer', 'Maxim De Cuyper'],
    ),
    ev(
      'shot-12',
      "12'",
      1,
      720,
      'shot-off-target',
      'Attempt missed. Zian Flemming (Ipswich Town) header from the centre of the box misses to the right following a corner.',
      ipswich.id,
      ['Zian Flemming'],
    ),
    ev('corner-13', "13'", 1, 780, 'corner-awarded', 'Corner, Ipswich Town. Conceded by Gustavo Hamer.', ipswich.id),
    ev(
      'card-27',
      "27'",
      1,
      1620,
      'yellow-card',
      'Jack Clarke (Ipswich Town) is shown the yellow card for a bad foul.',
      ipswich.id,
      ['Jack Clarke'],
    ),
    ev(
      'goal-42',
      "42'",
      1,
      2520,
      'goal',
      'Goal! Coventry City 1, Ipswich Town 0. Brandon Thomas-Asante (Coventry City) right footed shot from the centre of the box to the bottom right corner. Assisted by Jack Rudoni with a through ball.',
      coventry.id,
      ['Brandon Thomas-Asante', 'Jack Rudoni'],
    ),
    ev('ht', "45'+2'", 1, 2820, 'halftime', 'First Half ends, Coventry City 1, Ipswich Town 0.', null),
    ev('second-half', "46'", 2, 2700, 'start-2nd-half', 'Second Half begins.', null),
    ev(
      'sub-62',
      "62'",
      2,
      3720,
      'substitution',
      'Substitution, Coventry City. Sidiki Cherif replaces Jack Rudoni.',
      coventry.id,
      ['Sidiki Cherif', 'Jack Rudoni'],
    ),
    ev(
      'var-70',
      "70'",
      2,
      4200,
      'var---referee-decision-cancelled',
      'VAR Decision: No penalty Coventry City.',
      coventry.id,
      ['Sidiki Cherif'],
    ),
    ev(
      'shot-75',
      "75'",
      2,
      4500,
      'shot-on-target',
      'Attempt saved. Haji Wright (Coventry City) left footed shot from outside the box is saved in the bottom left corner by Alex Palmer (Ipswich Town). Assisted by Tatsuhiro Sakamoto with a cross.',
      coventry.id,
      ['Haji Wright', 'Tatsuhiro Sakamoto'],
    ),
    ev(
      'unknown-80',
      "80'",
      2,
      4800,
      'uncommon-provider-note',
      'Fourth official has indicated a brief hold in play while the ball is replaced.',
      null,
    ),
    ev(
      'goal-88',
      "88'",
      2,
      5280,
      'goal',
      'Goal! Coventry City 2, Ipswich Town 0. Brandon Thomas-Asante (Coventry City) left footed shot from very close range to the high centre of the goal.',
      coventry.id,
      ['Brandon Thomas-Asante'],
    ),
    ev('ft', "90'+5'", 2, 5700, 'end-regular-time', 'Second Half ends, Coventry City 2, Ipswich Town 0.', null),
  ],
  statistics: [],
  players: [],
};

async function openCommentary(page: Page, width: number, height: number, textSize: 100 | 150 = 100) {
  await page.setViewportSize({ width, height });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [match], settings: { ...mockSnapshot.settings, theme: 'dark', textSize } },
    summary,
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Coventry City.*Ipswich Town/ }).click();
  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.commentary .event').first()).toBeVisible();
}

const geometry = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element | null) => {
      const rect = element?.getBoundingClientRect();
      return rect ? { x: rect.x, y: rect.y, right: rect.right, width: rect.width } : null;
    };
    const body = document.querySelector('.detail-body');
    const chipsElement = document.querySelector('.commentary-filter-chips');
    return {
      overflow: body ? body.scrollWidth - body.clientWidth : 999,
      controls: box(document.querySelector('.commentary-controls')),
      chipsBox: box(chipsElement),
      chips: [...document.querySelectorAll('.commentary-filter-chips button')].map((element) => box(element)),
      chipScroll: chipsElement ? chipsElement.scrollWidth - chipsElement.clientWidth : 999,
      sort: box(document.querySelector('.sort-toggle')),
      rows: [...document.querySelectorAll('.commentary .event')].map((row) => ({
        time: box(row.querySelector('time')),
        icon: box(row.querySelector('.event-icon')),
        body: box(row.querySelector('.event-body')),
        teamRight: row.querySelector('.event-team')?.getBoundingClientRect().right ?? null,
      })),
    };
  });

const expectChipsReachable = (state: Awaited<ReturnType<typeof geometry>>) => {
  expect(state.chipScroll).toBeLessThanOrEqual(1);
  for (const chip of state.chips) {
    expect(chip).not.toBeNull();
    expect(Math.round(chip!.x)).toBeGreaterThanOrEqual(Math.floor(state.chipsBox!.x) - 1);
    expect(Math.ceil(chip!.right)).toBeLessThanOrEqual(Math.ceil(state.chipsBox!.right) + 1);
  }
};

test('commentary formats provider events and keeps single-row filters, sort and columns aligned at 392x756', async ({
  page,
}, info) => {
  await openCommentary(page, 392, 756);
  await expect(page.getByRole('button', { name: 'All (15)' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Key moments/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
  await expect(page.locator('.commentary .event-kind').filter({ hasText: 'Full-time' }).first()).toBeVisible();
  await expect(page.getByText(/Second Half ends, Coventry City 2/)).toHaveCount(0);
  await expect(page.getByText('Sidiki Cherif replaces Jack Rudoni')).toBeVisible();
  await expect(page.getByText('Conceded by Gustavo Hamer.')).toBeVisible();
  const shot = page.locator('.commentary summary').filter({ hasText: 'Haji Wright' });
  const detail = page.getByText(/Assisted by Tatsuhiro Sakamoto with a cross\./);
  await expect(detail).toBeHidden();
  await shot.click();
  await expect(detail).toBeVisible();
  await shot.press('Space');
  await expect(detail).toBeHidden();
  await expect(
    page.getByText('Fourth official has indicated a brief hold in play while the ball is replaced.'),
  ).toBeVisible();
  await expect(page.locator('.commentary .event-team .badge')).toHaveCount(0);
  await expect(page.locator('.commentary .event-team').first()).toHaveText('COV');
  const tags = await page.locator('.commentary .event-team').evaluateAll((teams) =>
    teams.map((team) => {
      const row = team.closest('.event-meta')!.getBoundingClientRect();
      const tag = team.getBoundingClientRect();
      const toggle = team.parentElement!.querySelector('.event-expand')?.getBoundingClientRect();
      return { left: tag.left, top: tag.top - row.top, fits: tag.right <= (toggle?.left ?? row.right) + 1 };
    }),
  );
  expect(new Set(tags.map(({ left }) => left)).size).toBe(1);
  expect(tags.every(({ fits, top }) => fits && Math.abs(top) <= 1)).toBe(true);

  const before = await geometry(page);
  expect(before.overflow).toBe(0);
  expectChipsReachable(before);
  expect(Math.abs((before.sort?.y ?? 0) - (before.chips[0]?.y ?? 99))).toBeLessThanOrEqual(4);
  expect(new Set(before.rows.map((row) => row.time?.right)).size).toBe(1);
  expect(new Set(before.rows.filter((row) => (row.icon?.width ?? 0) > 0).map((row) => row.icon?.x)).size).toBe(1);
  expect(new Set(before.rows.map((row) => row.body?.x)).size).toBe(1);

  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitemradio', { name: /VAR/ })).toBeVisible();
  await page.getByRole('menuitemradio', { name: /Shots/ }).click();
  await expect(page.getByRole('button', { name: 'Shots (2)' })).toBeVisible();
  await expect(page.getByText('2 of 15 events')).toBeVisible();
  await expect(page.locator('.commentary .event')).toHaveCount(2);
  const filtered = await geometry(page);
  expectChipsReachable(filtered);
  expect(Math.abs((filtered.sort?.y ?? 0) - (filtered.chips[0]?.y ?? 99))).toBeLessThanOrEqual(4);
  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByRole('button', { name: 'Newest first' }).click();
  await expect(page.locator('.commentary .event time').first()).toHaveText('—');
  await page.getByRole('button', { name: 'Oldest first' }).click();
  await expect(page.locator('.commentary .event time').first()).toHaveText("90+5'");
  await page.screenshot({ path: info.outputPath('commentary-392x756.png'), animations: 'disabled' });
});

test('commentary uses the wider supported layout without clipping controls at 600x900', async ({ page }, info) => {
  await openCommentary(page, 600, 900);
  const wide = await geometry(page);
  expect(wide.overflow).toBe(0);
  expectChipsReachable(wide);
  expect(Math.abs((wide.sort?.y ?? 0) - (wide.chips[0]?.y ?? 99))).toBeLessThanOrEqual(4);
  const goal = page.locator('.commentary .goal').filter({ hasText: "42'" });
  await expect(goal.locator('.score-chip')).toHaveText('1–0');
  await goal.locator('summary').press('Enter');
  await expect(
    page.getByText(
      'Right footed shot from the centre of the box to the bottom right corner. Assisted by Jack Rudoni with a through ball.',
    ),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('commentary-600x900.png'), animations: 'disabled' });
});

test('commentary totals use displayed incidents and ruled-out goals stay outside Goals', async ({ page }) => {
  const events = [
    ...summary.events,
    ev('same-foul', "27'", 1, 1620, 'foul', 'Foul by Jack Clarke.', ipswich.id, ['Jack Clarke']),
    ev('ruled-out', "78'", 2, 4680, 'goal', 'The goal was disallowed after review.', ipswich.id, ['Ipswich striker']),
  ];
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [match] }, summary: { ...summary, events } });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Coventry City/ }).click();
  await page.getByRole('tab', { name: 'Commentary' }).click();
  const displayed = await page.locator('.commentary .event').count();
  await expect.soft(page.locator('.commentary-filter-chips button').first()).toHaveText(`All (${displayed})`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitemradio', { name: /Goals/ }).click();
  await expect(page.locator('.commentary .event')).toHaveCount(2);
});

test('large text keeps the commentary menu on screen and keyboard selectable', async ({ page }) => {
  await openCommentary(page, 320, 460, 150);
  const more = page.getByRole('button', { name: 'More' });
  await more.press('ArrowDown');
  const items = page.getByRole('menuitemradio');
  await expect(items.first()).toBeFocused();
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.commentary-filter-trigger')).toBeFocused();
});

test('every commentary filter is reachable with an ordinary pointer at the minimum window', async ({ page }, info) => {
  await openCommentary(page, 320, 460);
  const state = await geometry(page);
  expect(state.overflow).toBe(0);
  expectChipsReachable(state);
  expect(Math.abs((state.sort?.y ?? 0) - (state.chips[0]?.y ?? 99))).toBeLessThanOrEqual(4);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitemradio', { name: /Shots/ }).click();
  await expect(page.getByRole('button', { name: 'Shots (2)' })).toBeVisible();
  await expect(page.getByText('2 of 15 events')).toBeVisible();
  await page.screenshot({ path: info.outputPath('commentary-320x460.png'), animations: 'disabled' });
});
