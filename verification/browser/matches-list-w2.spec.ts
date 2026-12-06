import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

import { installBridge } from './bridge';
import { clubs, defaults } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot, Team } from '../../src/types';

const club = (name: string): Team => {
  const team = clubs.find((candidate) => candidate.name === name);
  if (!team) throw new Error(`Missing bundled club ${name}`);
  return team;
};
const fixture = (id: string, home: string, away: string, kickoff: string): Match => ({
  id,
  league: 'premierLeague',
  competition: 'Premier League',
  home: club(home),
  away: club(away),
  kickoff,
  status: 'scheduled',
  detail: 'Scheduled',
});
const earlyKickoff = '2026-12-02T21:30:00.000Z';
const lateKickoff = '2026-12-02T22:15:00.000Z';
const eightFixtures: Match[] = [
  fixture('w2-city-leeds', 'Manchester City', 'Leeds United', earlyKickoff),
  fixture('w2-liverpool-sunderland', 'Liverpool', 'Sunderland', earlyKickoff),
  fixture('w2-hull-forest', 'Hull City', 'Nottingham Forest', earlyKickoff),
  fixture('w2-chelsea-palace', 'Chelsea', 'Crystal Palace', earlyKickoff),
  fixture('w2-brentford-arsenal', 'Brentford', 'Arsenal', lateKickoff),
  fixture('w2-villa-everton', 'Aston Villa', 'Everton', lateKickoff),
  fixture('w2-newcastle-united', 'Newcastle United', 'Manchester United', lateKickoff),
  fixture('w2-bournemouth-brighton', 'Bournemouth', 'Brighton & Hove Albion', lateKickoff),
];
const snapshotFor = (matches: Match[]): Snapshot => ({
  matches,
  updatedAt: '2026-12-02T09:00:00.000Z',
  settings: {
    ...defaults,
    favorites: [club('Arsenal').id],
    favoriteClubs: { [club('Arsenal').id]: club('Arsenal') },
    onboardingCompleted: true,
    followedOnly: false,
    theme: 'dark',
    timeFormat: '12h',
    competitionView: 'premierLeague',
  },
});
const occurrences = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-02T09:00:00Z') });
  await page.route('https://**/*', (route) => route.abort());
});

