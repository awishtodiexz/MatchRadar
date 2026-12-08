import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { installBridge } from './bridge';
import { LEAGUES, leagueInfo } from '../../src/leagues';
import { defaults } from '../../src/test-fixtures/fixtures';
import type { Competition, Match, Settings, Snapshot } from '../../src/types';

test.use({ locale: 'en-US', timezoneId: 'Europe/Bucharest', viewport: { width: 391, height: 898 } });

const NOW = '2026-12-06T15:42:00.000Z';
const SHOTS = join('verification', 'artifacts', 'fixture-ordering');

type Side = readonly [id: string, name: string, short: string];
const scheduled = (id: string, league: Competition, kickoff: string, home: Side, away: Side): Match => ({
  id,
  league,
  competition: leagueInfo(league).name,
  home: { id: home[0], name: home[1], short: home[2] },
  away: { id: away[0], name: away[1], short: away[2] },
  kickoff,
  status: 'scheduled',
  detail: 'Scheduled',
});
const played = (match: Match, homeScore: number, awayScore: number, live?: string): Match => ({
  ...match,
  homeScore,
  awayScore,
  status: live ? 'live' : 'fulltime',
  detail: live ?? 'Full-time',
});

const CITY: Side = ['382', 'Manchester City', 'MCI'];

const upcoming = [
  scheduled(
    'betis',
    'laLiga',
    '2026-12-06T20:00:00Z',
    ['1068', 'Atlético Madrid', 'ATM'],
    ['244', 'Real Betis', 'BET'],
  ),
  scheduled('brest', 'ligue1', '2026-12-06T16:15:00Z', ['169', 'Stade Rennais', 'REN'], ['6997', 'Brest', 'BRE']),
  scheduled('nice', 'ligue1', '2026-12-06T19:45:00Z', ['176', 'Marseille', 'OM'], ['2502', 'Nice', 'NICE']),
  scheduled(
    'stuttgart',
    'bundesliga',
    '2026-12-06T16:30:00Z',
    ['268', 'Borussia Mönchengladbach', 'BMG'],
    ['134', 'VfB Stuttgart', 'STU'],
  ),
  scheduled('valencia', 'laLiga', '2026-12-06T17:30:00Z', ['2922', 'Getafe', 'GET'], ['94', 'Valencia', 'VAL']),
  scheduled('parma', 'serieA', '2026-12-06T19:45:00Z', ['103', 'AC Milan', 'MIL'], ['115', 'Parma', 'PAR']),
  scheduled(
    'arsenal',
    'premierLeague',
    '2026-12-06T16:30:00Z',
    ['367', 'Tottenham Hotspur', 'TOT'],
    ['359', 'Arsenal', 'ARS'],
  ),
  scheduled('udinese', 'serieA', '2026-12-06T17:00:00Z', ['111', 'Juventus', 'JUV'], ['118', 'Udinese', 'UDI']),
  scheduled(
    'before-midnight',
    'laLiga',
    '2026-12-06T21:30:00Z',
    ['83', 'Barcelona', 'BAR'],
    ['102', 'Villarreal', 'VIL'],
  ),
  scheduled(
    'after-midnight',
    'premierLeague',
    '2026-12-06T22:15:00Z',
    ['363', 'Chelsea', 'CHE'],
    ['364', 'Liverpool', 'LIV'],
  ),
  scheduled('city-ucl', 'championsLeague', '2026-12-08T20:00:00Z', CITY, ['86', 'Real Madrid', 'RMA']),
];
const todayOrder = [
  'brest',
  'arsenal',
  'stuttgart',
  'udinese',
  'valencia',
  'parma',
  'nice',
  'betis',
  'before-midnight',
];
const upcomingOrder = [...todayOrder, 'after-midnight', 'city-ucl'];

