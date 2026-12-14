import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import raw from '../../tests/fixtures/summary-live-compact.json' with { type: 'json' };
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const longHomeName = 'Jordan Alexander West-Northumberland';
const longAwayName = 'Jean-Philippe Mateta-Batoumbe';
const renamed = new Map([
  ['Maxim De Cuyper', longHomeName],
  ['Kevin Schade', longAwayName],
]);
const sides = raw.header.competitions[0].competitors;
const homeSide = sides.find((side) => side.homeAway === 'home')!;
const awaySide = sides.find((side) => side.homeAway === 'away')!;
const team = (side: typeof homeSide) => ({
  id: side.team.id,
  name: side.team.displayName,
  short: side.team.abbreviation,
});
const match: Match = {
  id: 'lineup-regression-match',
  home: team(homeSide),
  away: team(awaySide),
  homeScore: 4,
  awayScore: 1,
  status: 'fulltime',
  detail: 'Full-time',
  league: 'premierLeague',
  competition: 'Premier League',
  kickoff: '2026-11-08T15:00:00Z',
};
const playerName = (name: string) => renamed.get(name) ?? name;
const players: MatchSummary['players'] = raw.rosters.flatMap((roster) =>
  roster.roster.map((player) => ({
    teamId: roster.team.id,
    name: playerName(player.athlete.displayName),
    position: player.position?.abbreviation ?? '',
    jersey: player.jersey,
    starter: player.starter,
    formationPlace: Number(player.formationPlace) || undefined,
  })),
);
const event = (
  id: string,
  minute: string,
  seconds: number,
  kind: string,
  teamId: string,
  participants: string[],
  text: string,
): MatchSummary['events'][number] => ({
  id,
  minute,
  period: seconds < 2700 ? 1 : 2,
  seconds,
  kind,
  text,
  teamId,
  participants,
});
const summary: MatchSummary = {
  matchId: match.id,
  updatedAt: '2026-11-08T17:00:00Z',
  stale: false,
  error: null,
  venue: null,
  formations: Object.fromEntries(raw.rosters.map((roster) => [roster.team.id, roster.formation])),
  coaches: [
    { teamId: match.home.id, name: 'Home Coach' },
    { teamId: match.away.id, name: 'Away Coach' },
  ],
  players,
  substitutions: [
    { teamId: match.home.id, playerIn: 'Mats Wieffer', playerOut: 'Chema Andrés', minute: "60'" },
    { teamId: match.home.id, playerIn: 'Yankuba Minteh', playerOut: longHomeName, minute: "78'" },
    { teamId: match.home.id, playerIn: 'Georginio Rutter', playerOut: 'Diego Gómez', minute: "83'" },
    { teamId: match.away.id, playerIn: 'Jaidon Anthony', playerOut: longAwayName, minute: "72'" },
    { teamId: match.away.id, playerIn: 'Mikkel Damsgaard', playerOut: 'Vitaly Janelt', minute: "80'" },
  ],
  events: [
    event('home-goal-1', "18'", 1080, 'goal', match.home.id, ['Charalambos Kostoulas', longHomeName], 'Goal.'),
    event('home-goal-2', "37'", 2220, 'goal', match.home.id, ['Charalambos Kostoulas'], 'Goal.'),
    event('home-card-1', "44'", 2640, 'yellow-card', match.home.id, ['Charalambos Kostoulas'], 'Yellow card.'),
    event('home-goal-3', "55'", 3300, 'goal', match.home.id, [longHomeName, 'Diego Gómez'], 'Goal.'),
    event('home-card-2', "62'", 3720, 'yellow-card', match.home.id, [longHomeName], 'Yellow card.'),
    event('away-goal-1', "12'", 720, 'goal', match.away.id, [longAwayName, 'Dango Ouattara'], 'Goal.'),
    event('away-card-1', "30'", 1800, 'yellow-card', match.away.id, ['Igor Thiago'], 'Yellow card.'),
    event('away-card-2', "70'", 4200, 'second-yellow-card', match.away.id, ['Igor Thiago'], 'Second yellow card.'),
  ],
  statistics: [],
};
const artifacts = join(process.cwd(), 'verification', 'artifacts', 'targeted-ui', 'lineups');
const artifact = (name: string) => join(artifacts, name);