test('groups identical kickoffs once and fits two groups of four at the target size', async ({ page }, info) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await installBridge(page, { snapshot: snapshotFor(eightFixtures) });
  await page.goto('/');
  const cards = page.locator('.match-card');
  await expect(cards).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Upcoming' }).locator('.tab-count')).toHaveText('8');
  await expect(page.locator('.group-title')).not.toContainText(/\d+ match/);
  await expect(page.getByRole('group', { name: 'Kick-off 9:30 PM, 4 matches' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Kick-off 10:15 PM, 4 matches' })).toBeVisible();
  const clusteredLayout = await page
    .locator('.match-card.no-clock')
    .first()
    .evaluate((card) => {
      const open = card.querySelector<HTMLElement>('.match-open');
      const teams = card.querySelector<HTMLElement>('.teams');
      if (!open || !teams) throw new Error('clustered card is missing its open button or teams');
      const columns = getComputedStyle(open).gridTemplateColumns;
      return {
        columns,
        columnCount: columns.split(' ').filter(Boolean).length,
        internalClocks: open.querySelectorAll('.fixture-time').length,
        teamsOffset: teams.getBoundingClientRect().left - open.getBoundingClientRect().left,
      };
    });
  expect(clusteredLayout.columnCount, `computed grid columns: ${clusteredLayout.columns}`).toBe(1);
  expect(clusteredLayout.internalClocks).toBe(0);
  expect(clusteredLayout.teamsOffset).toBeLessThanOrEqual(16);

  const readMetrics = async () => {
    const rows = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          id: element.getAttribute('data-match-id'),
          height: rect.height,
          top: rect.top,
          bottom: rect.bottom,
          text: (element as HTMLElement).innerText,
        };
      }),
    );
    const list = await page.locator('.match-list').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        bottom: rect.bottom,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      };
    });
    const fixtureTimeText = (
      await page.locator('.match-list .kickoff-head, .match-list .fixture-time').allInnerTexts()
    ).join('\n');
    return { rows, list, fixtureTimeText };
  };

  await page.screenshot({ path: info.outputPath('matches-list-392x756.png'), animations: 'disabled' });
  const small = await readMetrics();
  await writeFile(info.outputPath('matches-list-392x756-metrics.json'), JSON.stringify(small, null, 2));

  expect(small.rows.map((row) => row.id)).toEqual([
    'w2-city-leeds',
    'w2-liverpool-sunderland',
    'w2-hull-forest',
    'w2-chelsea-palace',
    'w2-brentford-arsenal',
    'w2-villa-everton',
    'w2-newcastle-united',
    'w2-bournemouth-brighton',
  ]);
  for (const row of small.rows) {
    expect(row.height, `${row.id} row height`).toBeGreaterThanOrEqual(52);
    expect(row.height, `${row.id} row height`).toBeLessThanOrEqual(56);
  }
  expect(occurrences(small.fixtureTimeText, /9:30/gi)).toBe(1);
  expect(occurrences(small.fixtureTimeText, /10:15/gi)).toBe(1);
  expect(occurrences(small.fixtureTimeText, /in 12h/g)).toBe(1);
  expect(occurrences(small.fixtureTimeText, /in 13h/g)).toBe(1);
  expect(small.list.scrollHeight).toBeLessThanOrEqual(small.list.clientHeight + 1);
  expect(small.rows.at(-1)?.bottom ?? 0).toBeLessThanOrEqual(small.list.bottom + 1);
  expect(small.list.scrollWidth).toBeLessThanOrEqual(small.list.clientWidth + 1);

  await page.setViewportSize({ width: 600, height: 900 });
  await expect(cards).toHaveCount(8);
  await page.screenshot({ path: info.outputPath('matches-list-600x900.png'), animations: 'disabled' });
  const large = await readMetrics();
  await writeFile(info.outputPath('matches-list-600x900-metrics.json'), JSON.stringify(large, null, 2));
  expect(large.list.scrollWidth).toBeLessThanOrEqual(large.list.clientWidth + 1);
  for (const row of large.rows) {
    expect(row.height, `${row.id} row height at 600px`).toBeGreaterThanOrEqual(52);
    expect(row.height, `${row.id} row height at 600px`).toBeLessThanOrEqual(56);
  }
});

test('keeps counts, filters, live/result rows and enabled states distinct', async ({ page }, info) => {
  const live: Match = {
    ...fixture('w2-live-tottenham-ipswich', 'Tottenham Hotspur', 'Ipswich Town', '2026-12-02T20:00:00.000Z'),
    status: 'live',
    detail: "63'",
    homeScore: 2,
    awayScore: 1,
  };
  const result: Match = {
    ...fixture('w2-result-fulham-hull', 'Fulham', 'Hull City', '2026-12-01T20:00:00.000Z'),
    status: 'fulltime',
    detail: 'Full-time',
    homeScore: 1,
    awayScore: 0,
  };
  const tieFixture = eightFixtures.map((match) =>
    match.id === 'w2-brentford-arsenal' ? { ...match, leg: '2nd leg', aggregate: '2-1' } : match,
  );
  await installBridge(page, { snapshot: snapshotFor([live, ...tieFixture, result]) });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(10);
  const mixedHeights = await page.locator('.match-card').evaluateAll((elements) =>
    elements.map((element) => ({
      id: element.getAttribute('data-match-id'),
      status: element.getAttribute('data-status'),
      height: element.getBoundingClientRect().height,
    })),
  );
  for (const row of mixedHeights) {
    expect(row.height, `${row.id} ${row.status} row height`).toBeGreaterThanOrEqual(52);
    expect(row.height, `${row.id} ${row.status} row height`).toBeLessThanOrEqual(56);
  }
  await expect(page.getByRole('button', { name: 'All' }).locator('.tab-count')).toHaveText('10');
  await expect(page.getByRole('button', { name: 'Upcoming' }).locator('.tab-count')).toHaveText('8');
  await expect(page.getByRole('button', { name: 'Results' }).locator('.tab-count')).toHaveText('1');

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.fixture-time')).toHaveText("63'");
  await expect(page.locator('.scores strong').nth(0)).toHaveText('2');
  await expect(page.locator('.scores strong').nth(1)).toHaveText('1');

  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.fixture-time')).toHaveText('FT');
  await expect(page.getByRole('button', { name: 'Results' }).locator('.tab-count')).toHaveText('1');

  await page.getByRole('button', { name: 'Upcoming', exact: true }).click();
  await expect(page.locator('.match-card')).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Upcoming' }).locator('.tab-count')).toHaveText('8');

  const search = page.getByRole('searchbox', { name: 'Search matches' });
  await search.fill('arsenal');
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'All' }).locator('.tab-count')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Upcoming' }).locator('.tab-count')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Results' }).locator('.tab-count')).toHaveText('0');
  await search.fill('');

  const following = page.getByRole('button', { name: 'Following only', exact: true });
  const readState = () =>
    following.evaluate((element) => {
      const style = getComputedStyle(element);
      return { color: style.color, background: style.backgroundColor, border: style.borderColor };
    });
  const inactive = await readState();
  await following.click();
  await expect.poll(readState).not.toEqual(inactive);
  const enabled = await readState();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card .fav')).toHaveCount(1);

  const alertColor = (name: RegExp) =>
    page.getByRole('button', { name }).evaluate((element) => getComputedStyle(element).color);
  const enabledAlert = await alertColor(/Match alerts: Brentford versus Arsenal/);
  await following.click();
  const inactiveAlert = await alertColor(/Match alerts: Manchester City versus Leeds United/);
  expect(enabledAlert).not.toBe(inactiveAlert);
  await writeFile(
    info.outputPath('filters-and-states-metrics.json'),
    JSON.stringify(
      { mixedHeights, following: { inactive, enabled }, alerts: { inactiveAlert, enabledAlert } },
      null,
      2,
    ),
  );
});

