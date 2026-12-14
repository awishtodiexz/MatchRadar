import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const home = { id: '3307', name: 'Paris FC', short: 'PAR' };
const away = { id: '3275', name: 'Le Mans', short: 'MNS' };

const parisLeMansMatch: Match = {
  id: 'paris-fc-le-mans-0-0',
  league: 'ligue1',
  competition: 'Ligue 1',
  home,
  away,
  homeScore: 0,
  awayScore: 0,
  kickoff: '2026-11-28T19:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};

const parisLeMansSummary: MatchSummary = {
  matchId: parisLeMansMatch.id,
  venue: 'Stade Charléty',
  venueCity: 'Paris, France',
  capacity: 19151,
  matchweek: 14,
  referee: 'Clément Turpin',
  attendance: 14820,
  updatedAt: '2026-11-28T21:05:00Z',
  stale: false,
  error: null,
  events: [
    // First half attacking pressure events (busiest around 38'-45')
    {
      id: 'ev-1',
      minute: "12'",
      period: 1,
      seconds: 720,
      kind: 'shot-off',
      text: 'Attempt missed by Ilan Kebbal (Paris FC).',
      teamId: home.id,
      participants: ['Ilan Kebbal'],
    },
    {
      id: 'ev-2',
      minute: "24'",
      period: 1,
      seconds: 1440,
      kind: 'yellow-card',
      text: 'Zabi Gueu (Paris FC) is shown the yellow card for a bad foul.',
      teamId: home.id,
      participants: ['Zabi Gueu'],
      reason: 'Bad foul',
    },
    {
      id: 'ev-3',
      minute: "31'",
      period: 1,
      seconds: 1860,
      kind: 'corner',
      text: 'Corner, Le Mans.',
      teamId: away.id,
    },
    {
      id: 'ev-4',
      minute: "39'",
      period: 1,
      seconds: 2340,
      kind: 'shot-on',
      text: 'Attempt saved by Nicolas Kocik.',
      teamId: home.id,
      participants: ['Jean-Philippe Krasso'],
    },
    {
      id: 'ev-5',
      minute: "41'",
      period: 1,
      seconds: 2460,
      kind: 'shot-on',
      text: 'Attempt saved by Nicolas Kocik.',
      teamId: home.id,
      participants: ['Ilan Kebbal'],
    },
    {
      id: 'ev-6',
      minute: "43'",
      period: 1,
      seconds: 2580,
      kind: 'corner',
      text: 'Corner, Paris FC.',
      teamId: home.id,
    },
    {
      id: 'ev-7',
      minute: "44'",
      period: 1,
      seconds: 2640,
      kind: 'shot-on',
      text: 'Attempt saved by Nicolas Kocik.',
      teamId: home.id,
      participants: ['Maxime Lopez'],
    },
    // Second half events
    {
      id: 'ev-8',
      minute: "56'",
      period: 2,
      seconds: 3360,
      kind: 'yellow-card',
      text: 'Lassine Sinayoko (Le Mans) is shown the yellow card for a bad foul.',
      teamId: away.id,
      participants: ['Lassine Sinayoko'],
      reason: 'Bad foul',
    },
    {
      id: 'ev-9',
      minute: "62'",
      period: 2,
      seconds: 3720,
      kind: 'shot-on',
      text: 'Attempt saved.',
      teamId: home.id,
      participants: ['Jean-Philippe Krasso'],
    },
    {
      id: 'ev-10',
      minute: "67'",
      period: 2,
      seconds: 4020,
      kind: 'substitution',
      text: 'Substitution, Paris FC. Alimami Gory replaces Ilan Kebbal.',
      teamId: home.id,
      participants: ['Alimami Gory', 'Ilan Kebbal'],
    },
    {
      id: 'ev-11',
      minute: "71'",
      period: 2,
      seconds: 4260,
      kind: 'yellow-card',
      text: 'Jean-Baptiste Christopher-Alexandre (Paris FC) is shown the yellow card for unsporting behaviour.',
      teamId: home.id,
      participants: ['Jean-Baptiste Christopher-Alexandre'],
      reason: 'Unsporting behaviour',
    },
    {
      id: 'ev-12',
      minute: "74'",
      period: 2,
      seconds: 4440,
      kind: 'substitution',
      text: 'Substitution, Le Mans. Dame Gueye replaces Lassine Sinayoko.',
      teamId: away.id,
      participants: ['Dame Gueye', 'Lassine Sinayoko'],
    },
    {
      id: 'ev-13',
      minute: "78'",
      period: 2,
      seconds: 4680,
      kind: 'shot-off',
      text: 'Attempt missed by Dame Gueye (Le Mans).',
      teamId: away.id,
      participants: ['Dame Gueye'],
    },
    {
      id: 'ev-14',
      minute: "83'",
      period: 2,
      seconds: 4980,
      kind: 'substitution',
      text: 'Substitution, Paris FC. Nouha Dicko replaces Jean-Philippe Krasso.',
      teamId: home.id,
      participants: ['Nouha Dicko', 'Jean-Philippe Krasso'],
    },
    {
      id: 'ev-15',
      minute: "88'",
      period: 2,
      seconds: 5280,
      kind: 'shot-on',
      text: 'Attempt saved by Nicolas Kocik.',
      teamId: home.id,
      participants: ['Alimami Gory'],
    },
  ],
  statistics: [
    { teamId: home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.61' },
    { teamId: away.id, name: 'expectedGoals', label: 'Expected goals', value: '0.04' },
    { teamId: home.id, name: 'possessionPct', label: 'Possession', value: '63.0%' },
    { teamId: away.id, name: 'possessionPct', label: 'Possession', value: '37.0%' },
    { teamId: home.id, name: 'totalShots', label: 'Shots', value: '16' },
    { teamId: away.id, name: 'totalShots', label: 'Shots', value: '3' },
    { teamId: home.id, name: 'shotsOnTarget', label: 'On target', value: '8' },
    { teamId: away.id, name: 'shotsOnTarget', label: 'On target', value: '0' },
    { teamId: home.id, name: 'bigChanceCreated', label: 'Big chances created', value: '3' },
    { teamId: away.id, name: 'bigChanceCreated', label: 'Big chances created', value: '0' },
    { teamId: home.id, name: 'wonCorners', label: 'Corners', value: '7' },
    { teamId: away.id, name: 'wonCorners', label: 'Corners', value: '2' },
    { teamId: home.id, name: 'totalPasses', label: 'Passes', value: '542' },
    { teamId: away.id, name: 'totalPasses', label: 'Passes', value: '318' },
    { teamId: home.id, name: 'passPct', label: 'Pass completion', value: '86.2%' },
    { teamId: away.id, name: 'passPct', label: 'Pass completion', value: '74.5%' },
    { teamId: home.id, name: 'foulsCommitted', label: 'Fouls', value: '11' },
    { teamId: away.id, name: 'foulsCommitted', label: 'Fouls', value: '14' },
    { teamId: home.id, name: 'yellowCards', label: 'Yellow cards', value: '2' },
    { teamId: away.id, name: 'yellowCards', label: 'Yellow cards', value: '1' },
    { teamId: home.id, name: 'offsides', label: 'Offsides', value: '0' },
    { teamId: away.id, name: 'offsides', label: 'Offsides', value: '0' },
    { teamId: home.id, name: 'saves', label: 'Saves', value: '0' },
    { teamId: away.id, name: 'saves', label: 'Saves', value: '8' },
  ],
  formations: { [home.id]: '4-3-3', [away.id]: '5-3-2' },
  players: [],
  form: {
    [home.id]: [
      { result: 'W', score: '2-0', opponent: 'Auxerre', opponentId: '101', atHome: true, date: '2026-10-25T18:00:00Z' },
      { result: 'D', score: '1-1', opponent: 'Rennes', opponentId: '102', atHome: false, date: '2026-11-01T18:00:00Z' },
      { result: 'W', score: '3-1', opponent: 'Nantes', opponentId: '103', atHome: true, date: '2026-11-08T18:00:00Z' },
      { result: 'L', score: '0-2', opponent: 'Lens', opponentId: '104', atHome: false, date: '2026-11-15T18:00:00Z' },
      {
        result: 'W',
        score: '2-1',
        opponent: 'Toulouse',
        opponentId: '105',
        atHome: true,
        date: '2026-11-22T18:00:00Z',
      },
    ],
    [away.id]: [
      { result: 'L', score: '1-3', opponent: 'Nice', opponentId: '201', atHome: false, date: '2026-10-25T18:00:00Z' },
      { result: 'D', score: '0-0', opponent: 'Brest', opponentId: '202', atHome: true, date: '2026-11-01T18:00:00Z' },
      { result: 'L', score: '0-1', opponent: 'Lille', opponentId: '203', atHome: false, date: '2026-11-08T18:00:00Z' },
      { result: 'W', score: '1-0', opponent: 'Angers', opponentId: '204', atHome: true, date: '2026-11-15T18:00:00Z' },
      {
        result: 'D',
        score: '2-2',
        opponent: 'Strasbourg',
        opponentId: '205',
        atHome: false,
        date: '2026-11-22T18:00:00Z',
      },
    ],
  },
  leaders: [
    { teamId: home.id, category: 'Shots', name: 'Jean-Philippe Krasso', value: '5' },
    { teamId: away.id, category: 'Shots', name: 'Lassine Sinayoko', value: '2' },
    { teamId: home.id, category: 'Chances', name: 'Ilan Kebbal', value: '4' },
    { teamId: away.id, category: 'Chances', name: 'Jean-Baptiste Christopher-Alexandre', value: '1' },
    { teamId: away.id, category: 'Saves', name: 'Nicolas Kocik', value: '8' },
  ],
};

const snapshot: Snapshot = {
  ...mockSnapshot,
  settings: { ...mockSnapshot.settings, competitionView: 'ligue1' },
  matches: [parisLeMansMatch],
};

test('Paris FC vs Le Mans Overview and Stats capture at 390x700', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, { snapshot, summary: parisLeMansSummary });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Paris FC.*Le Mans/ }).click();
  await expect(page.locator('.overview-report')).toBeVisible();

  // Match summary: concise, non-repetitive
  await expect(page.locator('.overview-story')).toHaveText(
    'Paris FC dominated the chances but failed to convert 1.61 xG.',
  );

  // 0-0 match omits the redundant Goals section
  await expect(page.getByRole('region', { name: 'Goals' })).toHaveCount(0);
  await expect(page.getByText('No goals in this match.')).toHaveCount(0);

  // Key moments: routine boilerplate ("Bad foul") is suppressed while informative reasons remain visible
  await expect(page.locator('.ov-event-detail').first()).toHaveText('Unsporting behaviour');
  await expect(page.locator('.ov-timeline-phase .ov-phase-pill')).toContainText('HT');

  // Match momentum: hover readout and info toggle
  const half = page.locator('.momentum-plot').first();
  await half.scrollIntoViewIfNeeded();
  const box = (await half.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2);
  await expect(page.locator('.momentum-tip')).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page.locator('.momentum-tip')).toHaveCount(0);
  const infoBtn = page.getByRole('button', { name: 'Explain Match momentum' });
  await infoBtn.click();
  await expect(page.locator('.momentum-explanation')).toContainText('Attacking pressure minute by minute');
  await infoBtn.click();

  // Pre-match form: recognizable team names instead of only PAR/MNS
  await expect(page.locator('.form-team strong').nth(0)).toHaveText('Paris FC');
  await expect(page.locator('.form-team strong').nth(1)).toHaveText('Le Mans');

  // Team leaders: Saves shows confirmed 0 vs 8 with comparison bar
  const savesRow = page.locator('.leader-row').filter({ hasText: 'Saves' });
  await expect(savesRow.locator('.leader-value.home')).toHaveText('0');
  await expect(savesRow.locator('.leader-value.away')).toHaveText('8');
  await expect(savesRow.locator('.leader-bar')).toHaveCount(1);

  const outDir = process.env.MATCHRADAR_CAPTURE_DIR;
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    // 1. Top of Overview
    await page.screenshot({ path: join(outDir, '01-overview-top.png') });

    // 2. Scroll past hero (compact scoreboard active, sticky tabs cleanly opaque)
    const body = page.locator('.detail-body');
    await body.evaluate((el) => {
      el.scrollTop = 104;
    });
    await page.waitForTimeout(250);
    await expect(page.locator('.mini-score')).toBeVisible();
    await page.screenshot({ path: join(outDir, '02-overview-scroll-compact.png') });

    // 3. Key moments + Momentum
    const pressure = page.locator('.momentum-card');
    await pressure.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, '03-overview-moments-pressure.png') });

    // 4. Bottom: Match info, Pre-match form, Team leaders
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, '04-overview-bottom-info-form-leaders.png') });

    // 5. Stats view
    await page.getByRole('tab', { name: 'Stats', exact: true }).click();
    await expect(page.locator('.stats-view')).toBeVisible();
    // Verify semantic bar color is applied cleanly in Stats
    const statsAwayColor = await page
      .locator('.stats-view .bar-away')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(statsAwayColor).toMatch(/^rgb\(/);
    await body.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, '05-stats-top.png') });

    await body.evaluate((el) => {
      el.scrollTop = 280;
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(outDir, '06-stats-scrolled.png') });
  }
});

