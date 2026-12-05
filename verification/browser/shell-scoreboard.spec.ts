import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { MatchSummary } from '../../src/useMatchSummary';
import type { Match } from '../../src/types';

const home = { id: '388', name: 'Coventry City', short: 'COV' };
const away = { id: '373', name: 'Ipswich Town', short: 'IPS' };
const match: Match = {
  id: 'shell-coventry-ipswich',
  league: 'premierLeague',
  competition: 'Premier League',
  home,
  away,
  homeScore: 2,
  awayScore: 0,
  kickoff: '2026-12-01T22:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};
const squad = (teamId: string, label: string) =>
  Array.from({ length: 11 }, (_, index) => ({
    teamId,
    name: `${label} player ${index + 1}`,
    position: index === 0 ? 'GK' : index < 5 ? 'CB' : 'FW',
    starter: true,
    jersey: String(index + 1),
    formationPlace: index + 1,
  }));
const summary: MatchSummary = {
  matchId: match.id,
  matchState: 'post',
  updatedAt: '2026-12-02T09:00:00Z',
  stale: false,
  error: null,
  venue: 'Coventry Building Society Arena',
  events: [
    {
      id: 'goal-42',
      minute: "42'",
      period: 1,
      seconds: 2520,
      kind: 'goal',
      text: 'Brandon Thomas-Asante scores.',
      teamId: home.id,
      participants: ['Brandon Thomas-Asante'],
    },
    {
      id: 'card-57',
      minute: "57'",
      period: 2,
      seconds: 3420,
      kind: 'yellow-card',
      text: 'Fatawu Issahaku is shown the yellow card.',
      teamId: away.id,
      participants: ['Fatawu Issahaku'],
    },
    {
      id: 'goal-88',
      minute: "88'",
      period: 2,
      seconds: 5280,
      kind: 'goal',
      text: 'Brandon Thomas-Asante scores again.',
      teamId: home.id,
      participants: ['Brandon Thomas-Asante'],
    },
    {
      id: 'end',
      minute: "90+5'",
      period: 2,
      seconds: 5700,
      kind: 'end-regular-time',
      text: 'Second Half ends, Coventry City 2, Ipswich Town 0.',
      teamId: null,
    },
  ],
  statistics: [
    { teamId: home.id, name: 'expectedGoals', label: 'Expected goals (xG)', value: '2.03' },
    { teamId: away.id, name: 'expectedGoals', label: 'Expected goals (xG)', value: '1.08' },
    { teamId: home.id, name: 'possessionPct', label: 'Possession', value: '46.2%' },
    { teamId: away.id, name: 'possessionPct', label: 'Possession', value: '53.8%' },
  ],
  players: [...squad(home.id, 'Coventry'), ...squad(away.id, 'Ipswich')],
  formations: { [home.id]: '4-2-3-1', [away.id]: '4-2-3-1' },
  scorers: [
    {
      teamId: home.id,
      teamName: home.name,
      name: 'Brandon Thomas-Asante',
      minute: "42'",
      ownGoal: false,
      penalty: false,
    },
    {
      teamId: home.id,
      teamName: home.name,
      name: 'Brandon Thomas-Asante',
      minute: "88'",
      ownGoal: false,
      penalty: false,
    },
  ],
  standings: [
    { teamId: home.id, rank: 14, points: 15, played: 12 },
    { teamId: away.id, rank: 16, points: 12, played: 12 },
  ],
};

const openMatch = async (page: import('@playwright/test').Page) => {
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [match], settings: { ...mockSnapshot.settings, theme: 'dark' } },
    summary,
  });
  await page.goto('/');
  await page.locator(`[data-match-id="${match.id}"] .match-open`).click();
  await expect(page.locator('.detail-hero')).toBeVisible();
};

const box = async (page: import('@playwright/test').Page, selector: string) => {
  const rect = await page.locator(selector).boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
};