test('day sections meet without a strip, the list has no bottom fade and the shared time heads its group', async ({
  page,
}) => {
  const result = (id: string, home: string, away: string, kickoff: string): Match => ({
    ...fixture(id, home, away, kickoff),
    status: 'fulltime',
    detail: 'Full-time',
    homeScore: 2,
    awayScore: 0,
  });
  await page.setViewportSize({ width: 392, height: 756 });
  await installBridge(page, {
    snapshot: {
      ...snapshotFor([
        ...eightFixtures,
        result('w2-coventry-ipswich', 'Coventry City', 'Ipswich Town', '2026-12-01T20:00:00.000Z'),
        result('w2-arsenal-city', 'Arsenal', 'Manchester City', '2026-11-29T18:30:00.000Z'),
      ]),
      settings: { ...snapshotFor([]).settings, competitionView: 'both', theme: 'light' },
    },
  });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(10);
  const layout = await page.locator('.match-list').evaluate((list) => {
    const sections = [...list.querySelectorAll<HTMLElement>(':scope > section')];
    const seams = sections.slice(1).map((section) => {
      const previous = section.previousElementSibling as HTMLElement;
      return section.getBoundingClientRect().top - previous.getBoundingClientRect().bottom;
    });
    const lastRowBorders = sections.map((section) => {
      const rows = section.querySelectorAll<HTMLElement>('.match-row');
      return getComputedStyle(rows[rows.length - 1]).borderBottomWidth;
    });
    const head = list.querySelector<HTMLElement>('.kickoff-head')!.getBoundingClientRect();
    const firstRow = list.querySelector<HTMLElement>('.kickoff-cluster .match-row')!.getBoundingClientRect();
    const crest = list.querySelector<HTMLElement>('.kickoff-cluster .match-row .badge')!.getBoundingClientRect();
    return {
      fade: getComputedStyle(list, '::after').content,
      seams,
      lastRowBorders,
      headBottom: head.bottom,
      headLeft: head.left,
      headWidth: head.width,
      firstRowTop: firstRow.top,
      firstRowWidth: firstRow.width,
      crestLeft: crest.left,
      listLeft: list.getBoundingClientRect().left,
    };
  });
  expect(layout.fade).toBe('none');
  expect(layout.seams.length).toBeGreaterThan(0);
  for (const seam of layout.seams) expect(Math.abs(seam)).toBeLessThanOrEqual(0.5);
  for (const border of layout.lastRowBorders) expect(border).toBe('0px');
  expect(layout.headBottom).toBeLessThanOrEqual(layout.firstRowTop + 0.5);
  expect(Math.abs(layout.headWidth - layout.firstRowWidth)).toBeLessThanOrEqual(0.5);
  expect(layout.crestLeft - layout.listLeft).toBeLessThanOrEqual(20);
});