async function openLineups(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, {
    snapshot: { ...mockSnapshot, matches: [match], settings: { ...mockSnapshot.settings, theme: 'dark' } },
    summary,
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: new RegExp(`Match details:.*${match.home.name}.*${match.away.name}`) })
    .click();
  await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
  await expect(page.locator('.pitch-player')).toHaveCount(11);
  await page.evaluate(() => document.fonts.ready);
}

async function selectAway(page: Page) {
  await page
    .locator('.lineup-tabs')
    .getByRole('tab', { name: new RegExp(match.away.name) })
    .click();
  await expect(page.getByRole('group', { name: `${match.away.name} starting XI at kick-off` })).toBeVisible();
}

async function capture(page: Page, name: string) {
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: artifact(name), animations: 'disabled' });
}

async function pitchRowCounts(page: Page) {
  return page
    .locator('.pitch-row')
    .evaluateAll((rows) => rows.map((row) => row.querySelectorAll('.pitch-player').length));
}

async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    type Box = { left: number; right: number; top: number; bottom: number };
    const box = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    };
    const overlap = (a: Box, b: Box) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const problems: string[] = [];
    document.querySelectorAll('.pitch-player').forEach((player, playerIndex) => {
      const shirt = player.querySelector('.pitch-shirt');
      if (!shirt) return;
      const shirtBox = box(shirt);
      const insetX = (shirtBox.right - shirtBox.left) * 0.22;
      const insetY = (shirtBox.bottom - shirtBox.top) * 0.22;
      const numberCore: Box = {
        left: shirtBox.left + insetX,
        right: shirtBox.right - insetX,
        top: shirtBox.top + insetY,
        bottom: shirtBox.bottom - insetY,
      };
      const badges = [...player.querySelectorAll('.pitch-shirt-wrap .pitch-badge')].map((badge) => box(badge));
      badges.forEach((badgeBox, badgeIndex) => {
        const area = overlap(numberCore, badgeBox);
        if (area > 0.5) problems.push(`player ${playerIndex} badge ${badgeIndex} obscures jersey number by ${area}`);
      });
      for (let a = 0; a < badges.length; a++)
        for (let b = a + 1; b < badges.length; b++)
          if (overlap(badges[a], badges[b]) > 0.5) problems.push(`player ${playerIndex} badges ${a} and ${b} overlap`);
      const nameEl = player.querySelector('.pitch-name');
      if (nameEl) {
        const nameBox = box(nameEl);
        badges.forEach((badgeBox, badgeIndex) => {
          if (overlap(nameBox, badgeBox) > 0.5)
            problems.push(`player ${playerIndex} badge ${badgeIndex} overlaps player name`);
        });
      }
    });
    const pitch = document.querySelector('.lineup-pitch');
    const pitchBox = pitch ? box(pitch) : null;
    document.querySelectorAll('.pitch-name').forEach((name, index) => {
      const nameBox = box(name);
      if (pitchBox && (nameBox.left < pitchBox.left - 0.5 || nameBox.right > pitchBox.right + 0.5))
        problems.push(`name ${index} leaves the pitch`);
    });
    document.querySelectorAll('.pitch-row').forEach((row, rowIndex) => {
      const names = [...row.querySelectorAll('.pitch-name')].map((name) => ({
        name: name.textContent,
        box: box(name),
      }));
      if (names.some(({ box }) => Math.abs(box.top - names[0].box.top) > 1))
        problems.push(`row ${rowIndex} name baselines differ`);
      for (let a = 0; a < names.length; a++)
        for (let b = a + 1; b < names.length; b++)
          if (overlap(names[a].box, names[b].box) > 0.5)
            problems.push(`row ${rowIndex} names overlap: ${names[a].name} / ${names[b].name}`);
    });
    const body = document.querySelector('.detail-body');
    if (body && body.scrollWidth > body.clientWidth + 1) problems.push('detail body has horizontal overflow');
    return problems;
  });
}