test('match shell stays compact, quiet and consistent at the reference size', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openMatch(page);

  expect((await box(page, '.detail-route')).height).toBeLessThanOrEqual(38);
  expect((await box(page, '.detail-hero')).height).toBeLessThanOrEqual(112);
  expect((await box(page, '.match-centre > .centre-tabs')).height).toBeLessThanOrEqual(35);
  expect((await box(page, 'footer')).height).toBeLessThanOrEqual(36);
  await expect(page.locator('.mini-score')).toHaveCount(0);
  await expect(page.locator('.hero-scorers-divider')).toHaveCount(0);
  await expect(page.locator('.detail-hero')).toHaveCSS('border-bottom-width', '0px');

  const scorer = await page.evaluate(() => {
    const name = document.querySelector('.hero-scorers .scorer-name')?.getBoundingClientRect();
    const minutes = document.querySelector('.hero-scorers .scorer-mins')?.getBoundingClientRect();
    return name && minutes ? { nameHeight: name.height, nameBottom: name.bottom, minutesTop: minutes.top } : null;
  });
  expect(scorer).not.toBeNull();
  expect(scorer!.nameHeight).toBeLessThanOrEqual(15);
  expect(Math.abs(scorer!.minutesTop - (scorer!.nameBottom - scorer!.nameHeight))).toBeLessThanOrEqual(15);

  await expect(page.locator('.versus .table-pill')).toHaveCount(0);

  const favorite = await page.evaluate(() => {
    const crest = document.querySelector('.versus .crest-ring')?.getBoundingClientRect();
    const star = document.querySelector('.versus .follow-team')?.getBoundingClientRect();
    return crest && star ? { crestRight: crest.right, starLeft: star.left, starRight: star.right } : null;
  });
  expect(favorite).not.toBeNull();
  expect(favorite!.starLeft).toBeGreaterThanOrEqual(favorite!.crestRight - 0.5);
  expect(favorite!.starLeft - favorite!.crestRight).toBeLessThanOrEqual(2);

  const body = page.locator('.detail-body');
  await body.evaluate((element) => {
    element.scrollTop = 48;
  });
  await expect(page.locator('.mini-score')).toBeVisible();
  await expect(page.locator('.detail-score')).not.toBeInViewport({ ratio: 0.5 });
  const compactRoute = (await box(page, '.detail-route')).height;
  expect(compactRoute).toBeLessThanOrEqual(38);

  await page.getByRole('tab', { name: 'Stats', exact: true }).click();
  await expect(page.locator('.mini-score')).toBeVisible();
  await expect(page.locator('.detail-hero')).not.toBeInViewport();
  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.mini-score')).toBeVisible();
  await expect(page.locator('.detail-hero')).not.toBeInViewport();

  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await expect(page.locator('.mini-score')).toBeVisible();
  await body.evaluate((element) => {
    element.scrollTop = 20;
  });
  await expect(body).toHaveJSProperty('scrollTop', 20);
  await page.waitForTimeout(150);
  await body.hover();
  await page.mouse.wheel(0, -500);
  await expect(page.locator('.detail-hero')).toBeVisible();
  await expect(page.locator('.mini-score')).toHaveCount(0);
});

test('match shell keeps the compact geometry at a larger desktop size', async ({ page }) => {
  await page.setViewportSize({ width: 586, height: 756 });
  await openMatch(page);
  expect((await box(page, '.detail-route')).height).toBeLessThanOrEqual(38);
  expect((await box(page, '.detail-hero')).height).toBeLessThanOrEqual(108);
  expect((await box(page, 'footer')).height).toBeLessThanOrEqual(36);
  expect(await page.locator('.detail-body').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  await page.locator('.detail-body').evaluate((element) => {
    element.scrollTop = 48;
  });
  await expect(page.locator('.mini-score')).toBeVisible();
  await expect(page.locator('.detail-score')).not.toBeInViewport({ ratio: 0.5 });
});

test('key moments put the minute in the middle with home events left and away events right', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openMatch(page);
  const rows = await page.locator('.ov-moments .overview-timeline').evaluate((timeline) => {
    const box = timeline.getBoundingClientRect();
    const centre = (rect: DOMRect) => rect.left + rect.width / 2;
    const phase = timeline.querySelector('.ov-timeline-phase')!;
    const phaseText = phase.querySelector('span')!.getBoundingClientRect();
    const phaseScore = phase.querySelector('strong')!.getBoundingClientRect();
    return {
      middle: box.left + box.width / 2,
      phaseCentre: (phaseText.left + phaseScore.right) / 2,
      events: [...timeline.querySelectorAll(':scope > .ov-timeline-event')].map((row) => {
        const time = row.querySelector('time')!.getBoundingClientRect();
        const copy = row.querySelector('.ov-event-copy')!.getBoundingClientRect();
        return {
          side: row.classList.contains('is-home') ? 'home' : 'away',
          minute: centre(time),
          copyLeft: copy.left,
          copyRight: copy.right,
          timeLeft: time.left,
          timeRight: time.right,
          tint: getComputedStyle(row).backgroundColor,
        };
      }),
    };
  });
  expect(rows.events.map((row) => row.side)).toEqual(expect.arrayContaining(['home', 'away']));
  for (const row of rows.events) {
    expect(Math.abs(row.minute - rows.middle)).toBeLessThanOrEqual(1);
    if (row.side === 'home') expect(row.copyRight).toBeLessThanOrEqual(row.timeLeft);
    else expect(row.copyLeft).toBeGreaterThanOrEqual(row.timeRight);
    expect(row.tint).toBe('rgba(0, 0, 0, 0)');
  }
  expect(Math.abs(rows.phaseCentre - rows.middle)).toBeLessThanOrEqual(1);

  await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
  await expect(page.locator('.lineup-roster summary')).toHaveText('Starting XI details');
});

