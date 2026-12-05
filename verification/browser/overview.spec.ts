import { test, expect } from '@playwright/test';
import raw from '../../tests/fixtures/summary-everton.json' with { type: 'json' };
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const sides = raw.header.competitions[0].competitors;
const home = sides.find((side) => side.homeAway === 'home')!,
  away = sides.find((side) => side.homeAway === 'away')!;
const team = (side: typeof home) => ({ id: side.team.id, name: side.team.displayName, short: side.team.abbreviation });
const match: Match = {
  id: '401879242',
  home: team(home),
  away: team(away),
  homeScore: Number(home.score),
  awayScore: Number(away.score),
  status: 'fulltime',
  detail: 'Full-time',
  league: 'premierLeague',
  competition: 'Premier League',
  kickoff: raw.header.competitions[0].date,
};
const summary: MatchSummary = {
  matchId: match.id,
  venue: null,
  updatedAt: '2026-11-08T17:00:00Z',
  stale: false,
  error: null,
  events: raw.keyEvents
    .filter((e) => e.text)
    .map((e) => ({
      id: e.id,
      minute: e.clock.displayValue,
      period: e.period.number,
      seconds: e.clock.value,
      kind: e.type.type,
      text: e.text ?? '',
      teamId: e.team?.id ?? null,
      participants: (e.participants ?? []).map((p) => p.athlete.displayName),
      shortText: e.shortText,
    })),
  statistics: raw.boxscore.teams.flatMap((t) =>
    t.statistics.map((s) => ({ teamId: t.team.id, name: s.name, label: s.label, value: s.displayValue })),
  ),
  formations: Object.fromEntries(raw.rosters.map((t) => [t.team.id, t.formation])),
  players: raw.rosters.flatMap((t) =>
    t.roster.map((p) => ({
      teamId: t.team.id,
      name: p.athlete.displayName,
      position: p.position?.abbreviation ?? '',
      jersey: p.jersey,
      starter: p.starter,
      formationPlace: Number(p.formationPlace) || undefined,
      headshot: p.athlete.headshot?.href,
    })),
  ),
};
for (const width of [320, 392, 580])
  test(`Everton overview and numbers ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 580 ? 900 : width === 392 ? 756 : 700 });
    const imageRequests: string[] = [];
    page.on('request', (request) => {
      if (/headshots|thesportsdb/i.test(request.url())) imageRequests.push(request.url());
    });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, { snapshot: { ...mockSnapshot, matches: [match] }, summary });
    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Everton.*Coventry City/ }).click();
    await expect(page.locator('.overview-intro')).toHaveCount(0);
    await expect(page.locator('.overview-timeline .ov-timeline-event')).toHaveCount(6);
    await expect(page.locator('.moment-subs')).toHaveCount(1);
    await expect(page.locator('.moment-subs .event')).toHaveCount(10);
    await expect(page.locator('.overview-timeline .ov-timeline-phase')).toContainText('HT');
    await expect(page.locator('.overview-timeline .ov-timeline-phase')).toContainText('0–0');
    await expect(page.locator('.overview-timeline')).not.toContainText('FT ·');
    await expect(page.locator('.ov-score-chip').last()).toHaveText('3–1');
    const statsBeforeMoments = await page.locator('[aria-label="Key stats snapshot"]').evaluate((stats) => {
      const moments = document.querySelector('[aria-label="Key moments"]');
      return moments ? Boolean(stats.compareDocumentPosition(moments) & Node.DOCUMENT_POSITION_FOLLOWING) : false;
    });
    expect(statsBeforeMoments).toBe(true);
    const pressure = page.locator('.pressure-strip');
    const clearance = await pressure.evaluate((strip) => {
      const axis = strip.querySelector('.pressure-zero-line')!.getBoundingClientRect();
      const bounds = (selector: string) =>
        Array.from(strip.querySelectorAll(selector), (el) => el.getBoundingClientRect());
      const home = bounds('.pressure-home');
      const away = bounds('.pressure-away');
      return {
        home: axis.top - Math.max(...home.map((bar) => bar.bottom)),
        away: Math.min(...away.map((bar) => bar.top)) - axis.bottom,
        homeGoals:
          Math.min(...home.map((bar) => bar.top)) -
          Math.max(...bounds('.pressure-goal.is-home').map((goal) => goal.bottom)),
        awayGoals:
          Math.min(...bounds('.pressure-goal.is-away').map((goal) => goal.top)) -
          Math.max(...away.map((bar) => bar.bottom)),
      };
    });
    for (const gap of Object.values(clearance)) {
      expect(Number.isFinite(gap)).toBe(true);
      expect(gap).toBeGreaterThan(0);
    }
    await pressure.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('pressure.png') });
    await expect(page.locator('.pressure-card .pressure-explain')).toHaveCount(0);
    await page.locator('summary').filter({ hasText: 'Substitutions' }).click();
    await expect(page.getByText("Jake O'Brien", { exact: true })).toBeVisible();
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('summary.png') });
    await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Commentary', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.event-kind').filter({ hasText: 'Substitution' }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
    await expect(page.locator('.pitch-player img')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /photos|Use numbers/ })).toHaveCount(0);
    await expect(page.locator('.pitch-shirt')).toHaveCount(11);
    await page.locator('.lineup-pitch').scrollIntoViewIfNeeded();
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('lineups.png') });
    await expect(page.locator('.lineup-list img')).toHaveCount(0);
    expect(imageRequests).toEqual([]);
  });

for (const [width, theme] of [
  [320, 'light'],
  [390, 'dark'],
] as const)
  test(`Overview match states ${width} ${theme}`, async ({ page }, info) => {
    // Reproduce the score and scorers in the user's supplied screenshot.
    const live: Match = {
      ...match,
      id: '401879240',
      status: 'live',
      detail: '8′',
      home: { id: '360', name: 'Manchester United', short: 'MUN' },
      away: { id: '362', name: 'Aston Villa', short: 'AVL' },
      homeScore: 0,
      awayScore: 2,
    };
    const liveSummary: MatchSummary = {
      ...summary,
      matchId: live.id,
      venue: 'Old Trafford',
      events: [],
      players: [],
      formations: {},
      scorers: [
        { teamId: '362', teamName: 'Aston Villa', name: 'Alysson', minute: "1'", penalty: false, ownGoal: false },
        {
          teamId: '362',
          teamName: 'Aston Villa',
          name: 'Nicolas Jackson',
          minute: "4'",
          penalty: false,
          ownGoal: false,
        },
      ],
      statistics: [
        ['expectedGoals', '0.05', '0.42'],
        ['possessionPct', '20.6', '79.4'],
        ['totalShots', '0', '3'],
        ['shotsOnTarget', '0', '3'],
      ].flatMap(([name, home, away]) => [
        { teamId: '360', name, label: name, value: home },
        { teamId: '362', name, label: name, value: away },
      ]),
    };
    await page.setViewportSize({ width, height: 760 });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, {
      snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, theme }, matches: [live] },
      summary: liveSummary,
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Manchester United.*Aston Villa/ }).click();
    await expect(page.locator('.overview-intro')).toHaveCount(0);
    await expect(page.getByText('Nicolas Jackson', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Match snapshot')).toHaveCount(0);
    await expect(page.locator('[aria-label="Key stats snapshot"]')).toContainText('xG');
    await expect(page.locator('[aria-label="Key stats snapshot"]')).toContainText('Possession');
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('live-overview.png') });
    await page.getByRole('tab', { name: 'Stats', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Stats', exact: true })).toHaveAttribute('aria-selected', 'true');
    await installBridge(page, {
      snapshot: {
        ...mockSnapshot,
        settings: { ...mockSnapshot.settings, theme },
        matches: [{ ...live, status: 'scheduled', homeScore: null, awayScore: null }],
      },
      summary: {
        ...liveSummary,
        scorers: [],
        statistics: [],
        form: { '360': [{ opponent: 'Aston Villa', opponentId: '362', result: 'W', score: '2-0', atHome: true }] },
      },
    });
    await page.reload();
    await page.getByRole('button', { name: /Match details:.*Manchester United.*Aston Villa/ }).click();
    await expect(page.getByRole('heading', { name: 'Match information' })).toBeVisible();
    await expect(page.getByLabel('Win against Aston Villa, 2–0')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Stats/ })).toBeDisabled();
    await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.screenshot({ path: info.outputPath('prematch-overview.png') });
    await installBridge(page, {
      snapshot: {
        ...mockSnapshot,
        settings: { ...mockSnapshot.settings, theme },
        matches: [{ ...live, scoreStale: true }],
      },
      details: 'error',
    });
    await page.reload();
    await page.getByRole('button', { name: /Match details:.*Manchester United.*Aston Villa/ }).click();
    await expect(page.locator('.detail-status')).toContainText('Saved');
    await expect(page.getByRole('button', { name: 'Retry details' })).toBeVisible();
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('unavailable-overview.png') });
  });

test('a completed match only shows form played before its kickoff', async ({ page }) => {
  const earlier = {
    opponent: 'Earlier club',
    opponentId: 'early',
    date: '2026-10-01T12:00:00Z',
    result: 'W',
    score: '2-1',
    atHome: true,
  };
  const later = { ...earlier, opponent: 'Later club', opponentId: 'late', date: '2026-12-01T12:00:00Z' };
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [match] },
    summary: { ...summary, form: { [match.home.id]: [earlier, later] } },
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Everton/ }).click();
  await expect(page.locator('.form-row')).toContainText('Earlier club');
  await expect(page.locator('.form-row .form-pills button')).toHaveCount(1);
});

async function textContrast(page: import('@playwright/test').Page, selector: string) {
  return page.evaluate((target) => {
    type Rgba = { r: number; g: number; b: number; a: number };
    const parse = (value: string): Rgba | null => {
      const match = /rgba?\(([^)]+)\)/.exec(value);
      if (!match) return null;
      const parts = match[1].split(/[,/]/).map((part) => Number.parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const luminance = ({ r, g, b }: Rgba) => {
      const channels = [r, g, b].map((value) => {
        const channel = value / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const element = document.querySelector(target);
    if (!element) return null;
    const stack: Rgba[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const background = parse(getComputedStyle(node).backgroundColor);
      if (background && background.a > 0) {
        stack.push(background);
        if (background.a >= 1) break;
      }
    }
    let base: Rgba = { r: 0, g: 0, b: 0, a: 1 };
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      const layer = stack[index];
      base = {
        r: layer.r * layer.a + base.r * (1 - layer.a),
        g: layer.g * layer.a + base.g * (1 - layer.a),
        b: layer.b * layer.a + base.b * (1 - layer.a),
        a: 1,
      };
    }
    const foreground = parse(getComputedStyle(element).color)!;
    const [lighter, darker] = [luminance(foreground), luminance(base)].sort((a, b) => b - a);
    return { ratio: (lighter + 0.05) / (darker + 0.05), color: getComputedStyle(element).color };
  }, selector);
}

const awayGoalLive: Match = {
  ...match,
  id: 'away-goal-live',
  status: 'live',
  detail: "67'",
  homeScore: 0,
  awayScore: 2,
};
const awayGoalSummary: MatchSummary = {
  ...summary,
  matchId: awayGoalLive.id,
  events: [
    {
      id: 'away-1',
      minute: "30'",
      period: 1,
      seconds: 1800,
      kind: 'goal',
      text: 'Goal! Everton 0, Coventry City 1. Scorer (Coventry City) right footed shot.',
      teamId: awayGoalLive.away.id,
      participants: ['Scorer'],
    },
    {
      id: 'away-2',
      minute: "55'",
      period: 2,
      seconds: 3300,
      kind: 'goal',
      text: 'Goal! Everton 0, Coventry City 2. Second scorer (Coventry City) header.',
      teamId: awayGoalLive.away.id,
      participants: ['Second scorer'],
    },
  ],
};

for (const theme of ['dark', 'light'] as const)
  test(`an away goal row keeps readable contrast in the ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, {
      snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, theme }, matches: [awayGoalLive] },
      summary: awayGoalSummary,
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Everton.*Coventry City/ }).click();
    await expect(page.locator('.ov-timeline-event.goal.is-away').first()).toBeVisible();
    const chipSelector = '.ov-timeline-event.goal.is-away .ov-score-chip';
    await expect(page.locator(chipSelector).first()).toBeVisible();
    const chip = await textContrast(page, chipSelector);
    expect(chip).not.toBeNull();
    expect(chip!.ratio).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath(`away-goal-row-${theme}.png`), animations: 'disabled' });
  });