const live = [
  played(
    scheduled(
      'live-later',
      'premierLeague',
      '2026-12-06T15:00:00Z',
      ['362', 'Aston Villa', 'AVL'],
      ['368', 'Everton', 'EVE'],
    ),
    1,
    0,
    "42'",
  ),
  played(
    scheduled(
      'live-earlier',
      'bundesliga',
      '2026-12-06T14:30:00Z',
      ['124', 'Borussia Dortmund', 'DOR'],
      ['131', 'Bayer Leverkusen', 'B04'],
    ),
    2,
    1,
    "68'",
  ),
];
const results = [
  played(
    scheduled(
      'leeds',
      'premierLeague',
      '2026-12-05T15:00:00Z',
      ['357', 'Leeds United', 'LEE'],
      ['373', 'Ipswich Town', 'IPS'],
    ),
    2,
    1,
  ),
  played(
    scheduled('osasuna', 'laLiga', '2026-12-06T13:00:00Z', ['97', 'Osasuna', 'OSA'], ['3751', 'Elche', 'ELC']),
    2,
    0,
  ),
  played(scheduled('brentford-city', 'premierLeague', '2026-12-05T20:00:00Z', ['337', 'Brentford', 'BRE'], CITY), 1, 1),
  played(
    scheduled('genoa', 'serieA', '2026-12-06T11:30:00Z', ['3263', 'Genoa', 'GEN'], ['239', 'Torino', 'TOR']),
    2,
    2,
  ),
  played(scheduled('lyon', 'ligue1', '2026-12-05T20:00:00Z', ['167', 'Lyon', 'LYON'], ['166', 'Lille', 'LILL']), 0, 3),
  played(
    scheduled(
      'leipzig',
      'bundesliga',
      '2026-12-05T17:30:00Z',
      ['11420', 'RB Leipzig', 'RBL'],
      ['125', 'Eintracht Frankfurt', 'SGE'],
    ),
    3,
    1,
  ),
  played(
    scheduled(
      'inter',
      'championsLeague',
      '2026-12-05T22:30:00Z',
      ['110', 'Inter Milan', 'INT'],
      ['160', 'Paris Saint-Germain', 'PSG'],
    ),
    1,
    2,
  ),
];
const resultsOrder = ['osasuna', 'genoa', 'inter', 'brentford-city', 'lyon', 'leipzig', 'leeds'];

const snapshot = (settings: Partial<Settings> = {}, matches = [...results, ...upcoming, ...live]): Snapshot => ({
  matches,
  leagueStatus: Object.fromEntries(LEAGUES.map(({ slug }) => [slug, { updatedAt: NOW, fixtureUpdatedAt: NOW }])),
  updatedAt: NOW,
  fixtureUpdatedAt: NOW,
  settings: {
    ...defaults,
    favorites: [CITY[0]],
    favoriteClubs: { [CITY[0]]: { id: CITY[0], name: CITY[1], short: CITY[2] } },
    theme: 'light',
    competitionView: 'all',
    ...settings,
  },
});
const open = async (page: Page, state = snapshot()) => {
  await installBridge(page, { snapshot: state });
  await page.goto('/');
  await expect(page.locator('.match-card').first()).toBeVisible();
};
const tab = (page: Page, name: string) => page.locator('.fixture-tabs button', { hasText: name }).click();
const rowIds = (page: Page) =>
  page.locator('.match-card').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-match-id')));
const dayHeadings = (page: Page) => page.locator('.match-list > section > .group-title').allInnerTexts();
const row = (page: Page, id: string) => page.locator(`.match-card[data-match-id="${id}"]`);
const setGrouping = async (page: Page, name: 'Kick-off time' | 'Competition') => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  const option = page.getByRole('group', { name: 'Group matches by' }).getByRole('button', { name });
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.match-list')).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(NOW) });
  await page.route('https://**/*', (route) => route.abort());
});

test('orders upcoming fixtures of all six competitions by kick-off inside each local day', async ({ page }) => {
  await open(page);
  await tab(page, 'Upcoming');
  expect(await rowIds(page)).toEqual(upcomingOrder);
  expect(await dayHeadings(page)).toEqual(['TODAY, DEC 6', 'TOMORROW, DEC 7', 'TUESDAY, DEC 8']);
  await expect(page.locator('.competition-group-title')).toHaveCount(0);
  for (const match of upcoming)
    await expect(row(page, match.id).locator('.competition-tag')).toHaveText(leagueInfo(match.league!).name);
  const dayOf = (id: string) => row(page, id).locator('xpath=ancestor::section[1]').locator('.group-title').innerText();
  expect(await dayOf('before-midnight')).toBe('TODAY, DEC 6');
  expect(await dayOf('after-midnight')).toBe('TOMORROW, DEC 7');
  await expect(row(page, 'after-midnight').locator('.fixture-time > span').first()).toHaveText(/^12:15\sAM$/);
});