async function pitchGeometry(page: Page) {
  return page.locator('.lineup-pitch').evaluate((pitch) => {
    const rect = (selector: string) => pitch.querySelector(selector)?.getBoundingClientRect();
    return {
      pitch: pitch.getBoundingClientRect().toJSON(),
      topBox: rect('.pitch-box-top')?.toJSON(),
      bottomBox: rect('.pitch-box-bottom')?.toJSON(),
      topGoalBox: rect('.pitch-goal-box-top')?.toJSON(),
      bottomGoalBox: rect('.pitch-goal-box-bottom')?.toJSON(),
      circle: rect('.pitch-circle')?.toJSON(),
      topSpot: pitch.querySelector('.pitch-box-top')
        ? getComputedStyle(pitch.querySelector('.pitch-box-top')!, '::before').top
        : '',
      bottomSpot: pitch.querySelector('.pitch-box-bottom')
        ? getComputedStyle(pitch.querySelector('.pitch-box-bottom')!, '::before').top
        : '',
    };
  });
}

async function rowNames(page: Page, rowIndex: number) {
  return page
    .locator('.pitch-row')
    .nth(rowIndex)
    .locator('.pitch-player')
    .evaluateAll((players) => players.map((player) => player.getAttribute('aria-label') ?? ''));
}