test('a live summary stops the pressure chart at the clock and labels the unplayed time', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [awayGoalLive] },
    summary: awayGoalSummary,
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Everton.*Coventry City/ }).click();
  const card = page.locator('.pressure-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.pressure-bin')).toHaveCount(9);
  await expect(card.locator('.pressure-caption')).toContainText("Chart covers 0'–67'");
  const unplayed = card.locator('.pressure-unplayed');
  await expect(unplayed).toBeVisible();
  const geometry = await card.evaluate((element) => {
    const strip = element.querySelector('.pressure-strip')!.getBoundingClientRect();
    const mask = element.querySelector('.pressure-unplayed')!.getBoundingClientRect();
    const bars = [...element.querySelectorAll('.pressure-bin')].map((bin) => bin.getBoundingClientRect());
    return {
      startsAt: mask.left - strip.left,
      width: mask.width,
      stripWidth: strip.width,
      lastBarRight: Math.max(...bars.map((bar) => bar.right)) - strip.left,
      unplayedLabels: [...element.querySelectorAll('.pressure-axis .is-unplayed')].map((label) => label.textContent),
    };
  });
  expect(geometry.width / geometry.stripWidth).toBeCloseTo(3 / 12, 2);
  expect(geometry.startsAt / geometry.stripWidth).toBeCloseTo(9 / 12, 2);
  expect(geometry.lastBarRight).toBeLessThanOrEqual(geometry.startsAt + 1);
  expect(geometry.unplayedLabels).toEqual(["75'", "90+'"]);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('pressure-live-cutoff.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 320, height: 460 });
  await card.scrollIntoViewIfNeeded();
  expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(card.locator('.pressure-bin')).toHaveCount(9);
  await expect(card.locator('.pressure-caption')).toContainText("Chart covers 0'–67'");
  await page.screenshot({ path: test.info().outputPath('pressure-live-cutoff-320.png'), animations: 'disabled' });
});

test('a thin live summary says there is no pressure to plot yet', async ({ page }) => {
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [{ ...awayGoalLive, id: 'thin', status: 'suspended', detail: 'Suspended' }] },
    summary: { ...awayGoalSummary, matchId: 'thin', events: [] },
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Everton.*Coventry City/ }).click();
  const card = page.getByRole('region', { name: 'Attacking pressure' });
  await expect(card).toContainText('No pressure events in the available match data.');
  await expect(card.locator('.pressure-strip')).toHaveCount(0);
});

test('overview match stats away bars match the overview away accent color', async ({ page }) => {
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [match] }, summary });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Everton.*Coventry City/ }).click();
  const barAway = page.locator('.overview-report .mini-stat-bars .bar-away').first();
  const pressureAway = page.locator('.overview-report .pressure-key-away').first();
  await expect(barAway).toBeVisible();
  await expect(pressureAway).toBeVisible();
  const [barColor, pressureColor] = await Promise.all([
    barAway.evaluate((el) => getComputedStyle(el).backgroundColor),
    pressureAway.evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);
  expect(barColor).toBe(pressureColor);
});