test('keeps simultaneous kick-offs in the same order however the feed sends them', async ({ page }) => {
  await open(page, snapshot({}, [...upcoming].reverse()));
  await tab(page, 'Upcoming');
  expect(await rowIds(page)).toEqual(upcomingOrder);
});

test('keeps live matches first, then upcoming, then results newest first in All', async ({ page }) => {
  await open(page);
  expect(await rowIds(page)).toEqual(['live-earlier', 'live-later', ...upcomingOrder, ...resultsOrder]);
  expect((await dayHeadings(page))[0]).toBe('LIVE NOW');
  await tab(page, 'Results');
  expect(await rowIds(page)).toEqual(resultsOrder);
  await page.locator('.match-open').first().click();
  await page.getByRole('button', { name: /^Next match/ }).click();
  await expect(page.locator('.match-centre')).toContainText('Genoa');
});

test('moves the after-midnight fixture to Today when the local day rolls over', async ({ page }) => {
  await open(
    page,
    snapshot(
      {},
      upcoming.filter((match) => match.id.endsWith('midnight')),
    ),
  );
  expect(await dayHeadings(page)).toEqual(['TODAY, DEC 6', 'TOMORROW, DEC 7']);
  await page.clock.fastForward('06:20:00');
  await expect.poll(() => dayHeadings(page)).toEqual(['YESTERDAY, DEC 6', 'TODAY, DEC 7']);
  expect(await rowIds(page)).toEqual(['before-midnight', 'after-midnight']);
});

for (const { id: league, name } of LEAGUES)
  test(`shows ${name} alone without competition identifiers`, async ({ page }) => {
    await open(page, snapshot({ competitionView: league }));
    const own = new Set([...results, ...upcoming, ...live].filter((m) => m.league === league).map((m) => m.id));
    expect(await rowIds(page)).toEqual(
      ['live-earlier', 'live-later', ...upcomingOrder, ...resultsOrder].filter((id) => own.has(id)),
    );
    await expect(page.locator('.competition-tag, .competition-group-title')).toHaveCount(0);
  });

test('groups by competition on request and remembers the choice', async ({ page }) => {
  await open(page);
  await tab(page, 'Upcoming');
  await setGrouping(page, 'Competition');
  await expect(page.locator('.competition-tag')).toHaveCount(0);
  expect(
    await page.locator('.match-list > section').first().locator('.competition-group-title').allInnerTexts(),
  ).toEqual(['PREMIER LEAGUE', 'LA LIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1']);
  expect((await rowIds(page)).slice(0, 4)).toEqual(['arsenal', 'valencia', 'betis', 'before-midnight']);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __MATCHRADAR_BRIDGE_STATS__: { lastSavedSettings: Settings } })
          .__MATCHRADAR_BRIDGE_STATS__.lastSavedSettings.fixtureGrouping,
    ),
  ).toBe('competition');
  await setGrouping(page, 'Kick-off time');
  expect(await rowIds(page)).toEqual(upcomingOrder);
});

test('marks a followed club with its star and no row tint in either theme', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await open(page, snapshot({ theme }));
    await tab(page, 'Results');
    const background = (id: string) => row(page, id).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await background('brentford-city')).toBe('rgba(0, 0, 0, 0)');
    expect(await background('brentford-city')).toBe(await background('leeds'));
    await expect(
      row(page, 'brentford-city').locator('.team-line', { hasText: 'Manchester City' }).locator('.fav'),
    ).toBeVisible();
    await expect(page.locator('.match-card .fav')).toHaveCount(1);
  }
});

