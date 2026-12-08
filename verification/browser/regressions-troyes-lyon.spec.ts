import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const troyes = { id: '3298', name: 'Troyes', short: 'TRY' };
const lyon = { id: '167', name: 'Lyon', short: 'LYON' };

const troyesLyonMatch: Match = {
  id: '401876377',
  league: 'ligue1',
  competition: 'Ligue 1',
  home: troyes,
  away: lyon,
  homeScore: 0,
  awayScore: 1,
  kickoff: '2026-12-06T14:00:00Z',
  status: 'halftime',
  detail: 'HT',
};

const troyesLyonSummary: MatchSummary = {
  matchId: troyesLyonMatch.id,
  venue: "Stade de l'Aube",
  venueCity: 'Paris',
  seasonName: 'Season 2026-27',
  broadcasts: ['beIn Sports'],
  updatedAt: '2026-12-06T15:00:00Z',
  stale: false,
  error: null,
  events: [
    {
      id: 'goal-1',
      minute: "23'",
      period: 1,
      seconds: 1380,
      kind: 'goal',
      text: 'Goal! Troyes 0, Lyon 1. Alejandro Rodríguez (Lyon) right footed shot from outside the box.',
      teamId: lyon.id,
      participants: ['Alejandro Rodríguez', 'Corentin Tolisso'],
    },
    {
      id: 'sub-1',
      minute: "24'",
      period: 1,
      seconds: 1440,
      kind: 'substitution',
      text: 'Substitution, Troyes. Anis Ouzenadji replaces Ismael Boura because of an injury.',
      teamId: troyes.id,
      participants: ['Anis Ouzenadji', 'Ismael Boura'],
      reason: 'Injury',
    },
    {
      id: 'sub-2',
      minute: "38'",
      period: 1,
      seconds: 2280,
      kind: 'substitution',
      text: 'Substitution, Lyon. Jean-Baptiste Christopher-Alexandre replaces Maximilian Konstantin-Vandenberg because of a tactical adjustment.',
      teamId: lyon.id,
      participants: ['Jean-Baptiste Christopher-Alexandre', 'Maximilian Konstantin-Vandenberg'],
      reason: 'Tactical adjustment',
    },
    {
      id: 'shot-1',
      minute: "15'",
      period: 1,
      seconds: 900,
      kind: 'shot-on',
      text: 'Attempt saved by Dominik Greif.',
      teamId: troyes.id,
      participants: ['M. Diop'],
    },
    {
      id: 'shot-2',
      minute: "21'",
      period: 1,
      seconds: 1260,
      kind: 'shot-on',
      text: 'Attempt saved by H. Konaté.',
      teamId: lyon.id,
      participants: ['T. Tessmann'],
    },
  ],
  statistics: [
    { teamId: troyes.id, name: 'expectedGoals', label: 'Expected goals (xG)', value: '0.56' },
    { teamId: lyon.id, name: 'expectedGoals', label: 'Expected goals (xG)', value: '0.44' },
    { teamId: troyes.id, name: 'possessionPct', label: 'Possession', value: '33.2' },
    { teamId: lyon.id, name: 'possessionPct', label: 'Possession', value: '66.8' },
    { teamId: troyes.id, name: 'totalShots', label: 'Shots', value: '7' },
    { teamId: lyon.id, name: 'totalShots', label: 'Shots', value: '6' },
    { teamId: troyes.id, name: 'shotsOnTarget', label: 'On target', value: '1' },
    { teamId: lyon.id, name: 'shotsOnTarget', label: 'On target', value: '2' },
  ],
  formations: { [troyes.id]: '4-1-4-1', [lyon.id]: '4-3-3' },
  players: [troyes, lyon].flatMap((team) =>
    Array.from({ length: 18 }, (_, index) => ({
      teamId: team.id,
      name: `${team.short} Player ${index + 1}`,
      position: index === 0 ? 'GK' : index <= 4 ? 'DF' : index <= 8 ? 'MF' : 'FW',
      starter: index < 11,
      jersey: String(index + 1),
      formationPlace: index < 11 ? index + 1 : undefined,
    })),
  ),
  form: {
    [troyes.id]: [
      { result: 'D', score: '1-1', opponent: 'Auxerre', opponentId: '101', atHome: true, date: '2026-10-25T18:00:00Z' },
      { result: 'W', score: '2-0', opponent: 'Rennes', opponentId: '102', atHome: true, date: '2026-11-01T18:00:00Z' },
      { result: 'L', score: '0-2', opponent: 'Lens', opponentId: '103', atHome: false, date: '2026-11-08T18:00:00Z' },
      { result: 'W', score: '3-1', opponent: 'Nantes', opponentId: '104', atHome: true, date: '2026-11-15T18:00:00Z' },
      { result: 'L', score: '1-4', opponent: 'Nice', opponentId: '105', atHome: false, date: '2026-11-22T18:00:00Z' },
    ],
    [lyon.id]: [
      { result: 'D', score: '0-0', opponent: 'Brest', opponentId: '201', atHome: true, date: '2026-10-25T18:00:00Z' },
      { result: 'L', score: '0-1', opponent: 'Lille', opponentId: '202', atHome: false, date: '2026-11-01T18:00:00Z' },
      { result: 'W', score: '2-1', opponent: 'Angers', opponentId: '203', atHome: true, date: '2026-11-08T18:00:00Z' },
      {
        result: 'D',
        score: '2-2',
        opponent: 'Strasbourg',
        opponentId: '204',
        atHome: false,
        date: '2026-11-15T18:00:00Z',
      },
      {
        result: 'L',
        score: '1-3',
        opponent: 'AS Monaco',
        opponentId: '205',
        atHome: true,
        date: '2026-11-22T18:00:00Z',
      },
    ],
  },
  leaders: [
    { teamId: troyes.id, category: 'Shots', name: 'M. Diop', value: '3' },
    { teamId: lyon.id, category: 'Shots', name: 'T. Tessmann', value: '2' },
    { teamId: troyes.id, category: 'Passes', name: 'D. Karim', value: '22' },
    { teamId: lyon.id, category: 'Passes', name: 'M. Niakhaté', value: '61' },
    { teamId: troyes.id, category: 'Saves', name: 'H. Konaté', value: '1' },
    { teamId: lyon.id, category: 'Saves', name: 'D. Greif', value: '1' },
  ],
};