test('a pre-match lineup tab explains the wait and always scrolls back to the full scoreboard', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await page.route('https://**/*', (route) => route.abort());
  const fixture: Match = {
    ...match,
    id: 'shell-prematch',
    status: 'scheduled',
    detail: 'Scheduled',
    homeScore: undefined,
    awayScore: undefined,
    kickoff: new Date(Date.now() + 8 * 3600000).toISOString(),
  };
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [fixture], settings: { ...mockSnapshot.settings, theme: 'light' } },
    summary: {
      ...summary,
      matchId: fixture.id,
      matchState: 'pre',
      events: [],
      statistics: [],
      players: [],
      formations: {},
      scorers: [],
      venueCity: 'Coventry',
      broadcasts: ['Peacock'],
    },
  });
  await page.goto('/');
  await page.locator(`[data-match-id="${fixture.id}"] .match-open`).click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await expect(page.locator('.versus .table-pill')).toHaveCount(2);
  const facts = await page.locator('.match-information dl').evaluate((list) => {
    const width = list.getBoundingClientRect().width;
    return [...list.children].map((row) => Math.abs(row.getBoundingClientRect().width - width));
  });
  expect(facts.length).toBeGreaterThanOrEqual(3);
  for (const difference of facts) expect(difference).toBeLessThanOrEqual(0.5);

  const body = page.locator('.detail-body');
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator('.mini-score')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Lineups/ })).toBeDisabled();
  await expect(page.locator('.lineup-tabs')).toHaveCount(0);
  await expect(page.locator('.centre-panel')).toContainText('Lineups usually appear about an hour before kick-off.');
  await body.hover();
  await page.mouse.wheel(0, -800);
  await expect(page.locator('.detail-hero')).toBeInViewport();
  await expect(page.locator('.mini-score')).toHaveCount(0);
});

test('scrolling moves the scoreboard with the page instead of resizing it', async ({ page }) => {
  await page.setViewportSize({ width: 392, height: 756 });
  await openMatch(page);
  const body = page.locator('.detail-body');
  const samples: Array<{ top: number; tabs: number; height: number; route: number }> = [];
  for (const top of [0, 10, 20, 30, 40, 50, 60]) {
    await body.evaluate((element, value) => {
      element.scrollTop = value;
    }, top);
    samples.push(
      await body.evaluate((element) => ({
        top: element.scrollTop,
        tabs: element.querySelector('.match-centre > .centre-tabs')!.getBoundingClientRect().top,
        height: element.scrollHeight,
        route: document.querySelector('.detail-route')!.getBoundingClientRect().height,
      })),
    );
  }
  for (const sample of samples.slice(1)) {
    expect(sample.height).toBe(samples[0].height);
    expect(sample.route).toBe(samples[0].route);
    expect(sample.tabs).toBeCloseTo(samples[0].tabs - sample.top, 0);
  }
});
