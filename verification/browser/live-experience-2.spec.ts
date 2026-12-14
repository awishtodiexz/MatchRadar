import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, ScoreboardEvent, Settings, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

// Live Match Experience 2.0 — deterministic lifecycle through the real app.
// Snapshots are pushed with test:set-snapshot (snapshot-updated) and summary
// refreshes go through the bridge invoke override installed by setSummary.

const ART = 'verification/artifacts/live-2.0';
mkdirSync(ART, { recursive: true });

const ARS = { id: '359', name: 'Arsenal', short: 'ARS' };
const CHE = { id: '363', name: 'Chelsea', short: 'CHE' };
const LIV = { id: '364', name: 'Liverpool', short: 'LIV' };
const NEW = { id: '361', name: 'Newcastle United', short: 'NEW' };
const KICKOFF = new Date(Date.now() - 2 * 3600_000).toISOString();

type SettingsOverrides = Partial<Settings>;

function settings(overrides: SettingsOverrides = {}): Settings {
  return { ...structuredClone(mockSnapshot.settings), ...overrides };
}

function sb(
  id: string,
  kind: ScoreboardEvent['kind'],
  teamId: string,
  player: string | null,
  minute: string,
  seconds: number,
  extra: Partial<ScoreboardEvent> = {},
): ScoreboardEvent {
  return { id, kind, teamId, player, minute, seconds, ownGoal: false, penalty: false, shootout: false, ...extra };
}

type MatchOverrides = Partial<Match>;

function makeMatch(id: string, home: Match['home'], away: Match['away'], overrides: MatchOverrides = {}): Match {
  return {
    id,
    league: 'premierLeague',
    competition: 'Premier League',
    home,
    away,
    homeScore: 0,
    awayScore: 0,
    kickoff: KICKOFF,
    status: 'scheduled',
    detail: 'Scheduled',
    ...overrides,
  };
}

const live1 = (o: MatchOverrides = {}) => makeMatch('live-1', ARS, CHE, o);
const live2 = (o: MatchOverrides = {}) => makeMatch('live-2', LIV, NEW, o);

function snap(matches: Match[], overrides: SettingsOverrides = {}, extra: Partial<Snapshot> = {}): Snapshot {
  return {
    matches,
    updatedAt: new Date().toISOString(),
    settings: settings(overrides),
    ...extra,
  };
}

const push = (page: Page, snapshot: Snapshot) =>
  page.evaluate((s) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: s })), snapshot);

const card = (page: Page, id: string) => page.locator(`[data-match-id="${id}"]`);
const clockOf = (page: Page, id: string) => card(page, id).locator('.match-clock');

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const bad: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) bad.push(`document ${de.scrollWidth}>${de.clientWidth}`);
    document.querySelectorAll('.shell,.match-list,.detail-body,.settings-body,.centre-panel,.ticker').forEach((el) => {
      const e = el as HTMLElement;
      if (e.scrollWidth > e.clientWidth + 1) bad.push(`${el.className} ${e.scrollWidth}>${e.clientWidth}`);
    });
    return bad;
  });
  expect(overflow, label).toEqual([]);
}

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return result.violations
    .filter((rule) => rule.impact === 'serious' || rule.impact === 'critical')
    .map((rule) => `${rule.id}: ${rule.nodes.map((node) => node.target.join(' ')).join(' | ')}`);
}

// Replace get_match_details with a mutable summary the test can advance, then
// drive a real refresh through the footer Refresh button.
async function setSummary(page: Page, summary: MatchSummary) {
  await page.evaluate((value) => {
    const w = window as unknown as {
      __LIVE_SUMMARY__: unknown;
      __TAURI_INTERNALS__: { invoke: (c: string, a?: Record<string, unknown>) => Promise<unknown> };
    };
    w.__LIVE_SUMMARY__ = value;
    const bridge = w.__TAURI_INTERNALS__;
    const wrapped = (bridge as unknown as { __liveWrapped?: boolean }).__liveWrapped;
    if (!wrapped) {
      const original = bridge.invoke.bind(bridge);
      bridge.invoke = async (command: string, args: Record<string, unknown> = {}) =>
        command === 'get_match_details'
          ? { ...(w.__LIVE_SUMMARY__ as object), matchId: args.id }
          : original(command, args);
      (bridge as unknown as { __liveWrapped: boolean }).__liveWrapped = true;
    }
  }, summary);
}

const refreshDetails = (page: Page) => page.locator('.footer-actions button[aria-label="Refresh"]').click();

type SummaryEvent = MatchSummary['events'][number];
const ev = (
  id: string,
  minute: string,
  period: number,
  seconds: number,
  kind: string,
  text: string,
  teamId: string | null,
  participants?: string[],
  extra: Partial<SummaryEvent> = {},
): SummaryEvent => ({ id, minute, period, seconds, kind, text, teamId, participants, ...extra });