test('lineup pitch annotations, proportions, roster and bench remain compact and accessible', async ({ page }) => {
  await openLineups(page, 392, 756);
  await expect(page.locator('.pitch-shirt')).toHaveCount(11);
  expect(await pitchRowCounts(page)).toEqual([1, 3, 2, 4, 1]);
  expect(await rowNames(page, 3)).toEqual([
    expect.stringContaining('Olivier Boscagli'),
    expect.stringContaining('Lewis Dunk'),
    expect.stringContaining('Luka Vuskovic'),
    expect.stringContaining('Costinha'),
  ]);
  await capture(page, 'home-392x756.png');
  const spoken = await page
    .locator('.pitch-player')
    .first()
    .evaluate((player) => ({
      label: player.getAttribute('aria-label') ?? '',
      visible: player.textContent ?? '',
    }));
  const squash = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
  expect(squash(spoken.label)).toContain(squash(spoken.visible));
  const shirtAt392 = await page
    .locator('.pitch-shirt')
    .first()
    .evaluate((shirt) => shirt.getBoundingClientRect().width);
  await expect(page.getByRole('button', { name: /Bart Verbruggen.*Goalkeeper/ })).toBeVisible();
  await expect(page.locator('.lineup-legend')).toContainText('Goal');
  await expect(page.locator('.lineup-legend')).toContainText('Assist');
  await expect(page.locator('.lineup-legend')).toContainText('Yellow card');
  await expect(page.locator('.lineup-legend')).toContainText('Subbed off');
  await expect(page.locator('.lineup-legend')).not.toContainText('GK');
  await expect(page.locator('.lineup-legend')).not.toContainText('Own goal');
  await expect(page.getByText('Starting XI details')).toBeVisible();
  const homeLegend = await page.locator('.lineup-legend').textContent();
  const homePitch = await pitchGeometry(page);
  expect(await layoutProblems(page)).toEqual([]);
  const weight = await page
    .locator('.pitch-name')
    .first()
    .evaluate((element) => getComputedStyle(element).fontWeight);
  expect(Number(weight)).toBeLessThanOrEqual(550);
  const firstBenchRow = await page.locator('.bench-list li').first().boundingBox();
  const pitchCard = await page.locator('.lineup-pitch').boundingBox();
  const roster = await page.locator('.lineup-roster').boundingBox();
  const pitchBottom = (pitchCard?.y ?? 0) + (pitchCard?.height ?? 0);
  const rosterBottom = (roster?.y ?? 0) + (roster?.height ?? 0);
  expect((roster?.y ?? 9999) - pitchBottom).toBeLessThan(120);
  expect((firstBenchRow?.y ?? 9999) - rosterBottom).toBeLessThan(60);

  await page.getByRole('button', { name: new RegExp(longHomeName) }).click();
  const inspection = page.locator('.pitch-inspection');
  await expect(inspection).toContainText(longHomeName);
  await expect(inspection).toContainText("Goal 55'");
  await expect(inspection).toContainText("Assist 18'");
  await expect(inspection).toContainText("Yellow card 62'");
  await expect(inspection).toContainText("Replaced by Yankuba Minteh (78')");
  await page.getByRole('button', { name: 'Close player details' }).click();

  await selectAway(page);
  expect(await pitchRowCounts(page)).toEqual([2, 4, 4, 1]);
  expect(await rowNames(page, 0)).toEqual([
    expect.stringContaining(longAwayName),
    expect.stringContaining('Igor Thiago'),
  ]);
  expect(await rowNames(page, 2)).toEqual([
    expect.stringContaining('Aaron Hickey'),
    expect.stringContaining('Sepp van den Berg'),
    expect.stringContaining('Kristoffer Ajer'),
    expect.stringContaining('Michael Kayode'),
  ]);
  await capture(page, 'away-392x756.png');
  const awayLegend = (await page.locator('.lineup-legend').textContent()) ?? '';
  for (const entry of ['Goal', 'Assist', 'Yellow card', 'Subbed off']) {
    expect(homeLegend).toContain(entry);
    expect(awayLegend).toContain(entry);
  }
  expect(homeLegend).not.toContain('Second yellow');
  expect(awayLegend).toContain('Second yellow');
  await expect(page.locator('.pitch-badge .card-second-yellow')).toHaveCount(1);
  expect(await layoutProblems(page)).toEqual([]);
  const awayPitch = await pitchGeometry(page);
  expect(Math.abs(awayPitch.pitch.width - homePitch.pitch.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(awayPitch.pitch.height - homePitch.pitch.height)).toBeLessThanOrEqual(1);
  expect(Math.abs((awayPitch.topBox?.width ?? 0) - (awayPitch.bottomBox?.width ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((awayPitch.topGoalBox?.width ?? 0) - (awayPitch.bottomGoalBox?.width ?? 0))).toBeLessThanOrEqual(1);
  const topInset = (awayPitch.topBox?.top ?? 0) - awayPitch.pitch.top;
  const bottomInset = awayPitch.pitch.bottom - (awayPitch.bottomBox?.bottom ?? 0);
  expect(Math.abs(topInset - bottomInset)).toBeLessThanOrEqual(1);
  const topGoalInset = (awayPitch.topGoalBox?.top ?? 0) - awayPitch.pitch.top;
  const bottomGoalInset = awayPitch.pitch.bottom - (awayPitch.bottomGoalBox?.bottom ?? 0);
  expect(Math.abs(topGoalInset - bottomGoalInset)).toBeLessThanOrEqual(1);
  expect(awayPitch.topSpot).toBe(awayPitch.bottomSpot);
  const circleCentreX = (awayPitch.circle?.left ?? 0) + (awayPitch.circle?.width ?? 0) / 2;
  const circleCentreY = (awayPitch.circle?.top ?? 0) + (awayPitch.circle?.height ?? 0) / 2;
  expect(Math.abs(circleCentreX - (awayPitch.pitch.left + awayPitch.pitch.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(circleCentreY - (awayPitch.pitch.top + awayPitch.pitch.height / 2))).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 600, height: 1100 });
  await expect(page.locator('.lineup-pitch')).toBeVisible();
  await capture(page, 'away-600x1100.png');
  expect(await layoutProblems(page)).toEqual([]);
  await page
    .locator('.lineup-tabs')
    .getByRole('tab', { name: new RegExp(match.home.name) })
    .click();
  await expect(page.getByRole('group', { name: `${match.home.name} starting XI at kick-off` })).toBeVisible();
  expect(await pitchRowCounts(page)).toEqual([1, 3, 2, 4, 1]);
  const shirtAt600 = await page
    .locator('.pitch-shirt')
    .first()
    .evaluate((shirt) => shirt.getBoundingClientRect().width);
  expect(shirtAt600).toBeGreaterThan(shirtAt392 + 2);
  await capture(page, 'home-600x1100.png');
  expect(await layoutProblems(page)).toEqual([]);

  await expect(page.getByRole('heading', { name: /Unused substitutes/ })).toBeVisible();
  const unusedRow = page.locator('.bench-list li.is-unused').first();
  await expect(unusedRow).toBeVisible();
  await expect(page.locator('.bench-list li').filter({ hasText: 'Mats Wieffer' }).first()).toContainText("60'");
  await page.setViewportSize({ width: 320, height: 700 });
  const tabNameLines = await page
    .locator('.lineup-tabs .lineup-team-name')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) + 2);
  expect(tabNameLines).toBe(true);
  const headingLines = await page
    .locator('.lineup-section-title')
    .first()
    .evaluate((heading) => {
      const text = document.createRange();
      text.selectNodeContents(heading);
      return new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
  expect(headingLines).toBe(1);
  await expect(page.getByRole('button', { name: 'About this lineup' })).toBeVisible();
  await capture(page, 'home-320x700.png');
});
