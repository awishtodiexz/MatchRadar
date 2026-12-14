import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { MatchSummary } from '../../src/useMatchSummary';
import type { Match } from '../../src/types';

const match = mockSnapshot.matches[0];
const squad = (teamId: string) =>
  Array.from({ length: 11 }, (_, i) => ({
    teamId,
    name: `Test Player ${i + 1}`,
    position: i === 0 ? 'GK' : i < 5 ? 'CB' : i < 8 ? 'CM' : 'FW',
    starter: true,
    jersey: String(i + 1),
    formationPlace: i + 1,
  }));
const summary: MatchSummary = {
  matchId: match.id,
  updatedAt: '2026-11-08T15:00:00Z',
  stale: false,
  error: null,
  venue: 'Test Stadium',
  attendance: 54000,
  events: Array.from({ length: 18 }, (_, i) => ({
    id: `event-${i}`,
    minute: `${i * 4}'`,
    period: i < 11 ? 1 : 2,
    seconds: i * 240,
    kind: i % 3 === 0 ? 'goal' : i % 3 === 1 ? 'yellow-card' : 'substitution',
    text: `Provider event ${i + 1}: a long match description that must remain readable inside a narrow widget.`,
    teamId: i % 2 ? match.away.id : match.home.id,
  })),
  players: [...squad(match.home.id), ...squad(match.away.id)],
  formations: { [match.home.id]: '4-3-3', [match.away.id]: '4-3-3' },
  statistics: [
    ['possessionPct', 'Possession', '60', '40'],
    ['totalShots', 'Shots', '12', '3'],
    ['shotsOnTarget', 'On target', '6', '2'],
    ['yellowCards', 'Yellow cards', '1', '3'],
  ].flatMap(([name, label, home, away]) => [
    { teamId: match.home.id, name, label, value: home },
    { teamId: match.away.id, name, label, value: away },
  ]),
};