const snapshot: Snapshot = {
  ...mockSnapshot,
  settings: { ...mockSnapshot.settings, competitionView: 'ligue1' },
  matches: [troyesLyonMatch],
};

for (const viewport of [
  { name: '392x721', width: 392, height: 721 },
  { name: '320x460', width: 320, height: 460 },
]) {
  test(`Troyes vs Lyon regressions verified at ${viewport.name}`, async ({ page }) => {
    const outDir = join('verification', 'artifacts', 'regressions-troyes-lyon', viewport.name);
    await mkdir(outDir, { recursive: true });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, { snapshot, summary: troyesLyonSummary });
    await page.goto('/');

    // 4. Competition selector: ordinary mouse open has no thick green ring; keyboard focus retains accessible outline.
    const trigger = page.getByRole('button', { name: /^Competition:/ });
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(page.getByRole('listbox', { name: 'Competition' })).toBeVisible();
    const openStyle = await trigger.evaluate((el) => {
      const style = getComputedStyle(el);
      return { boxShadow: style.boxShadow, outlineStyle: style.outlineStyle };
    });
    expect(openStyle.boxShadow).toBe('none');
    await page.screenshot({ path: join(outDir, '01-competition-picker-open.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page.screenshot({ path: join(outDir, '02-competition-picker-focus.png'), animations: 'disabled' });

    // Open Troyes vs Lyon match details
    await page.getByRole('button', { name: /Match details:.*Troyes.*Lyon/ }).click();
    await expect(page.locator('.overview-report')).toBeVisible();

    // 1. Broken substitution layout: expand Substitutions and verify 3-column layout, width, height, and long names
    const subsSummary = page.locator('.ov-substitution-detail > summary');
    await subsSummary.scrollIntoViewIfNeeded();
    await subsSummary.click();
    const firstSub = page.locator('.ov-substitution-detail > ul > li').first();
    await expect(firstSub).toBeVisible();
    const subMetrics = await firstSub.evaluate((el) => {
      const row = el.getBoundingClientRect();
      const time = el.querySelector('time')!.getBoundingClientRect();
      const names = el.querySelector('.ov-substitution-names')!.getBoundingClientRect();
      const strong = el.querySelector('.ov-substitution-names strong')!.getBoundingClientRect();
      const small = el.querySelector('.ov-substitution-names small')!.getBoundingClientRect();
      const team = el.querySelector('.ov-event-team')!.getBoundingClientRect();
      return {
        rowHeight: row.height,
        timeWidth: time.width,
        namesWidth: names.width,
        strongTop: strong.top,
        smallTop: small.top,
        teamLeft: team.left,
        namesRight: names.right,
      };
    });
    // Row should occupy ~45-60px vertically (not 280px), with wide flexible content column
    expect(subMetrics.rowHeight).toBeGreaterThanOrEqual(40);
    expect(subMetrics.rowHeight).toBeLessThanOrEqual(72);
    expect(subMetrics.namesWidth).toBeGreaterThan(viewport.width * 0.5);
    expect(subMetrics.smallTop).toBeGreaterThan(subMetrics.strongTop);
    expect(subMetrics.teamLeft).toBeGreaterThanOrEqual(subMetrics.namesRight);
    await page.screenshot({ path: join(outDir, '03-substitutions-expanded.png'), animations: 'disabled' });

    // 3. Stadium location: Stade de l'Aube must display Troyes, never Paris
    const matchInfo = page.getByRole('region', { name: 'Match information' });
    await matchInfo.scrollIntoViewIfNeeded();
    await expect(matchInfo.getByText("Stade de l'Aube")).toBeVisible();
    await expect(matchInfo.getByText('Troyes')).toBeVisible();
    await expect(matchInfo.getByText('Paris')).toHaveCount(0);
    await page.screenshot({ path: join(outDir, '04-match-information.png'), animations: 'disabled' });

    // 2. Sticky navigation: verify exact sticky tab height, scroll to bottom, then switch tabs cleanly
    const body = page.locator('.detail-body');
    const tabs = page.locator('.match-centre > .centre-tabs');
    const tabsHeight = await tabs.evaluate((el) => Math.round(el.getBoundingClientRect().height));
    expect(tabsHeight).toBe(34);

    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.locator('.mini-score')).toBeVisible();
    await page.screenshot({ path: join(outDir, '05-overview-bottom.png'), animations: 'disabled' });

    // Switch from scrolled Overview to Lineups: beginning of Lineups (team switcher + pitch) must not be hidden
    await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
    await expect(page.locator('.lineups .lineup-tabs')).toBeVisible();
    const lineupPlacement = await page.evaluate(() => {
      const tabsRect = document.querySelector('.match-centre > .centre-tabs')!.getBoundingClientRect();
      const lineupTabsRect = document.querySelector('.lineups .lineup-tabs')!.getBoundingClientRect();
      const pitchRect = document.querySelector('.lineups .lineup-pitch')!.getBoundingClientRect();
      return {
        tabsBottom: tabsRect.bottom,
        lineupTabsTop: lineupTabsRect.top,
        pitchTop: pitchRect.top,
        lineupTabsBottom: lineupTabsRect.bottom,
      };
    });
    expect(lineupPlacement.lineupTabsTop).toBeGreaterThanOrEqual(lineupPlacement.tabsBottom - 1);
    expect(lineupPlacement.pitchTop).toBeGreaterThanOrEqual(lineupPlacement.lineupTabsBottom);
    await page.screenshot({ path: join(outDir, '06-lineups-after-tab-switch.png'), animations: 'disabled' });

    // Switch to Stats: beginning of Stats view must be visible right beneath sticky tabs
    await page.getByRole('tab', { name: 'Stats', exact: true }).click();
    await expect(page.locator('.stats-view .stat-teams')).toBeVisible();
    const statsPlacement = await page.evaluate(() => {
      const tabsRect = document.querySelector('.match-centre > .centre-tabs')!.getBoundingClientRect();
      const teamsRect = document.querySelector('.stats-view .stat-teams')!.getBoundingClientRect();
      return { tabsBottom: tabsRect.bottom, teamsTop: teamsRect.top };
    });
    expect(statsPlacement.teamsTop).toBeGreaterThanOrEqual(statsPlacement.tabsBottom - 1);
    await page.screenshot({ path: join(outDir, '07-stats-after-tab-switch.png'), animations: 'disabled' });
  });
}