test('keeps both club names visible beside a tie tag on compact rows at 320 with 150 percent text', async ({
  page,
}, info) => {
  const tie: Match = {
    ...fixture('w2-tie-tag', 'Newcastle United', 'Brighton & Hove Albion', '2026-12-02T19:00:00.000Z'),
    status: 'halftime',
    detail: 'HT',
    homeScore: 1,
    awayScore: 1,
    leg: '2nd leg',
    aggregate: '3-2',
  };
  const plain: Match = {
    ...fixture('w2-plain-row', 'Everton', 'Fulham', '2026-12-02T20:00:00.000Z'),
    status: 'halftime',
    detail: 'HT',
    homeScore: 0,
    awayScore: 0,
  };
  await page.setViewportSize({ width: 320, height: 700 });
  const base = snapshotFor([tie, plain]);
  await installBridge(page, {
    snapshot: { ...base, settings: { ...base.settings, compact: true, textSize: 150 } },
  });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(2);

  const layout = await page.locator('.match-list').evaluate((list) => {
    const round = (value: number) => Math.round(value * 100) / 100;
    // Width of the laid-out glyphs, so a clipped box cannot pass as a wide one.
    const textWidth = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return round(range.getBoundingClientRect().width);
    };
    const read = (id: string) => {
      const card = list.querySelector<HTMLElement>(`.match-card[data-match-id="${id}"]`)!;
      const teams = card.querySelector<HTMLElement>('.teams')!;
      const tag = card.querySelector<HTMLElement>('.tie-tag');
      return {
        rowHeight: round(card.getBoundingClientRect().height),
        teamsWidth: teams.clientWidth,
        teamsOverflow: teams.scrollWidth - teams.clientWidth,
        columns: getComputedStyle(teams).gridTemplateColumns,
        names: [...card.querySelectorAll<HTMLElement>('.team-name')].map((element) => ({
          name: (element.textContent ?? '').trim(),
          visibleWidth: round(element.getBoundingClientRect().width),
          textWidth: textWidth(element),
        })),
        tag: tag
          ? {
              clientWidth: tag.clientWidth,
              textWidth: textWidth(tag),
              text: (tag.textContent ?? '').trim(),
            }
          : null,
      };
    };
    return { tie: read('w2-tie-tag'), plain: read('w2-plain-row') };
  });
  await page.screenshot({ path: info.outputPath('matches-list-320-150-tie.png'), animations: 'disabled' });
  await writeFile(info.outputPath('matches-list-320-150-tie-metrics.json'), JSON.stringify(layout, null, 2));

  // A tie label may take room from the row, but never enough to hide the clubs.
  expect(layout.tie.names.map((name) => name.name)).toEqual(['Newcastle United', 'Brighton & Hove Albion']);
  for (const name of layout.tie.names) {
    expect(name.visibleWidth, `${name.name} keeps a readable stub of its name`).toBeGreaterThan(20);
    expect(name.textWidth, `${name.name} still has its full name to reveal`).toBeGreaterThan(name.visibleWidth);
  }
  // The label itself stays whole: it may wrap, it may not be cut off.
  expect(layout.tie.tag?.text).toBe('2nd leg · Agg 3-2');
  expect(layout.tie.tag?.textWidth ?? 0).toBeLessThanOrEqual((layout.tie.tag?.clientWidth ?? 0) + 1);
  expect(layout.tie.teamsOverflow).toBeLessThanOrEqual(1);
  // Row heights keep the compact floor, and the tie label only adds its own line.
  expect(layout.plain.rowHeight).toBeGreaterThanOrEqual(63);
  expect(layout.tie.rowHeight).toBeGreaterThanOrEqual(layout.plain.rowHeight);
  expect(layout.tie.rowHeight).toBeLessThanOrEqual(layout.plain.rowHeight + 4);

  // Row actions keep working in the same row.
  const more = page.getByRole('button', { name: /More actions: Newcastle United versus Brighton & Hove Albion/ });
  await more.click();
  await expect(page.getByRole('menu', { name: 'Newcastle United versus Brighton & Hove Albion' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Newcastle United versus Brighton & Hove Albion' })).toHaveCount(0);
});
