import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const home = { id: '3307', name: 'Paris FC', short: 'PAR' };
const away = { id: '3275', name: 'Le Mans', short: 'MNS' };

const match: Match = {
  id: 'paris-fc-le-mans-lineups-commentary',
  league: 'ligue1',
  competition: 'Ligue 1',
  home,
  away,
  homeScore: 2,
  awayScore: 1,
  kickoff: '2026-11-28T19:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};

const p = (
  teamId: string,
  formationPlace: number | undefined,
  jersey: string,
  name: string,
  position: string,
  starter: boolean,
  extra: Partial<MatchSummary['players'][number]> = {},
): MatchSummary['players'][number] => ({
  teamId,
  formationPlace,
  jersey,
  name,
  position,
  starter,
  ...extra,
});

const players: MatchSummary['players'] = [
  // Paris FC 4-2-3-1
  p(home.id, 1, '16', 'Obed Nkambadio', 'G', true),
  p(home.id, 2, '2', 'Thibault De Smet', 'LB', true),
  p(home.id, 3, '5', 'Moustapha Mbow', 'CD-L', true),
  p(home.id, 4, '15', 'Timothée Kolodziejczak', 'CD-R', true),
  p(home.id, 5, '22', 'Otávio', 'RB', true),
  p(home.id, 6, '6', 'Maxime Lopez', 'CDM-L', true),
  p(home.id, 7, '17', 'Adama Camara', 'CDM-R', true),
  p(home.id, 8, '10', 'Ilan Kebbal', 'AM-L', true),
  p(home.id, 9, '21', 'Jean-Baptiste Christopher-Alexandre', 'AM', true),
  p(home.id, 10, '11', 'Alimami Gory', 'AM-R', true),
  p(home.id, 11, '9', 'Jean-Philippe Krasso', 'CF', true),
  // Paris FC bench
  p(home.id, undefined, '1', 'Rémy Riou', 'G', false),
  p(home.id, undefined, '8', 'Vincent Marchetti', 'CM', false),
  p(home.id, undefined, '14', 'Lohann Doucet', 'CM', false),
  p(home.id, undefined, '20', 'Julien Lopez', 'AM', false),
  p(home.id, undefined, '29', 'Pierre-Yves Hamel', 'CF', false),
  p(home.id, undefined, '31', 'Samir Chergui', 'CB', false),

  // Le Mans 5-3-2 (dense 5-player back line)
  p(away.id, 1, '1', 'Nicolas Kocik', 'G', true),
  p(away.id, 2, '3', 'Alexandre Lauray-Deschamps', 'LWB', true),
  p(away.id, 3, '4', 'Samuel Yohou', 'CD-L', true),
  p(away.id, 4, '5', 'Harold Voyer', 'CD', true),
  p(away.id, 5, '19', 'Théo Eyoum', 'CD-R', true),
  p(away.id, 6, '2', 'Lucas Ribelin', 'RWB', true),
  p(away.id, 7, '6', 'Edwin Quarshie', 'CM-L', true),
  p(away.id, 8, '8', 'Alexandre Vincent', 'CM', true),
  p(away.id, 9, '10', 'Martin Rossignol', 'CM-R', true),
  p(away.id, 10, '9', 'Dame Gueye', 'CF-L', true),
  p(away.id, 11, '11', 'Lassine Sinayoko', 'CF-R', true),
  // Le Mans bench
  p(away.id, undefined, '16', 'Ewan Hatfout', 'G', false),
  p(away.id, undefined, '12', 'Zaïd Amir', 'FW', false),
  p(away.id, undefined, '18', 'Gabin Bernardeau', 'CM', false),
  p(away.id, undefined, '23', 'Anthony Ribelin', 'RB', false),
];

const summary: MatchSummary = {
  matchId: match.id,
  matchState: 'post',
  updatedAt: '2026-11-28T21:05:00Z',
  stale: false,
  error: null,
  venue: 'Stade Charléty',
  formations: { [home.id]: '4-2-3-1', [away.id]: '5-3-2' },
  coaches: [
    { teamId: home.id, name: 'Stéphane Gilli' },
    { teamId: away.id, name: 'Patrick Videira' },
  ],
  players,
  substitutions: [
    { teamId: home.id, playerIn: 'Vincent Marchetti', playerOut: 'Adama Camara', minute: "64'" },
    { teamId: home.id, playerIn: 'Pierre-Yves Hamel', playerOut: 'Jean-Baptiste Christopher-Alexandre', minute: "78'" },
    { teamId: home.id, playerIn: 'Julien Lopez', playerOut: 'Alimami Gory', minute: "85'" },
    { teamId: away.id, playerIn: 'Zaïd Amir', playerOut: 'Dame Gueye', minute: "70'" },
    { teamId: away.id, playerIn: 'Gabin Bernardeau', playerOut: 'Martin Rossignol', minute: "81'" },
  ],
  events: [
    {
      id: 'ev-ko',
      minute: "0'",
      period: 1,
      seconds: 0,
      kind: 'kickoff',
      text: 'First Half begins.',
      teamId: null,
    },
    {
      id: 'ev-handball',
      minute: "14'",
      period: 1,
      seconds: 840,
      kind: 'foul',
      text: 'Handball by Otávio (Paris FC).',
      teamId: home.id,
      participants: ['Otávio'],
    },
    {
      id: 'ev-blocked',
      minute: "21'",
      period: 1,
      seconds: 1260,
      kind: 'shot-blocked',
      text: 'Attempt blocked. Jean-Philippe Krasso (Paris FC) right footed shot from outside the box is blocked.',
      teamId: home.id,
      participants: ['Jean-Philippe Krasso'],
    },
    {
      id: 'ev-goal-1',
      minute: "29'",
      period: 1,
      seconds: 1740,
      kind: 'goal',
      text: 'Goal! Paris FC 1, Le Mans 0. Ilan Kebbal (Paris FC) left footed shot from the right side of the box to the bottom left corner. Assisted by Jean-Baptiste Christopher-Alexandre with a through ball.',
      teamId: home.id,
      participants: ['Ilan Kebbal', 'Jean-Baptiste Christopher-Alexandre'],
    },
    {
      id: 'ev-yellow-1',
      minute: "38'",
      period: 1,
      seconds: 2280,
      kind: 'yellow-card',
      text: 'Otávio (Paris FC) is shown the yellow card for a bad foul.',
      teamId: home.id,
      participants: ['Otávio'],
      reason: 'Bad foul',
    },
    {
      id: 'ev-ht',
      minute: "45'+2'",
      period: 1,
      seconds: 2820,
      kind: 'halftime',
      text: 'First Half ends, Paris FC 1, Le Mans 0.',
      teamId: null,
    },
    {
      id: 'ev-2h',
      minute: "46'",
      period: 2,
      seconds: 2700,
      kind: 'kickoff',
      text: 'Second Half begins.',
      teamId: null,
    },
    {
      id: 'ev-goal-away',
      minute: "55'",
      period: 2,
      seconds: 3300,
      kind: 'goal',
      text: 'Goal! Paris FC 1, Le Mans 1. Lassine Sinayoko (Le Mans) header from the centre of the box to the top right corner. Assisted by Alexandre Lauray-Deschamps with a cross.',
      teamId: away.id,
      participants: ['Lassine Sinayoko', 'Alexandre Lauray-Deschamps'],
    },
    {
      id: 'ev-sub-1',
      minute: "64'",
      period: 2,
      seconds: 3840,
      kind: 'substitution',
      text: 'Substitution, Paris FC. Vincent Marchetti replaces Adama Camara.',
      teamId: home.id,
      participants: ['Vincent Marchetti', 'Adama Camara'],
    },
    {
      id: 'ev-var',
      minute: "68'",
      period: 2,
      seconds: 4080,
      kind: 'var---referee-decision-cancelled',
      text: 'VAR Decision: Penalty Paris FC cancelled after pitchside review confirmed no contact inside the area.',
      teamId: home.id,
      participants: ['Jean-Philippe Krasso'],
    },
    {
      id: 'ev-yellow-2',
      minute: "73'",
      period: 2,
      seconds: 4380,
      kind: 'yellow-card',
      text: 'Jean-Baptiste Christopher-Alexandre (Paris FC) is shown the yellow card for unsporting behaviour.',
      teamId: home.id,
      participants: ['Jean-Baptiste Christopher-Alexandre'],
      reason: 'Unsporting behaviour',
    },
    {
      id: 'ev-sub-2',
      minute: "78'",
      period: 2,
      seconds: 4680,
      kind: 'substitution',
      text: 'Substitution, Paris FC. Pierre-Yves Hamel replaces Jean-Baptiste Christopher-Alexandre.',
      teamId: home.id,
      participants: ['Pierre-Yves Hamel', 'Jean-Baptiste Christopher-Alexandre'],
    },
    {
      id: 'ev-red',
      minute: "84'",
      period: 2,
      seconds: 5040,
      kind: 'red-card',
      text: 'Harold Voyer (Le Mans) is shown the red card for violent conduct.',
      teamId: away.id,
      participants: ['Harold Voyer'],
      reason: 'Violent conduct',
    },
    {
      id: 'ev-sub-3',
      minute: "85'",
      period: 2,
      seconds: 5100,
      kind: 'substitution',
      text: 'Substitution, Paris FC. Julien Lopez replaces Alimami Gory.',
      teamId: home.id,
      participants: ['Julien Lopez', 'Alimami Gory'],
    },
    // Multiple events in the same stoppage-time minute (90'+2')
    {
      id: 'ev-st-1',
      minute: "90'+2'",
      period: 2,
      seconds: 5525,
      kind: 'foul',
      text: 'Foul by Samuel Yohou (Le Mans).',
      teamId: away.id,
      participants: ['Samuel Yohou'],
    },
    {
      id: 'ev-st-2',
      minute: "90'+2'",
      period: 2,
      seconds: 5535,
      kind: 'shot-on-target',
      text: 'Attempt saved. Jean-Philippe Krasso (Paris FC) right footed shot from the centre of the box is saved in the bottom right corner by Nicolas Kocik (Le Mans).',
      teamId: home.id,
      participants: ['Jean-Philippe Krasso'],
    },
    {
      id: 'ev-st-3',
      minute: "90'+2'",
      period: 2,
      seconds: 5545,
      kind: 'goal',
      text: 'Goal! Paris FC 2, Le Mans 1. Pierre-Yves Hamel (Paris FC) right footed shot from very close range to the centre of the goal following a rebound.',
      teamId: home.id,
      participants: ['Pierre-Yves Hamel'],
    },
    {
      id: 'ev-ft',
      minute: "90'+4'",
      period: 2,
      seconds: 5640,
      kind: 'end-regular-time',
      text: 'Second Half ends, Paris FC 2, Le Mans 1.',
      teamId: null,
    },
  ],
  statistics: [],
};

const snapshot: Snapshot = {
  ...mockSnapshot,
  settings: { ...mockSnapshot.settings, competitionView: 'ligue1', theme: 'dark' },
  matches: [match],
};

test('capture Lineups and Commentary at 390x700', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, { snapshot, summary });
  await page.goto('/');
  await page.getByRole('button', { name: /Match details:.*Paris FC.*Le Mans/ }).click();

  const outDir = process.env.MATCHRADAR_CAPTURE_DIR;

  // Lineups tab (4-2-3-1)
  await page.getByRole('tab', { name: 'Lineups', exact: true }).click();
  await expect(page.locator('.pitch-player')).toHaveCount(11);
  await page.evaluate(() => document.fonts.ready);

  // Contextual legend omits GK and Own goal
  const homeLegend = page.locator('.lineup-legend');
  await expect(homeLegend).toContainText('Goal');
  await expect(homeLegend).toContainText('Assist');
  await expect(homeLegend).toContainText('Yellow card');
  await expect(homeLegend).toContainText('Subbed off');
  await expect(homeLegend).not.toContainText('GK');
  await expect(homeLegend).not.toContainText('Own goal');

  // Verify no overlap among player badges or names in 4-2-3-1
  const homeOverlaps = await page.evaluate(() => {
    const issues: string[] = [];
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    document.querySelectorAll('.pitch-player').forEach((player, idx) => {
      const off = player.querySelector('.pitch-off')?.getBoundingClientRect();
      const shirt = player.querySelector('.pitch-shirt')!.getBoundingClientRect();
      const name = player.querySelector('.pitch-name')!.getBoundingClientRect();
      if (
        off &&
        (off.top < shirt.bottom ||
          off.bottom > name.top ||
          Math.abs(off.left + off.right - shirt.left - shirt.right) > 2)
      )
        issues.push(`player ${idx} substitution is misplaced`);
      const badges = [...player.querySelectorAll('.pitch-badge')].map((el) => el.getBoundingClientRect());
      for (let i = 0; i < badges.length; i++)
        for (let j = i + 1; j < badges.length; j++)
          if (overlap(badges[i], badges[j]) > 0.5) issues.push(`player ${idx} badges overlap`);
    });
    document.querySelectorAll('.pitch-row').forEach((row, rIdx) => {
      const names = [...row.querySelectorAll('.pitch-name')].map((el) => el.getBoundingClientRect());
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++)
          if (overlap(names[i], names[j]) > 0.5) issues.push(`row ${rIdx} names overlap`);
    });
    return issues;
  });
  expect(homeOverlaps).toEqual([]);

  // Used substitutes count matches actual substitution events
  await expect(page.getByRole('heading', { name: 'Used substitutes · 3', exact: true })).toBeVisible();

  const body = page.locator('.detail-body');
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    await page.screenshot({ path: join(outDir, '01-lineups-home-4231.png'), animations: 'disabled' });

    // Scroll to Substitutes
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, '02-lineups-subs.png'), animations: 'disabled' });
  }

  // Switch to Away (5-3-2 dense formation)
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page
    .locator('.lineup-tabs')
    .getByRole('tab', { name: /Le Mans/ })
    .click();
  await expect(page.getByRole('group', { name: 'Le Mans starting XI at kick-off' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Used substitutes · 2', exact: true })).toBeVisible();

  // Verify no overlap in dense 5-player back line
  const awayOverlaps = await page.evaluate(() => {
    const issues: string[] = [];
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    document.querySelectorAll('.pitch-row').forEach((row, rIdx) => {
      const names = [...row.querySelectorAll('.pitch-name')].map((el) => el.getBoundingClientRect());
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++)
          if (overlap(names[i], names[j]) > 0.5) issues.push(`row ${rIdx} names overlap`);
    });
    return issues;
  });
  expect(awayOverlaps).toEqual([]);

  if (outDir) {
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, '03-lineups-away-532.png'), animations: 'disabled' });
  }

  // Commentary tab
  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.commentary .event').first()).toBeVisible();
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });

  // Single-row filter bar + sort integrated
  const toolbarGeometry = await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.commentary-filter-chips > button, .commentary-filter-trigger')].map(
      (el) => el.getBoundingClientRect().y,
    );
    const sortY = document.querySelector('.sort-toggle')?.getBoundingClientRect().y ?? -1;
    const overflow =
      (document.querySelector('.detail-body')?.scrollWidth ?? 0) -
      (document.querySelector('.detail-body')?.clientWidth ?? 0);
    return { chips, sortY, overflow };
  });
  expect(toolbarGeometry.overflow).toBe(0);
  for (const y of toolbarGeometry.chips) expect(Math.abs(y - toolbarGeometry.sortY)).toBeLessThanOrEqual(4);

  // Redundant handball description removed, useful context retained, same-stoppage-minute order preserved
  await expect(page.getByText('Otávio', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Handball by Otávio (Paris FC).')).toHaveCount(0);
  const topKinds = await page
    .locator('.commentary .event .event-kind')
    .evaluateAll((els) => els.slice(0, 4).map((el) => el.textContent));
  expect(topKinds).toEqual([
    'Full-time',
    'Goal Pierre-Yves Hamel',
    'Shot saved Jean-Philippe Krasso',
    'Foul by Samuel Yohou',
  ]);

  if (outDir) {
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, '04-commentary-top.png'), animations: 'disabled' });

    await body.evaluate((el) => {
      el.scrollTop = 420;
    });
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, '05-commentary-mid.png'), animations: 'disabled' });
  }

  // Test overflow filter menu
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitemradio', { name: /Shots/ })).toBeVisible();
  await page.getByRole('menuitemradio', { name: /Shots/ }).click();
  await expect(page.getByRole('button', { name: 'Shots (2)' })).toBeVisible();
  await expect(page.locator('.commentary .event')).toHaveCount(2);
  await page.getByRole('button', { name: /^All/ }).click();
  await expect(page.locator('.commentary .event')).toHaveCount(18);
});

