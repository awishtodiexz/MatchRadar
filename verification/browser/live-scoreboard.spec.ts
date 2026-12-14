import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { installBridge, openRowAlerts } from './bridge';
import { LEAGUES, leagueInfo } from '../../src/leagues';
import { defaults } from '../../src/test-fixtures/fixtures';
import type { Competition, Match, Settings, Snapshot } from '../../src/types';

const NOW = '2026-12-06T16:25:00.000Z';
const POLLED = '2026-12-06T16:24:23.000Z';
const IDLE = '2026-12-06T16:20:30.000Z';
const SHOTS = process.env.LIVE_SCOREBOARD_SHOTS ?? join('verification', 'artifacts', 'live-scoreboard');
const CAPTURE_ONLY = !!process.env.LIVE_SCOREBOARD_SHOTS;

test.use({ locale: 'en-US', timezoneId: 'Europe/Bucharest', viewport: { width: 391, height: 898 } });

type Side = readonly [id: string, name: string, short: string];
const match = (
  id: string,
  league: Competition,
  kickoff: string,
  home: Side,
  away: Side,
  state: Partial<Match> = {},
): Match => ({
  id,
  league,
  competition: leagueInfo(league).name,
  home: { id: home[0], name: home[1], short: home[2] },
  away: { id: away[0], name: away[1], short: away[2] },
  kickoff,
  status: 'scheduled',
  detail: 'Scheduled',
  ...state,
});
const playing = (detail: string, homeScore: number, awayScore: number, redCards?: Match['redCards']) => ({
  status: 'live' as const,
  detail,
  homeScore,
  awayScore,
  redCards,
  scoreUpdatedAt: POLLED,
});
const matches = [
  match(
    'athletic',
    'laLiga',
    '2026-12-06T15:15:00Z',
    ['93', 'Athletic Club', 'ATH'],
    ['86', 'Real Madrid', 'RMA'],
    playing("47'", 1, 0, { home: 0, away: 1 }),
  ),
  match(
    'gladbach',
    'bundesliga',
    '2026-12-06T15:30:00Z',
    ['268', 'Borussia Mönchengladbach', 'BMG'],
    ['131', 'Bayer Leverkusen', 'B04'],
    playing("38'", 0, 2, { home: 2, away: 1 }),
  ),
  match(
    'rennes',
    'ligue1',
    '2026-12-06T16:15:00Z',
    ['169', 'Stade Rennais', 'REN'],
    ['6997', 'Brest', 'BRE'],
    playing("10'", 0, 0, { home: 0, away: 0 }),
  ),
  match(
    'spurs',
    'premierLeague',
    '2026-12-06T17:10:00Z',
    ['367', 'Tottenham Hotspur', 'TOT'],
    ['359', 'Arsenal', 'ARS'],
  ),
  match('juve', 'serieA', '2026-12-06T17:30:00Z', ['111', 'Juventus', 'JUV'], ['118', 'Udinese', 'UDI']),
  match(
    'city',
    'championsLeague',
    '2026-12-06T20:45:00Z',
    ['382', 'Manchester City', 'MCI'],
    ['160', 'Paris Saint-Germain', 'PSG'],
  ),
  match('milan', 'serieA', '2026-12-06T14:00:00Z', ['103', 'AC Milan', 'MIL'], ['115', 'Parma', 'PAR'], {
    status: 'fulltime',
    detail: 'FT',
    homeScore: 2,
    awayScore: 1,
    redCards: { home: 1, away: 0 },
  }),
];
const liveLeagues = new Set(matches.filter((m) => m.status === 'live').map((m) => m.league));
const snapshot = (settings: Partial<Settings> = {}, rows = matches): Snapshot => ({
  matches: rows,
  leagueStatus: Object.fromEntries(
    LEAGUES.map(({ id, slug }) => [slug, { updatedAt: liveLeagues.has(id) ? POLLED : IDLE, fixtureUpdatedAt: IDLE }]),
  ),
  updatedAt: POLLED,
  fixtureUpdatedAt: IDLE,
  settings: { ...defaults, favorites: ['86'], competitionView: 'all', timeFormat: '12h', ...settings },
});
const open = async (page: Page, state = snapshot()) => {
  await page.clock.install({ time: new Date(NOW) });
  if (!CAPTURE_ONLY) await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, { snapshot: state });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(state.matches.length);
};
const push = (page: Page, state: Snapshot) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail })), state);
const row = (page: Page, id: string) => page.locator(`.match-card[data-match-id="${id}"]`);
const side = (page: Page, id: string, club: string) => row(page, id).locator('.team-line', { hasText: club });