test('fixtures and match details fit the default desktop widget', async ({ page }, info) => {
  const now = new Date('2026-11-08T15:00:00Z');
  await page.clock.setFixedTime(now);
  const completed: Match = { ...match, status: 'fulltime', detail: 'Full-time', kickoff: '2026-11-08T12:00:00Z' };
  const today: Match = { ...mockSnapshot.matches[2], kickoff: '2026-11-08T15:45:00Z' };
  const tomorrow: Match = { ...today, id: 'later', kickoff: '2026-11-09T17:00:00Z' };
  const home = completed.home.id;
  const away = completed.away.id;
  const events: MatchSummary['events'] = [
    { id: 'pre', period: 0, minute: 'Before', seconds: 0, kind: 'pre-match', text: 'Lineups announced.', teamId: null },
    {
      id: 'goal',
      period: 1,
      minute: "12'",
      seconds: 720,
      kind: 'goal',
      text: 'Goal.',
      teamId: home,
      participants: ['Test Player 11', 'Alexis Mac Allister'],
    },
    {
      id: 'og',
      period: 1,
      minute: "23'",
      seconds: 1380,
      kind: 'own-goal',
      text: 'Own goal.',
      teamId: away,
      participants: ['Alexis Mac Allister'],
    },
    {
      id: 'card',
      period: 2,
      minute: "88'",
      seconds: 5280,
      kind: 'yellow-card',
      text: 'Yellow card.',
      teamId: home,
      participants: ['Bench Player'],
    },
    {
      id: 'sub',
      period: 2,
      minute: "63'",
      seconds: 3780,
      kind: 'substitution',
      text: 'Substitution.',
      teamId: home,
      participants: ['Bench Player', 'Test Player 9'],
    },
  ];
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: {
      ...mockSnapshot,
      updatedAt: now.toISOString(),
      matches: [completed, { ...completed, id: 'finished-2', kickoff: '2026-11-08T12:05:00Z' }, today, tomorrow],
    },
    summary: {
      ...summary,
      events,
      players: [
        ...squad(home).map((player, index) => (index === 9 ? { ...player, name: 'Alexis Mac Allister' } : player)),
        ...squad(away),
        { teamId: home, name: 'Bench Player', position: 'CM', starter: false, subbedIn: true, jersey: '15' },
      ],
      substitutions: [{ teamId: home, playerIn: 'Bench Player', playerOut: 'Test Player 9', minute: "63'" }],
      statistics: [
        ['bigChanceCreated', 'Big chances created', '0', '1'],
        ['passPct', 'Pass completion', '81.5%', '89.6%'],
        ['foulsCommitted', 'Fouls', '3', '9'],
      ].flatMap(([name, label, left, right]) => [
        { teamId: home, name, label, value: left },
        { teamId: away, name, label, value: right },
      ]),
    },
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Results', exact: true }).locator('.tab-count')).toHaveText('2');
  await expect(page.getByRole('button', { name: 'All', exact: true }).locator('.tab-count')).toHaveText('4');
  const footer = page.locator('footer');
  await expect(footer.locator('.connection')).not.toHaveClass(/is-live/);
  await expect(footer.locator('.status-copy')).toHaveText(/Updated/i);
  const statusLabel = await footer.locator('.status-copy > span').boundingBox();
  const time = footer.locator('.status-copy time');
  if (await time.count()) {
    const timestamp = await time.boundingBox();
    expect(timestamp?.y).toBe(statusLabel?.y);
  }
  await expect(page.locator('.kickoff-countdown')).toHaveCount(1);
  await expect(page.locator('.kickoff-countdown')).toHaveText('in 45m');
  const fixtures = page.locator('.match-card');
  await expect(fixtures.locator('.fav')).toHaveCount(8);
  for (const status of ['scheduled', 'fulltime']) {
    const crests = fixtures.and(page.locator(`[data-status="${status}"]`)).locator('.team-line .badge');
    const positions = await crests.evaluateAll((badges) => badges.map((badge) => badge.getBoundingClientRect().x));
    expect(new Set(positions).size).toBe(1);
  }
  expect(await fixtures.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-status')))).toEqual([
    'scheduled',
    'scheduled',
    'fulltime',
    'fulltime',
  ]);
  await page.screenshot({ path: info.outputPath('fixtures.png') });

  const openMatch = () =>
    page
      .getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })
      .first()
      .click();
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
  await page.evaluate((snapshot) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: snapshot })), {
    ...mockSnapshot,
    updatedAt: now.toISOString(),
    matches: [completed, mockSnapshot.matches[1], today, tomorrow],
  });
  await expect(footer.locator('.connection')).toHaveClass(/is-live/);
  await openMatch();
  await expect(footer.locator('.connection')).not.toHaveClass(/is-live/);
  const moments = page.getByRole('region', { name: 'Key moments' });
  await expect(moments.locator('.own-goal .football-icon circle')).toHaveCSS('fill', 'rgb(248, 113, 113)');
  await expect(moments.locator('.goal .football-icon circle')).toHaveCSS('fill', 'rgb(243, 246, 247)');
  await expect(moments.locator('.own-goal time')).toHaveCSS('color', 'rgb(248, 113, 113)');
  await expect(moments.getByRole('button', { name: /Commentary/ })).toHaveCount(0);
  await expect(moments.locator('.match-card-icon.card-yellow').first()).toHaveCSS(
    'background-color',
    'rgb(250, 204, 21)',
  );
  await expect(moments.getByText('Own goal for Chelsea')).toBeVisible();
  const momentum = page.getByRole('region', { name: 'Match momentum' });
  await expect(momentum.locator('.momentum-chart')).toHaveText(/0'.*HT.*90/);
  await expect(momentum.getByRole('slider')).toHaveAttribute('aria-label', /Arsenal above, Chelsea below/);
  const subs = page.locator('.moment-subs');
  await expect(subs.locator('.event')).toBeHidden();
  await subs.locator('summary').click();
  await expect(subs.locator('.event')).toBeVisible();
  await subs.locator('summary').click();
  await page.screenshot({ path: info.outputPath('overview.png') });

  await tab('Stats');
  const bar = page.getByRole('row', { name: /Big chances created/ });
  const track = await bar.locator('.stat-bar').boundingBox();
  const awayFill = await bar.locator('.bar-away').boundingBox();
  expect(awayFill!.width).toBeGreaterThan(track!.width * 0.45);
  await expect(bar.locator('.bar-away')).toHaveAttribute('style', /100%/);
  await expect(bar.locator('.bar-home')).toHaveCSS('width', '0px');
  for (const [team, left] of [
    [completed.home.name, true],
    [completed.away.name, false],
  ] as const) {
    const header = (await page.getByRole('columnheader', { name: team }).boundingBox())!;
    expect(left ? header.x : header.x + header.width).toBeCloseTo(left ? track!.x : track!.x + track!.width, 0);
  }
  const passes = page.getByRole('row', { name: /Pass completion/ });
  await expect(passes.locator('.bar-home')).toHaveAttribute('style', /47\.63%/);
  await expect(passes.locator('.bar-away')).toHaveAttribute('style', /52\.37%/);
  await expect(passes).toHaveClass(/away-higher/);
  await page.getByRole('combobox', { name: 'Statistic category' }).selectOption('Discipline');
  await expect(page.getByRole('row', { name: /Fouls/ }).getByRole('cell')).toHaveText(['3', 'Fouls', '9']);
  await page.getByRole('button', { name: /^All/ }).click();
  await page.screenshot({ path: info.outputPath('stats.png') });

  await tab('Lineups');
  const player = page.getByRole('button', { name: /Alexis Mac Allister.*Assist.*Own goal/ });
  await expect(player.locator('.pitch-name')).toHaveText('A. Mac Allister');
  const number = await player.locator('.pitch-shirt').boundingBox();
  const ownGoal = await player.locator('.badge-og').boundingBox();
  // Side-slot design: the own-goal badge sits wholly left of the shirt,
  // inside the shirt's vertical span and bottom-aligned clear of the
  // minute chip and name below. A 14px badge bottom-aligned in a ~30px
  // shirt starts just above its midpoint, so clearance and span
  // containment — not a lower-half top edge — are the design's geometry.
  expect(ownGoal!.x + ownGoal!.width).toBeLessThanOrEqual(number!.x);
  expect(ownGoal!.y).toBeGreaterThanOrEqual(number!.y - 1);
  expect(ownGoal!.y + ownGoal!.height).toBeLessThanOrEqual(number!.y + number!.height + 1);
  expect(ownGoal!.y + ownGoal!.height).toBeGreaterThanOrEqual(number!.y + number!.height - 4);
  await expect(player.locator('.badge-assist')).toBeVisible();
  const assist = (await player.locator('.badge-assist').boundingBox())!;
  expect(assist.x).toBeGreaterThanOrEqual(number!.x + number!.width - 6);
  await expect(page.locator('.lineup-legend')).toContainText('A Assist');
  await expect(player.locator('.pitch-shirt')).toHaveCSS('background-color', 'rgb(225, 2, 9)');
  await expect(page.locator('.lineup-tabs')).toContainText('4-3-3');
  const infoButton = page.getByRole('button', { name: 'About this lineup' });
  await infoButton.click();
  await expect(infoButton).toHaveAttribute('aria-expanded', 'true');
  await infoButton.click();
  await page.screenshot({ path: info.outputPath('lineups.png') });
  const bench = page.locator('.bench-list li').filter({ hasText: 'Bench Player' });
  await expect(bench).toContainText("Yellow card 88'");
  await expect(bench.locator('.card-yellow')).toHaveCSS('background-color', 'rgb(250, 204, 21)');
  await bench.scrollIntoViewIfNeeded();
  await expect(page.locator('.mini-score small')).toHaveText('FT');
  const collapsedRoute = await page.locator('.detail-route').boundingBox();
  expect(collapsedRoute).not.toBeNull();
  expect(collapsedRoute!.y).toBeGreaterThanOrEqual(0);
  expect(collapsedRoute!.height).toBeLessThanOrEqual(38);
  await page.screenshot({ path: info.outputPath('used-substitute.png') });

  await tab('Commentary');
  await expect(page.getByRole('button', { name: 'Newest first' })).toHaveCSS('border-top-style', 'solid');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitemradio', { name: /Goals/ })).toHaveCount(1);
  await expect(page.getByRole('menuitemradio', { name: /VAR/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.commentary .event time').first()).toHaveText("88'");
  await expect(page.locator('.commentary .event time').last()).toHaveText('—');
  await page.screenshot({ path: info.outputPath('commentary.png') });
  await page.getByRole('button', { name: 'Newest first' }).click();
  await page.reload();
  await openMatch();
  await tab('Commentary');
  await expect(page.getByRole('button', { name: 'Oldest first' })).toBeVisible();
  await expect(page.locator('.commentary .event time').first()).toHaveText('—');
});

for (const [width, theme] of [
  [390, 'dark'],
  [320, 'light'],
] as const) {
  test(`unified match layout ${width} ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 700 });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, {
      snapshot: { ...mockSnapshot, settings: { ...mockSnapshot.settings, theme } },
      summary,
    });
    await page.goto('/');
    await page.screenshot({ path: info.outputPath('fixtures.png') });
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    await expect(page.locator('.overview-intro')).toHaveCount(0);
    await expect(page.locator('.match-events .event:visible')).toHaveCount(12);
    await expect(page.getByLabel('Match snapshot')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Full statistics|Match commentary/ })).toHaveCount(0);
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('summary.png') });
    for (const tab of ['Stats', 'Lineups', 'Commentary']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (tab === 'Stats') {
        await expect(page.getByRole('row', { name: /Possession/ })).toContainText('60%');
        await expect(page.getByRole('row', { name: /Possession/ })).toContainText('40%');
      }
      if (tab === 'Lineups') {
        await expect(page.locator('.pitch-shirt')).toHaveCount(11);
        await page.getByRole('tab', { name: /Chelsea/ }).click();
        await expect(page.locator('.pitch-player').first()).toHaveAttribute('title', /Chelsea/);
        await expect(page.locator('.pitch-shirt')).toHaveCount(11);
      }
      if (tab === 'Commentary') await expect(page.locator('.event-list li').first()).toContainText('Provider event 18');
      await page.screenshot({ path: info.outputPath(tab.toLowerCase() + '.png') });
    }
    await page.locator('.detail-body').evaluate((el) => {
      el.scrollTop = 260;
    });
    await expect(page.locator('.mini-score')).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Match centre sections' });
    await expect(tabs).toBeInViewport();
    const top = await tabs.boundingBox();
    expect(top?.y).toBeLessThan(110);
    await page.screenshot({ path: info.outputPath('collapsed.png') });
    await page.getByRole('tab', { name: 'Overview', exact: true }).click();
    await expect(page.locator('.detail-hero')).toBeVisible();
    await expect(page.locator('.mini-score')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ })).toBeFocused();
  });
}

for (const width of [320, 390])
  test(`review regressions remain readable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 700 });
    await page.route('https://**/*', (route) => route.abort());
    const data: MatchSummary = {
      ...summary,
      statistics: [
        { teamId: match.home.id, name: 'possessionPct', label: 'Possession', value: '1' },
        { teamId: match.away.id, name: 'possessionPct', label: 'Possession', value: '99' },
      ],
      players: [
        ...squad(match.home.id).map((player, i) => (i === 5 ? { ...player, position: 'CDM' } : player)),
        {
          teamId: match.home.id,
          name: 'Bench Midfielder',
          position: 'DM',
          starter: false,
          subbedIn: true,
          subbedOut: true,
        },
      ],
      substitutions: [
        { teamId: match.home.id, playerIn: 'Bench Midfielder', playerOut: 'Test Player 6', minute: "60'" },
        { teamId: match.home.id, playerIn: 'Test Player 12', playerOut: 'Bench Midfielder', minute: "80'" },
      ],
    };
    await installBridge(page, { summary: data });
    await page.goto('/');
    await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
    await page.getByRole('tab', { name: 'Stats', exact: true }).click();
    const row = page.getByRole('row', { name: /Possession/ });
    await expect(row).toHaveText('1%Possession99%');
    await expect(row.locator('.bar-away')).toHaveAttribute('style', /99%/);
    await page.screenshot({ path: info.outputPath('low-possession.png') });
    await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
    await page.locator('.lineup-roster summary').click();
    const midfielder = page
      .locator('.lineup-group')
      .filter({ has: page.getByRole('heading', { name: 'Midfielders', exact: true }) });
    await expect(midfielder).toContainText('Test Player 6');
    const bench = page
      .locator('.lineup-list li')
      .filter({ has: page.locator('.bench-name', { hasText: /^Bench Midfielder/ }) });
    await expect(bench.locator('.sub-marker.on')).toHaveAttribute('title', "Substituted on at 60'");
    await expect(bench.locator('.sub-marker.off')).toHaveAttribute('title', "Substituted off at 80'");
    await bench.scrollIntoViewIfNeeded();
    expect(await page.locator('.detail-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('substitute-on-off.png') });
  });