test('adjacent scorers and bookings stay separate across a five-player line', async ({ page }, info) => {
  const events = ['Alexandre Lauray-Deschamps', 'Samuel Yohou', 'Harold Voyer', 'Théo Eyoum', 'Lucas Ribelin'].flatMap(
    (name, index) =>
      ['goal', 'yellow-card'].map((kind, n) => ({
        id: `${kind}-${index}`,
        kind,
        period: 1,
        seconds: (index * 2 + n + 1) * 60,
        minute: `${index * 2 + n + 1}'`,
        teamId: away.id,
        text: `${name} (Le Mans) ${kind}.`,
        participants: [name],
      })),
  );
  await page.route('https://**/*', (route) => route.abort());
  await installBridge(page, { snapshot, summary: { ...summary, events } });
  await page.goto('/');
  await page.locator('.match-open').first().click();
  await page.getByRole('tab', { name: 'Lineups' }).click();
  await page
    .locator('.lineup-tabs')
    .getByRole('tab', { name: /Le Mans/ })
    .click();
  const line = page.locator('.pitch-row-n5');
  await expect(line.locator('.pitch-badge')).toHaveCount(10);
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 700 });
    await page.screenshot({ path: info.outputPath(`dense-${width}.png`) });
    const overlaps = await line.locator('.pitch-badge, .pitch-name').evaluateAll((items) => {
      const boxes = items.map((item) => item.getBoundingClientRect());
      return boxes.some((a, i) =>
        boxes.slice(i + 1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
      );
    });
    expect(overlaps).toBe(false);
  }
});