for (const [theme, width, height] of [
  ['dark', 391, 898],
  ['light', 320, 460],
] as const)
  test(`captures the list, scoreboards and ticker in ${theme} at ${width}x${height}`, async ({ page }) => {
    await mkdir(SHOTS, { recursive: true });
    await page.setViewportSize({ width, height });
    const shot = async (name: string) => {
      if (CAPTURE_ONLY) await page.waitForLoadState('networkidle');
      await page.screenshot({
        path: join(SHOTS, `${name}-${theme}-${width}x${height}.png`),
        animations: 'disabled',
      });
    };
    await open(page, snapshot({ theme }));
    await shot('list');
    await row(page, 'athletic').hover();
    await page.waitForTimeout(200);
    await shot('list-hover');
    await row(page, 'spurs').scrollIntoViewIfNeeded();
    await row(page, 'city').scrollIntoViewIfNeeded();
    await shot('list-upcoming');
    await row(page, 'athletic').locator('.match-open').click();
    await expect(page.locator('.detail-hero')).toBeVisible();
    await shot('details');
    await page.locator('.detail-body').evaluate((body) => {
      (body.lastElementChild as HTMLElement).style.minHeight = '1400px';
      body.scrollTop = 200;
    });
    await expect(page.locator('.mini-score')).toBeVisible();
    await shot('details-compact');
    await page.getByRole('button', { name: 'Back to matches' }).click();
    await page.getByRole('button', { name: 'Ticker mode' }).click();
    await page.setViewportSize({ width, height: 112 });
    await expect(page.locator('.ticker-card')).toBeVisible();
    await shot('ticker');
  });