for (const [timeFormat, kickoff, finished] of [
  ['system', /6:30\sPM/, /10:00\sPM/],
  ['12h', /6:30\sPM/, /10:00\sPM/],
  ['24h', /18:30/, /22:00/],
] as const)
  test(`uses the ${timeFormat} clock in lists and details whatever the theme`, async ({ page }) => {
    for (const theme of ['light', 'dark', 'system'] as const) {
      await open(page, snapshot({ theme, timeFormat }));
      await expect(row(page, 'arsenal').locator('.fixture-time > span').first()).toHaveText(kickoff);
      await row(page, 'arsenal').locator('.match-open').click();
      await expect(page.locator('.detail-score')).toContainText(kickoff);
      await page.getByRole('button', { name: 'Back to matches' }).click();
      await row(page, 'brentford-city').locator('.match-open').click();
      await expect(page.locator('.detail-date')).toContainText(finished);
    }
  });

test('changes visible kick-offs with the clock setting and never with the theme setting', async ({ page }) => {
  await open(page);
  const kickoffs = () => page.locator('.match-card[data-status="scheduled"] .fixture-time > span').allInnerTexts();
  const choose = async (group: string, name: string) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const option = page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Back to matches' }).click();
    await expect(page.locator('.match-list')).toBeVisible();
  };
  const before = await kickoffs();
  expect(before[0]).toMatch(/^6:15\sPM$/);
  await choose('Theme', 'Dark');
  expect(await kickoffs()).toEqual(before);
  await choose('Clock format', '24h');
  expect((await kickoffs())[0]).toBe('18:15');
  await choose('Theme', 'Light');
  expect((await kickoffs())[0]).toBe('18:15');
});

test('keeps long names, tags and countdowns inside the row at narrow and enlarged sizes', async ({ page }) => {
  for (const { width, textSize, compact } of [
    { width: 391, textSize: 100, compact: false },
    { width: 391, textSize: 100, compact: true },
    { width: 320, textSize: 100, compact: false },
    { width: 320, textSize: 150, compact: true },
    { width: 600, textSize: 150, compact: false },
  ] as const) {
    await page.setViewportSize({ width, height: 898 });
    await open(page, snapshot({ textSize, compact }));
    const broken = await page.locator('.match-card').evaluateAll((rows) =>
      rows.flatMap((element) => {
        const card = element.getBoundingClientRect();
        const time = element.querySelector('.fixture-time')!.getBoundingClientRect();
        const teams = element.querySelector('.teams')!.getBoundingClientRect();
        const parts = [...element.querySelectorAll('.fixture-time > *')].map((part) => part.getBoundingClientRect());
        const inside = parts.every(
          (part) =>
            part.top >= card.top - 0.5 &&
            part.bottom <= card.bottom + 0.5 &&
            part.left >= time.left - 0.5 &&
            part.right <= time.right + 0.5,
        );
        const tooTight = [...element.querySelectorAll('.team-name')].some(
          (name) => name.clientWidth < 60 && name.scrollWidth > name.clientWidth,
        );
        return inside && time.left >= teams.right && !tooTight ? [] : [element.getAttribute('data-match-id')];
      }),
    );
    expect(broken, `${width}px at ${textSize}%${compact ? ' compact' : ''}`).toEqual([]);
    const list = page.locator('.match-list');
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

for (const theme of ['light', 'dark'] as const)
  test(`captures the ${theme} theme at 391 × 898`, async ({ page }) => {
    await mkdir(SHOTS, { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: join(SHOTS, `${theme}-${name}.png`), animations: 'disabled' });
    await open(page, snapshot({ theme }));
    await shot('all');
    await tab(page, 'Upcoming');
    await shot('upcoming-by-kickoff');
    await tab(page, 'Results');
    await shot('results-by-kickoff');
    await row(page, 'brentford-city').locator('.match-open').click();
    await expect(page.locator('.match-centre')).toBeVisible();
    await shot('match-details');
    await page.getByRole('button', { name: 'Back to matches' }).click();
    await setGrouping(page, 'Competition');
    await tab(page, 'Upcoming');
    await shot('upcoming-by-competition');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await shot('settings');
    await open(page, snapshot({ theme, competitionView: 'laLiga' }));
    await shot('la-liga-only');
  });