function baseSummary(events: SummaryEvent[], matchId = 'live-1'): MatchSummary {
  return {
    matchId,
    updatedAt: new Date().toISOString(),
    stale: false,
    error: null,
    venue: 'Test Stadium',
    events,
    statistics: [
      { teamId: ARS.id, name: 'expectedGoals', label: 'Expected goals', value: '1.85' },
      { teamId: CHE.id, name: 'expectedGoals', label: 'Expected goals', value: '0.90' },
      { teamId: ARS.id, name: 'possessionPct', label: 'Possession', value: '62' },
      { teamId: CHE.id, name: 'possessionPct', label: 'Possession', value: '38' },
      { teamId: ARS.id, name: 'totalShots', label: 'Shots', value: '12' },
      { teamId: CHE.id, name: 'totalShots', label: 'Shots', value: '6' },
    ],
    players: [
      ...Array.from({ length: 11 }, (_, i) => ({
        teamId: ARS.id,
        name: `Arsenal Player ${i + 1}`,
        position: 'MF',
        starter: true,
        formationPlace: i + 1,
      })),
      ...Array.from({ length: 11 }, (_, i) => ({
        teamId: CHE.id,
        name: `Chelsea Player ${i + 1}`,
        position: 'MF',
        starter: true,
        formationPlace: i + 1,
      })),
    ],
    scorers: [
      { teamId: ARS.id, teamName: ARS.name, name: 'Bukayo Saka', minute: "23'", ownGoal: false, penalty: false },
    ],
  };
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('https://**/*', (route) => route.abort());
});

test('cold startup with historical cached events shows zero goal animations', async ({ page }) => {
  const historical = live1({
    status: 'live',
    detail: "67'",
    period: 2,
    homeScore: 2,
    awayScore: 0,
    scoreStale: true,
    redCards: { home: 0, away: 1 },
    scoreboardEvents: [
      sb('h-g1', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380),
      sb('h-g2', 'penalty-scored', ARS.id, 'Bukayo Saka', "55'", 3300, { penalty: true }),
      sb('h-r1', 'second-yellow-card', CHE.id, 'Reece James', "52'", 3120),
    ],
  });
  await installBridge(page, { snapshot: snap([historical, live2({ status: 'live', detail: "40'", period: 1 })]) });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  await expect(card(page, 'live-1').locator('.score-cue')).toHaveCount(0);
  await expect(card(page, 'live-1')).not.toHaveClass(/is-goal-active/);
  await expect(card(page, 'live-1')).not.toHaveClass(/is-correction-active/);
  // Scores and honest saved marker still render.
  await expect(card(page, 'live-1').locator('.scores strong').first()).toContainText('2');
  await expect(card(page, 'live-1').locator('.saved-tag')).toContainText('Saved');
  await expect(page.locator('footer')).toContainText(/Live scores saved/);
});