test.describe('behaviour', () => {
  test.skip(CAPTURE_ONLY, 'screenshots only');

  test('marks every dismissal beside the club in rows, scoreboards and ticker', async ({ page }) => {
    await open(page);
    await expect(side(page, 'athletic', 'Real Madrid').locator('.red-card-mark')).toBeVisible();
    await expect(side(page, 'athletic', 'Athletic Club').locator('.red-card-mark')).toHaveCount(0);
    await expect(side(page, 'gladbach', 'Borussia').locator('.red-card-mark')).toHaveText('2');
    await expect(side(page, 'gladbach', 'Leverkusen').locator('.red-card-mark')).toHaveText('');
    await expect(row(page, 'rennes').locator('.red-card-mark')).toHaveCount(0);
    await expect(row(page, 'milan').locator('.red-card-mark')).toHaveCount(0);
    await expect(row(page, 'athletic').locator('.match-open')).toHaveAccessibleDescription(/Real Madrid 1 red card/);

    await row(page, 'athletic').locator('.match-open').click();
    await expect(page.locator('.versus > :last-child .red-card-mark')).toBeVisible();
    await expect(page.locator('.versus > :first-child .red-card-mark')).toHaveCount(0);
    await page.locator('.detail-body').evaluate((body) => {
      (body.lastElementChild as HTMLElement).style.minHeight = '1400px';
      body.scrollTop = 200;
    });
    await expect(page.locator('.mini-side.away .red-card-mark')).toBeVisible();
    await expect(page.locator('.mini-score')).toHaveAttribute('aria-label', /Real Madrid 1 red card/);
    await page.getByRole('button', { name: 'Ticker mode' }).click();
    await expect(page.locator('.ticker-team.away .red-card-mark')).toBeVisible();
    await expect(page.locator('.ticker-card')).toContainText('Real Madrid 1 red card');
    await page.setViewportSize({ width: 320, height: 112 });
    for (const part of await page.locator('.ticker-freshness > *').all())
      expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test('a card overturned by VAR clears without moving the row', async ({ page }) => {
    await open(page);
    const score = row(page, 'athletic').locator('.scores');
    const before = await score.boundingBox();
    await push(
      page,
      snapshot(
        {},
        matches.map((m) => (m.id === 'athletic' ? { ...m, redCards: { home: 0, away: 0 } } : m)),
      ),
    );
    await expect(row(page, 'athletic').locator('.red-card-mark')).toHaveCount(0);
    expect(await score.boundingBox()).toEqual(before);
  });

  test('the footer reports the live scores on screen, not the idle leagues', async ({ page }) => {
    await open(page);
    const footer = page.locator('footer');
    await expect(footer.locator('.status-copy')).toHaveText(/Live scores updated/);
    await expect(footer.locator('.connection')).toHaveClass(/is-live/);
    await page.getByRole('button', { name: 'Upcoming', exact: true }).click();
    await expect(footer.locator('.status-copy')).toHaveText(/Fixtures updated/);
    await page.getByRole('button', { name: 'Live', exact: true }).click();
    await expect(footer.locator('.status-copy')).toHaveText(/Live scores updated/);

    await page.clock.fastForward('04:00');
    await expect(footer.locator('.status-copy time')).toHaveText('5m ago');
    await expect(footer.locator('.connection')).toHaveClass(/is-stale/);
    const polled = '2026-12-06T16:29:00.000Z';
    await push(
      page,
      snapshot(
        {},
        matches.map((m) => (m.status === 'live' ? { ...m, scoreUpdatedAt: polled } : m)),
      ),
    );
    await expect(footer.locator('.status-copy time')).toHaveCount(0);
    await expect(footer.locator('.connection')).toHaveClass(/is-live/);
  });

  for (const width of [391, 320])
    test(`competition marks and countdowns fit at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 898 });
      await open(page);
      const marks = await page.locator('.fixture-time .competition-tag').evaluateAll((tags) =>
        tags.map((tag) => {
          const mark = tag.getBoundingClientRect();
          const card = tag.closest('.match-open')!.getBoundingClientRect();
          return { left: mark.left, offset: (mark.top + mark.bottom - card.top - card.bottom) / 2 };
        }),
      );
      for (const mark of marks) {
        expect(Math.abs(mark.offset)).toBeLessThanOrEqual(1);
        expect(Math.abs(mark.left - marks[0].left)).toBeLessThanOrEqual(1);
      }
      for (const m of matches) {
        const tag = row(page, m.id).locator('.competition-tag');
        const band = page.locator('.match-list > section', { has: row(page, m.id) }).locator('.group-competition');
        if (await band.count()) {
          await expect(band).toHaveText(new RegExp(`${leagueInfo(m.league!).name}$`));
          await expect(tag).toHaveCount(0);
        } else {
          await expect(tag).toHaveAttribute('title', leagueInfo(m.league!).name);
          expect((await tag.textContent())?.trim(), `${m.id} competition tag shows no league name`).toBe('');
          const mark = await tag.locator('.league-mark').boundingBox();
          expect(mark, `${m.id} competition mark stays very small`).toBeTruthy();
          expect(mark!.width, `${m.id} competition mark width`).toBeLessThanOrEqual(14);
        }
        const fits = await row(page, m.id)
          .locator('.fixture-time')
          .evaluate((time) =>
            [time, ...time.querySelectorAll('.kickoff-countdown')].every(
              (el) => el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).display === 'inline',
            ),
          );
        expect(fits, m.id).toBe(true);
      }
      await expect
        .poll(() =>
          side(page, 'spurs', 'Tottenham Hotspur')
            .locator('.team-name')
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        )
        .toBe(true);
      const heights = await page.locator('.match-card').evaluateAll((cards) => cards.map((card) => card.clientHeight));
      expect(new Set(heights)).toEqual(new Set([50]));
      expect(
        await page
          .locator('.match-card')
          .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-match-id'))),
      ).toEqual(['athletic', 'gladbach', 'rennes', 'spurs', 'juve', 'city', 'milan']);
    });

  test('hovering shows one action area and moves nothing', async ({ page }) => {
    for (const width of [391, 320]) {
      await page.setViewportSize({ width, height: 898 });
      await open(page);
      for (const id of ['athletic', 'rennes', 'spurs', 'milan']) {
        const card = row(page, id);
        const layout = () =>
          card.evaluate((el) =>
            [el, ...el.querySelectorAll('.scores, .competition-tag, .fixture-time, .team-name, .badge')].map((part) => {
              const { x, y, width: w, height: h } = part.getBoundingClientRect();
              return [x, y, w, h];
            }),
          );
        await page.mouse.move(1, 1);
        const rest = await layout();
        await card.hover();
        expect(await layout()).toEqual(rest);
        const more = (await card.locator('.card-more').boundingBox())!;
        const cardBox = (await card.boundingBox())!;
        expect(Math.abs(more.y + more.height / 2 - (cardBox.y + cardBox.height / 2))).toBeLessThanOrEqual(1);
        await expect(card.locator('.card-more')).not.toHaveCSS('opacity', '0');
        await expect(card.locator('.match-row-actions button')).toHaveCount(1);
      }
    }
    await openRowAlerts(page, row(page, 'rennes').locator('.card-more'));
    await page.getByRole('dialog', { name: 'Match alerts' }).getByRole('button', { name: 'On', exact: true }).click();
    await expect(row(page, 'rennes').locator('.card-more')).toHaveAttribute('data-alert-state', 'on');
    await row(page, 'rennes').hover();
    await row(page, 'rennes').locator('.card-more').click();
    await expect(page.getByRole('menuitem', { name: 'Copy score' })).toBeVisible();
    await page.keyboard.press('Escape');
    await row(page, 'rennes').locator('.match-open').click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Open match details' })).toBeVisible();
  });
});