for (const theme of ['light', 'dark'] as const)
  test(`keeps home blue and away orange across match views with neutral figures in ${theme}`, async ({ page }) => {
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, {
      snapshot: { ...snapshot, settings: { ...snapshot.settings, theme } },
      summary: parisLeMansSummary,
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Paris FC.*Le Mans/ }).click();
    const styles = (selector: string, property: 'color' | 'fontWeight') =>
      page
        .locator(selector)
        .evaluateAll((nodes, name) => [...new Set(nodes.map((node) => getComputedStyle(node)[name]))], property);
    await expect(page.locator('.leader-value').first()).toBeVisible();
    const pair = await page
      .locator('.leader-bar')
      .first()
      .evaluate((bar) =>
        ['home', 'away'].map((side) => getComputedStyle(bar.querySelector(`.bar-${side}`)!).backgroundColor),
      );
    const [home, away] = pair.map((color) => color.match(/\d+/g)!.map(Number));
    expect(home[2] - home[0]).toBeGreaterThan(100);
    expect(away[0] - away[2]).toBeGreaterThan(100);
    for (const [index, side] of ['home', 'away'].entries()) {
      await expect(page.locator(`.momentum-wave .is-${side}`).first()).toHaveCSS('stroke', pair[index]);
    }
    const leading = '.leader-value.is-leading';
    const trailing = '.leader-value:not(.is-leading):not(.is-missing)';
    expect(await styles(leading, 'fontWeight')).toEqual(['700']);
    expect(await styles(trailing, 'fontWeight')).toEqual(['400']);
    expect(await styles(leading, 'color')).not.toContain('rgb(34, 197, 94)');
    await page.getByRole('tab', { name: 'Stats' }).click();
    await expect(page.locator('.stat-value-home').first()).toBeVisible();
    await expect(page.locator('.stat-row .bar-home').first()).toHaveCSS('background-color', pair[0]);
    await expect(page.locator('.stat-row .bar-away').first()).toHaveCSS('background-color', pair[1]);
    expect(await styles('.stat-value.is-leading', 'fontWeight')).toEqual(['700']);
    expect(await styles('.stat-value:not(.is-leading):not(.is-missing)', 'fontWeight')).toEqual(['400']);
    await page.getByRole('tab', { name: 'Commentary' }).click();
    for (const [index, side] of ['home', 'away'].entries()) {
      const dot = page.locator(`.commentary .event.${side} .event-team`).first();
      expect(await dot.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe(pair[index]);
    }
  });