test('kickoff, clock, first goal and simultaneous goals cue without layout shift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page, {
    snapshot: snap([live1(), live2({ status: 'live', detail: "30'", period: 1, homeScore: 0, awayScore: 0 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();

  await push(
    page,
    snap([
      live1({ status: 'live', detail: "1'", period: 1, homeScore: 0, awayScore: 0 }),
      live2({ status: 'live', detail: "31'", period: 1 }),
    ]),
  );
  await expect(clockOf(page, 'live-1')).toContainText("1'");
  await push(
    page,
    snap([live1({ status: 'live', detail: "14'", period: 1 }), live2({ status: 'live', detail: "45'", period: 1 })]),
  );
  await expect(clockOf(page, 'live-1')).toContainText("14'");

  const before = await card(page, 'live-2').boundingBox();
  const listTop = await page.locator('.match-list').evaluate((el) => el.scrollTop);
  const ownBefore = await card(page, 'live-1').boundingBox();

  await push(
    page,
    snap([
      live1({
        status: 'live',
        detail: "23'",
        period: 1,
        homeScore: 1,
        awayScore: 0,
        scoreboardEvents: [sb('g-saka', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
      }),
      live2({ status: 'live', detail: "46'", period: 2 }),
    ]),
  );
  const c1 = card(page, 'live-1');
  await expect(c1).toHaveClass(/is-goal-active/);
  await expect(c1.locator('.score-cue')).toHaveCount(1);
  await expect(c1.locator('.team-line').first()).toHaveClass(/is-scoring-team/);
  await expect(c1.locator('.team-line').nth(1)).not.toHaveClass(/is-scoring-team/);
  await expect(c1.locator('.match-open')).toHaveAccessibleDescription(/Bukayo Saka.*23/);
  await expect(c1.locator('.teams > *')).toHaveCount(2);
  await expect(page.locator('[data-score-announcer]')).toContainText('1–0');

  await page.screenshot({ path: `${ART}/goal-card-dark.png` });
  await page.waitForTimeout(900);
  const after = await card(page, 'live-2').boundingBox();
  const ownAfter = await card(page, 'live-1').boundingBox();
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(2);
  expect(await page.locator('.match-list').evaluate((el) => el.scrollTop)).toBe(listTop);
  expect(ownAfter?.width).toBeCloseTo(ownBefore?.width ?? 0, 0);
  await expectNoHorizontalOverflow(page, 'goal state');

  // Second goal (penalty) on live-1 plus a simultaneous goal on live-2 in one refresh.
  await push(
    page,
    snap([
      live1({
        status: 'live',
        detail: "58'",
        period: 2,
        homeScore: 2,
        awayScore: 0,
        scoreboardEvents: [
          sb('g-saka', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380),
          sb('g-pen', 'penalty-scored', ARS.id, 'Bukayo Saka', "58'", 3480, { penalty: true }),
        ],
      }),
      live2({
        status: 'live',
        detail: "58'",
        period: 2,
        homeScore: 1,
        awayScore: 0,
        scoreboardEvents: [sb('g-salah', 'goal', LIV.id, 'Mohamed Salah', "57'", 3420)],
      }),
    ]),
  );
  await expect(card(page, 'live-1')).toHaveClass(/is-goal-active/);
  await expect(card(page, 'live-2')).toHaveClass(/is-goal-active/);
  await expect(card(page, 'live-1').locator('.match-open')).toHaveAccessibleDescription(/Penalty scored/);
  await expect(card(page, 'live-2').locator('.match-open')).toHaveAccessibleDescription(/Mohamed Salah/);
  await expectNoHorizontalOverflow(page, 'simultaneous goals');
});

test('disallowed goal uses correction treatment and recovery from stale does not replay', async ({ page }) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "58'", period: 2, homeScore: 2, awayScore: 0 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();

  await push(page, snap([live1({ status: 'live', detail: "60'", period: 2, homeScore: 1, awayScore: 0 })]));
  const c = card(page, 'live-1');
  await expect(c).toHaveClass(/is-correction-active/);
  await expect(c).not.toHaveClass(/is-goal-active/);
  await expect(c.locator('.score-cue')).toHaveCount(0);
  await expect(c.locator('.team-line').first()).toHaveClass(/is-score-corrected/);
  await push(
    page,
    snap(
      [live1({ status: 'live', detail: "60'", period: 2, homeScore: 1, awayScore: 0, scoreStale: true })],
      {},
      { scoreError: 'Live scores unavailable' },
    ),
  );
  await expect(c.locator('.saved-tag')).toContainText('Saved');
  await expect(page.locator('footer')).toContainText(/Live scores saved|Scores unavailable/);
  // Recovery with the same (already-seen) score must not replay any goal cue.
  await push(page, snap([live1({ status: 'live', detail: "61'", period: 2, homeScore: 1, awayScore: 0 })]));
  await expect(c.locator('.score-cue')).toHaveCount(0);
  await expect(c).toContainText('1');
});

test('a live score correction (double rollback) highlights the corrected score, never a green goal cue', async ({
  page,
}) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "70'", period: 2, homeScore: 2, awayScore: 0 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  await push(page, snap([live1({ status: 'live', detail: "71'", period: 2, homeScore: 0, awayScore: 0 })]));
  const c = card(page, 'live-1');
  await expect(c).toHaveClass(/is-correction-active/);
  await expect(c).not.toHaveClass(/is-goal-active/);
  await expect(c.locator('.score-cue')).toHaveCount(0);
  await page.screenshot({ path: `${ART}/disallowed-card-dark.png` });
});

test('half-time, second half, stoppage time and full-time labels track the clock', async ({ page }) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "44'", period: 1, homeScore: 1, awayScore: 0 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  const steps: Array<[Partial<Match>, string]> = [
    [{ status: 'halftime', detail: 'Half-time', period: 1, homeScore: 1, awayScore: 0 }, 'HT'],
    [{ status: 'live', detail: "46'", period: 2, homeScore: 1, awayScore: 0 }, "46'"],
    [{ status: 'live', detail: "90'+4'", period: 2, homeScore: 1, awayScore: 0 }, "90+4'"],
    [{ status: 'fulltime', detail: 'Full-time', period: 2, homeScore: 1, awayScore: 0 }, 'FT'],
  ];
  for (const [overrides, label] of steps) {
    await push(page, snap([live1(overrides)]));
    await expect(clockOf(page, 'live-1')).toContainText(label);
  }
});

test('extra time, ET half-time and penalty shootout render on the card', async ({ page }) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "93'", period: 2, homeScore: 1, awayScore: 1 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  const steps: Array<[Partial<Match>, string]> = [
    [{ status: 'live', detail: "105+1'", period: 3, homeScore: 1, awayScore: 1 }, "105+1'"],
    [{ status: 'halftime', detail: 'ET HT', period: 3, homeScore: 1, awayScore: 1 }, 'ET HT'],
    [{ status: 'live', detail: "118'", period: 4, homeScore: 1, awayScore: 1 }, "118'"],
    [
      { status: 'fulltime', detail: 'PEN', period: 5, homeScore: 1, awayScore: 1, shootout: { home: 4, away: 3 } },
      'PEN',
    ],
  ];
  for (const [overrides, label] of steps) {
    await push(page, snap([live1(overrides)]));
    await expect(card(page, 'live-1')).toContainText(label);
  }
  await expect(card(page, 'live-1')).toContainText('4–3');
});

const centreEvents = (): SummaryEvent[] => [
  ev('k', "1'", 1, 60, 'kickoff', 'First Half begins.', null),
  ev('g1', "23'", 1, 1380, 'goal', 'Goal! Arsenal 1, Chelsea 0.', ARS.id, ['Bukayo Saka']),
  ev('y1', "40'", 1, 2400, 'yellow-card', 'Yellow card.', CHE.id, ['Reece James']),
  ev('sy', "52'", 2, 3120, 'second-yellow-card', 'Second yellow card. Reece James sent off.', CHE.id, ['Reece James']),
  ev('s1', "60'", 2, 3600, 'shot-on-target', 'Attempt saved.', ARS.id, ['Bukayo Saka']),
  ev('bench', "61'", 2, 3660, 'red-card', 'Red card.', ARS.id, ['Mikel Arteta'], { benchDismissal: true }),
  ev('s2', "62'", 2, 3720, 'shot-on-target', 'Attempt saved.', ARS.id, ['Martin Odegaard']),
  ev('sub', "63'", 2, 3780, 'substitution', 'Substitution, Arsenal. Gabriel Martinelli replaces Bukayo Saka.', ARS.id, [
    'Gabriel Martinelli',
    'Bukayo Saka',
  ]),
  ev('s3', "64'", 2, 3840, 'shot-on-target', 'Attempt missed.', ARS.id, ['Gabriel Martinelli']),
  ev('s4', "66'", 2, 3960, 'shot-on-target', 'Attempt saved.', ARS.id, ['Gabriel Martinelli']),
];

const centreMatch = (o: MatchOverrides = {}) =>
  live1({
    status: 'live',
    detail: "67'",
    period: 2,
    homeScore: 2,
    awayScore: 1,
    redCards: { home: 0, away: 1 },
    ...o,
  });

async function openCentre(page: Page) {
  await page.getByRole('button', { name: /Match details:.*Arsenal.*Chelsea/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Overview' })).toBeVisible();
}

test('live Match Centre shows hero, momentum red marker, recent spell and honest insights', async ({ page }) => {
  await installBridge(page, { snapshot: snap([centreMatch()]), summary: baseSummary(centreEvents()) });
  await page.goto('/');
  await openCentre(page);
  await expect(page.locator('.detail-hero')).toContainText(/LIVE 67'/);
  await expect(page.locator('.momentum-chart')).toBeVisible();
  // On-field second-yellow is marked; the bench dismissal must not be.
  await expect(page.locator('.momentum-red-card')).toHaveCount(1);
  await expect(page.locator('.momentum-recent')).toHaveCount(0);
  await expect(page.locator('.live-insights')).toContainText("on top over the last 10'");
  await expect(page.locator('.live-insights')).toContainText('Match stats');
  await expect(page.locator('.live-insights')).toContainText('From timed events');
  await expectNoHorizontalOverflow(page, 'centre overview dark');
  await page.screenshot({ path: `${ART}/match-centre-live-dark.png` });

  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.commentary .event')).not.toHaveCount(0);
  await expect(page.locator('.bench-tag').first()).toHaveText('After substitution');
  await expect(page.locator('.card-second-yellow')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();

  // Light theme renders the same live centre without overflow.
  await push(page, snap([centreMatch()], { theme: 'light' }), {});
  await page.waitForTimeout(150);
  await expect(page.locator('.detail-hero')).toContainText(/LIVE 67'/);
  await expect(page.locator('.momentum-chart')).toBeVisible();
  await expectNoHorizontalOverflow(page, 'centre overview light');
  await page.screenshot({ path: `${ART}/match-centre-live-light.png` });
});

test('commentary scroll position is preserved with a new-events pill, then jumps on click', async ({ page }) => {
  const many: SummaryEvent[] = centreEvents();
  for (let minute = 30; minute <= 58; minute += 2)
    many.push(
      ev(
        `f${minute}`,
        `${minute}'`,
        minute <= 45 ? 1 : 2,
        minute * 60,
        'foul',
        `Foul ${minute}.`,
        minute % 4 ? ARS.id : CHE.id,
      ),
    );
  many.sort((a, b) => a.seconds - b.seconds);
  await installBridge(page, { snapshot: snap([centreMatch()]), summary: baseSummary(many) });
  await page.goto('/');
  await openCentre(page);
  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.commentary .event').first()).toBeVisible();

  await page.locator('.detail-body').evaluate((el) => {
    el.scrollTop = 220;
  });
  await expect.poll(() => page.locator('.detail-body').evaluate((el) => el.scrollTop)).toBeGreaterThan(80);
  const before = await page.locator('.detail-body').evaluate((el) => el.scrollTop);

  const extended = baseSummary([
    ...many,
    ev('n1', "70'", 2, 4200, 'shot-on-target', 'Attempt missed. New late chance.', ARS.id, ['Declan Rice']),
    ev('n2', "71'", 2, 4260, 'corner-awarded', 'Corner, Arsenal.', ARS.id),
  ]);
  await setSummary(page, extended);
  await refreshDetails(page);

  const pill = page.getByRole('button', { name: /2 new events/ });
  await expect(pill).toBeVisible();
  const after = await page.locator('.detail-body').evaluate((el) => el.scrollTop);
  expect(after).toBeGreaterThanOrEqual(before - 5);
  expect(after).toBeGreaterThan(80);
  const pillInView = await page.evaluate(() => {
    const pillEl = document.querySelector('.commentary-new-button');
    const body = document.querySelector('.detail-body');
    const tabsEl = document.querySelector('.centre-tabs');
    const pillRect = pillEl?.getBoundingClientRect();
    const bodyRect = body?.getBoundingClientRect();
    const tabsRect = tabsEl?.getBoundingClientRect();
    return {
      pill: pillRect ? { y: pillRect.y, bottom: pillRect.bottom } : null,
      body: bodyRect ? { y: bodyRect.y, bottom: bodyRect.bottom } : null,
      tabs: tabsRect ? { y: tabsRect.y, bottom: tabsRect.bottom } : null,
    };
  });
  expect
    .soft(
      pillInView.pill !== null &&
        pillInView.body !== null &&
        pillInView.tabs !== null &&
        pillInView.pill.y >= pillInView.body.y - 1 &&
        pillInView.pill.bottom <= pillInView.body.bottom + 1 &&
        pillInView.pill.y >= pillInView.tabs.bottom - 1,
      `new-events pill must be pinned inside the scroll viewport and clear of the sticky tabs: ${JSON.stringify(pillInView)}`,
    )
    .toBe(true);
  await expectNoHorizontalOverflow(page, 'commentary new-events pill');
  await page.screenshot({ path: `${ART}/match-centre-commentary-new-dark.png` });
  expect(await violations(page)).toEqual([]);

  await pill.click();
  await expect.poll(() => page.locator('.detail-body').evaluate((el) => el.scrollTop)).toBeLessThanOrEqual(4);
  await expect(page.getByRole('button', { name: /new events?/ })).toHaveCount(0);
});

test('new commentary on Overview shows a tab dot that clears on switching to Commentary', async ({ page }) => {
  const summary = baseSummary(centreEvents());
  await installBridge(page, { snapshot: snap([centreMatch()]), summary });
  await page.goto('/');
  await openCentre(page);
  const commentaryTab: Locator = page.getByRole('tab', { name: /Commentary/ });
  await expect(commentaryTab.locator('.tab-update-dot')).toHaveCount(0);

  await setSummary(page, baseSummary([...centreEvents(), ev('n9', "68'", 2, 4080, 'foul', 'Foul late.', CHE.id)]));
  await refreshDetails(page);
  const dot = commentaryTab.locator('.tab-update-dot');
  await expect(dot).toBeVisible();
  const marker = await dot.evaluate((el) => el.getBoundingClientRect());
  const label = await commentaryTab
    .getByText('Commentary', { exact: true })
    .evaluate((el) => el.getBoundingClientRect());
  expect(marker.left).toBeGreaterThanOrEqual(label.right);
  expect(marker.right).toBeLessThanOrEqual(await commentaryTab.evaluate((tab) => tab.getBoundingClientRect().right));
  await page.screenshot({ path: test.info().outputPath('update-dot.png') });
  await commentaryTab.click();
  await expect(page.getByRole('tabpanel', { name: 'Commentary' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Commentary/ }).locator('.tab-update-dot')).toHaveCount(0);
});

test('slim ticker shows a compact goal cue at 390 and 320 widths with pin and prev/next', async ({ page }) => {
  const tickerMatch = () =>
    live2({
      status: 'live',
      detail: "60'",
      period: 2,
      homeScore: 1,
      awayScore: 0,
      redCards: { home: 0, away: 1 },
      scoreboardEvents: [
        sb('g-salah', 'goal', LIV.id, 'Mohamed Salah', "59'", 3540),
        sb('g-red', 'red-card', NEW.id, 'Bruno Guimaraes', "58'", 3480),
      ],
    });
  await installBridge(page, {
    snapshot: snap(
      [
        live1({ status: 'live', detail: "60'", period: 2, homeScore: 0, awayScore: 0 }),
        live2({ status: 'live', detail: "58'", period: 2 }),
      ],
      { favorites: ['364'] },
    ),
  });
  await page.goto('/');
  await push(page, snap([live1({ status: 'live', detail: "60'", period: 2 }), tickerMatch()], { favorites: ['364'] }));
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await page.setViewportSize({ width: 390, height: 112 });
  await expect(page.locator('.ticker-team.home')).toHaveText('LIV');
  const cue = page.locator('.ticker-live-cue');
  await expect(cue).toContainText(/GOAL · Mohamed Salah 59'/);
  const cueBox = await cue.boundingBox();
  expect(cueBox?.height ?? 99).toBeLessThanOrEqual(24);
  await expect(page.locator('.red-card-mark')).toHaveCount(1);
  const shell = await page.locator('.shell').boundingBox();
  expect(shell?.height ?? 999).toBeLessThanOrEqual(112);
  expect(shell?.width ?? 999).toBeLessThanOrEqual(390);
  await expectNoHorizontalOverflow(page, 'ticker 390');
  await page.screenshot({ path: `${ART}/ticker-live-goal-dark.png` });

  await page.getByRole('button', { name: 'Next ticker match' }).click();
  await expect(page.locator('.ticker-team.home')).not.toHaveText('LIV');
  await page.getByRole('button', { name: 'Previous ticker match' }).click();
  await expect(page.locator('.ticker-team.home')).toHaveText('LIV');
  const pin = page.locator('.ticker-pin');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 320, height: 112 });
  await expect(page.locator('.ticker-live-cue')).toContainText('GOAL');
  await expectNoHorizontalOverflow(page, 'ticker 320');
  const shell320 = await page.locator('.shell').boundingBox();
  expect(shell320?.width ?? 999).toBeLessThanOrEqual(320);
  expect(shell320?.height ?? 999).toBeLessThanOrEqual(112);
  expect(await violations(page)).toEqual([]);
});

test('settings show live feedback toggles and global shortcut presets; disabling suppresses cues', async ({ page }) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "20'", period: 1, homeScore: 0, awayScore: 0 })]),
  });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Alerts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Live in-app feedback' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Live event highlights' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Followed clubs only' })).not.toBeChecked();
  await page.getByRole('heading', { name: 'Live in-app feedback' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${ART}/settings-live-alerts-dark.png` });

  await page.getByRole('tab', { name: 'App', exact: true }).click();
  const shortcut = page.getByRole('combobox', { name: 'Global shortcut' });
  await expect(shortcut).toBeVisible();
  const options = await shortcut.locator('option').allTextContents();
  expect(options.map((o) => o.trim())).toEqual(['Ctrl+Shift+M', 'Ctrl+Alt+M', 'Alt+Shift+M', 'Off']);

  // Turn highlights off, return, and push a goal: score moves, cues do not.
  await page.getByRole('tab', { name: 'Alerts', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Live event highlights' }).click();
  await page.getByRole('button', { name: 'Back to matches' }).click();
  await push(
    page,
    snap(
      [
        live1({
          status: 'live',
          detail: "23'",
          period: 1,
          homeScore: 1,
          awayScore: 0,
          scoreboardEvents: [sb('g-off', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
        }),
      ],
      { liveEventHighlights: false },
    ),
  );
  await expect(card(page, 'live-1').locator('.scores strong').first()).toContainText('1');
  await expect(card(page, 'live-1')).not.toHaveClass(/is-goal-active/);
});

test('reduced motion from settings suppresses the score digit animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "20'", period: 1 })], { reducedMotion: true }),
  });
  await page.goto('/');
  await expect(page.locator('.shell.reduced')).toHaveCount(1);
  await push(
    page,
    snap(
      [
        live1({
          status: 'live',
          detail: "23'",
          period: 1,
          homeScore: 1,
          awayScore: 0,
          scoreboardEvents: [sb('g-rm', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
        }),
      ],
      { reducedMotion: true },
    ),
  );
  await expect(card(page, 'live-1').locator('.scores strong.just-changed')).toHaveCount(1);
  const anim = await card(page, 'live-1')
    .locator('.scores strong')
    .evaluateAll((digits) => digits.map((d) => getComputedStyle(d).animationName));
  expect(anim).not.toContain('score-digit-flip');
});

test('OS prefers-reduced-motion suppresses the score digit animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "20'", period: 1 })]),
  });
  await page.goto('/');
  await push(
    page,
    snap([
      live1({
        status: 'live',
        detail: "23'",
        period: 1,
        homeScore: 1,
        awayScore: 0,
        scoreboardEvents: [sb('g-os', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
      }),
    ]),
  );
  await expect(card(page, 'live-1').locator('.scores strong.just-changed')).toHaveCount(1);
  const anim = await card(page, 'live-1')
    .locator('.scores strong')
    .evaluateAll((digits) => digits.map((d) => getComputedStyle(d).animationName));
  expect(anim).not.toContain('score-digit-flip');
});

test('axe: live goal card is clean in dark and light', async ({ page }) => {
  await installBridge(page, {
    snapshot: snap([live1({ status: 'live', detail: "20'", period: 1 })]),
  });
  await page.goto('/');
  await push(
    page,
    snap([
      live1({
        status: 'live',
        detail: "23'",
        period: 1,
        homeScore: 1,
        awayScore: 0,
        scoreboardEvents: [sb('g-axe', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
      }),
    ]),
  );
  await expect(card(page, 'live-1')).toHaveClass(/is-goal-active/);
  await page.screenshot({ path: `${ART}/goal-card-dark.png` });
  expect.soft(await violations(page)).toEqual([]);
  // Same live state in light: re-push with the light theme.
  await push(
    page,
    snap(
      [
        live1({
          status: 'live',
          detail: "23'",
          period: 1,
          homeScore: 1,
          awayScore: 0,
          scoreboardEvents: [sb('g-axe', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)],
        }),
      ],
      { theme: 'light' },
    ),
  );
  await page.screenshot({ path: `${ART}/goal-card-light.png` });
  expect.soft(await violations(page)).toEqual([]);
});

test('axe: live Match Centre and settings are clean in dark and light', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await installBridge(page, { snapshot: snap([centreMatch()]), summary: baseSummary(centreEvents()) });
  await page.goto('/');
  await openCentre(page);
  await expect(page.locator('.momentum-chart')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('tab', { name: 'Commentary', exact: true }).click();
  await expect(page.locator('.commentary .event').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Back to matches', exact: true }).click();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  for (const section of ['Alerts', 'App'] as const) {
    await page.getByRole('tab', { name: section, exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: section })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  }
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('tab', { name: 'Alerts', exact: true }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('tab', { name: 'App', exact: true }).click();
  expect(await violations(page)).toEqual([]);

  // Slim ticker with a goal cue, light at 390x112.
  await page.getByRole('button', { name: 'Back to matches' }).click();
  await push(
    page,
    snap([centreMatch({ scoreboardEvents: [sb('g-t', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)] })], {
      theme: 'light',
    }),
  );
  await expect(card(page, 'live-1')).toBeVisible();
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await page.setViewportSize({ width: 390, height: 112 });
  await expect(page.locator('.ticker-live-cue')).toContainText('GOAL');
  expect(await violations(page)).toEqual([]);
  await page.screenshot({ path: `${ART}/ticker-live-goal-light.png` });
});

test('quiet live match goal shifts the sibling card by at most 1px at 390 and 320 widths', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const quiet = (score: number, events: ScoreboardEvent[] = []) => [
    live1({
      status: 'live',
      detail: "20'",
      period: 1,
      homeScore: score,
      awayScore: 0,
      ...(events.length ? { scoreboardEvents: events } : {}),
    }),
    live2({ status: 'live', detail: "20'", period: 1, homeScore: 0, awayScore: 0 }),
  ];
  await installBridge(page, { snapshot: snap(quiet(0)) });
  await page.goto('/');
  await expect(card(page, 'live-1')).toBeVisible();
  await expect(card(page, 'live-1').locator('.teams > :not(.team-line, .tie-tag)')).toHaveCount(0);

  const siblingY = () => card(page, 'live-2').evaluate((el) => Math.round(el.getBoundingClientRect().y * 10) / 10);

  const before390 = await siblingY();
  await push(page, snap(quiet(1, [sb('g-d-saka', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380)])));
  await expect(card(page, 'live-1')).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(900);
  const after390 = await siblingY();
  expect(Math.abs(after390 - before390)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page, 'quiet goal 390');

  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(200);
  await expect(card(page, 'live-2')).toBeVisible();
  const before320 = await siblingY();
  await push(
    page,
    snap(
      quiet(2, [
        sb('g-d-saka', 'goal', ARS.id, 'Bukayo Saka', "23'", 1380),
        sb('g-d-pen', 'penalty-scored', ARS.id, 'Bukayo Saka', "58'", 3480, { penalty: true }),
      ]),
    ),
  );
  await expect(card(page, 'live-1')).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(900);
  const after320 = await siblingY();
  expect(Math.abs(after320 - before320)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page, 'quiet goal 320');
});

test('slim ticker at 320px keeps both team columns intact with a long scorer name', async ({ page }) => {
  const longName = 'Jordan Alexander West-Northumberland';
  await installBridge(page, {
    snapshot: snap([
      live1({ status: 'live', detail: "60'", period: 2, homeScore: 0, awayScore: 0 }),
      live2({ status: 'live', detail: "58'", period: 2, homeScore: 0, awayScore: 0 }),
    ]),
  });
  await page.goto('/');
  await expect(card(page, 'live-2')).toBeVisible();
  await push(
    page,
    snap([
      live1({ status: 'live', detail: "60'", period: 2, homeScore: 0, awayScore: 0 }),
      live2({
        status: 'live',
        detail: "60'",
        period: 2,
        homeScore: 1,
        awayScore: 0,
        scoreboardEvents: [sb('g-long', 'goal', LIV.id, longName, "59'", 3540)],
      }),
    ]),
  );
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await page.setViewportSize({ width: 320, height: 112 });
  const cue = page.locator('.ticker-live-cue');
  await expect(cue).toBeVisible();
  await expect(cue).toContainText('GOAL');
  await expect(cue).toContainText('Jordan');

  const homeBox = await page.locator('.ticker-team.home').boundingBox();
  const awayBox = await page.locator('.ticker-team.away').boundingBox();
  expect(homeBox).not.toBeNull();
  expect(awayBox).not.toBeNull();
  expect(homeBox?.width ?? 0).toBeGreaterThanOrEqual(70);
  expect(awayBox?.width ?? 0).toBeGreaterThanOrEqual(70);
  expect((homeBox?.x ?? 0) + (homeBox?.width ?? 0)).toBeLessThanOrEqual((awayBox?.x ?? 999) + 1);
  await expectNoHorizontalOverflow(page, 'ticker 320 long scorer');
  await page.screenshot({ path: `${ART}/ticker-long-scorer-320.png` });
});

test('live rows stay aligned without replaying old cards or repeating kick-off', async ({ page }, info) => {
  const games = (started: boolean, scored: boolean) =>
    snap(
      [
        live1({
          status: 'live',
          detail: "69'",
          period: 2,
          homeScore: scored ? 2 : 1,
          awayScore: 1,
          scoreboardEvents: [
            sb('old', 'red-card', ARS.id, null, "45+4'", 2940),
            ...(scored ? [sb('now', 'goal', ARS.id, 'Bukayo Saka', "69'", 4140)] : []),
          ],
        }),
        live2(started ? { status: 'live', detail: "1'", period: 1 } : {}),
        makeMatch('next', CHE, NEW, { kickoff: new Date(Date.now() + 3600000).toISOString() }),
      ],
      { theme: 'light', competitionView: 'all', favorites: [] },
    );
  await installBridge(page, { snapshot: games(false, false) });
  await page.goto('/');
  const first = card(page, 'live-1');
  await expect(first).toBeVisible();
  await push(page, games(true, false));
  await expect(clockOf(page, 'live-2')).toContainText("1'");
  await page.screenshot({ path: info.outputPath('quiet.png'), animations: 'disabled' });
  await expect(page.locator('.match-list .teams > :not(.team-line)')).toHaveCount(0);
  const positions = () =>
    first.locator('.team-line').evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().top));
  const before = await positions();
  await push(page, games(true, true));
  await expect(first.locator('.match-open')).toHaveAccessibleDescription(/Bukayo Saka/);
  await page.screenshot({ path: info.outputPath('goal.png'), animations: 'disabled' });
  expect(await positions()).toEqual(before);
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(first.locator('.teams > *')).toHaveCount(2);
    const geometry = await page.locator('.match-card[data-status="live"]').evaluateAll((rows) =>
      rows.map((row) => {
        const box = row.getBoundingClientRect();
        return [...row.querySelectorAll('.team-line, .badge')].map((el) => {
          const rect = el.getBoundingClientRect();
          return [rect.top - box.top, rect.height];
        });
      }),
    );
    expect(geometry).toHaveLength(2);
    expect(geometry[0]).toEqual(geometry[1]);
  }
});
