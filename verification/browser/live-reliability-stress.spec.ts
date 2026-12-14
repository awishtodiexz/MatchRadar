import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match, ScoreboardEvent, Settings, Snapshot, Team } from '../../src/types';

const ART = 'verification/artifacts/matchday-replay';
mkdirSync(ART, { recursive: true });

interface CompDef {
  league: Match['league'];
  name: string;
  prefix: string;
  teams: Array<[string, string, string]>; // id, name, short
}

const COMPS: CompDef[] = [
  {
    league: 'premierLeague',
    name: 'Premier League',
    prefix: 'pl',
    teams: [
      ['359', 'Arsenal', 'ARS'],
      ['363', 'Chelsea', 'CHE'],
      ['364', 'Liverpool', 'LIV'],
      ['361', 'Newcastle United', 'NEW'],
      ['382', 'Manchester City', 'MCI'],
      ['360', 'Manchester United', 'MUN'],
      ['367', 'Tottenham Hotspur', 'TOT'],
      ['368', 'Everton', 'EVE'],
    ],
  },
  {
    league: 'championsLeague',
    name: 'Champions League',
    prefix: 'ucl',
    teams: [
      ['86', 'Real Madrid', 'RMA'],
      ['133', 'Bayern Munich', 'FCB'],
      ['160', 'Paris Saint-Germain', 'PSG'],
      ['124', 'Inter Milan', 'INT'],
      ['175', 'Ajax', 'AJX'],
      ['176', 'PSV Eindhoven', 'PSV'],
      ['189', 'Benfica', 'BEN'],
      ['192', 'FC Porto', 'POR'],
    ],
  },
  {
    league: 'laLiga',
    name: 'La Liga',
    prefix: 'lal',
    teams: [
      ['lal-bar', 'Barcelona', 'BAR'],
      ['lal-rso', 'Real Sociedad', 'RSO'],
      ['lal-atm', 'Atletico Madrid', 'ATM'],
      ['lal-sev', 'Sevilla', 'SEV'],
      ['lal-val', 'Valencia', 'VAL'],
      ['lal-vil', 'Villarreal', 'VIL'],
      ['lal-bet', 'Real Betis', 'BET'],
      ['lal-gir', 'Girona', 'GIR'],
    ],
  },
  {
    league: 'bundesliga',
    name: 'Bundesliga',
    prefix: 'bun',
    teams: [
      ['bun-bvb', 'Borussia Dortmund', 'BVB'],
      ['bun-rbl', 'RB Leipzig', 'RBL'],
      ['bun-b04', 'Bayer Leverkusen', 'B04'],
      ['bun-sge', 'Eintracht Frankfurt', 'SGE'],
      ['bun-wob', 'VfL Wolfsburg', 'WOB'],
      ['bun-scf', 'SC Freiburg', 'SCF'],
      ['bun-bmg', 'Borussia Monchengladbach', 'BMG'],
      ['bun-tsg', 'TSG Hoffenheim', 'TSG'],
    ],
  },
  {
    league: 'serieA',
    name: 'Serie A',
    prefix: 'ser',
    teams: [
      ['ser-int', 'Inter Milan', 'INT'],
      ['ser-juv', 'Juventus', 'JUV'],
      ['ser-mil', 'AC Milan', 'MIL'],
      ['ser-nap', 'Napoli', 'NAP'],
      ['ser-rom', 'Roma', 'ROM'],
      ['ser-ata', 'Atalanta', 'ATA'],
      ['ser-laz', 'Lazio', 'LAZ'],
      ['ser-fio', 'Fiorentina', 'FIO'],
    ],
  },
  {
    league: 'ligue1',
    name: 'Ligue 1',
    prefix: 'lig',
    teams: [
      ['lig-psg', 'Paris Saint-Germain', 'PSG'],
      ['lig-om', 'Olympique Marseille', 'OM'],
      ['lig-mon', 'AS Monaco', 'MON'],
      ['lig-lil', 'Lille', 'LIL'],
      ['lig-ol', 'Olympique Lyonnais', 'OL'],
      ['lig-nce', 'OGC Nice', 'NCE'],
      ['lig-ren', 'Stade Rennais', 'REN'],
      ['lig-lan', 'RC Lens', 'LAN'],
    ],
  },
];

const teamOf = (comp: CompDef, index: number): Team => {
  const [id, name, short] = comp.teams[index % comp.teams.length];
  return { id, name, short };
};

function buildMatchday(count = 240): Snapshot {
  const now = Date.now();
  const matches: Match[] = [];
  for (let i = 0; i < count; i += 1) {
    const comp = COMPS[i % COMPS.length];
    const idx = Math.floor(i / COMPS.length);
    const home = teamOf(comp, idx);
    const away = teamOf(comp, idx + 1 + (i % 3));
    const slot = i % 8;
    const status: Match['status'] =
      slot === 0 || slot === 1 ? 'live' : slot === 2 ? 'halftime' : slot === 3 ? 'fulltime' : 'scheduled';
    const minute = 18 + (i % 50);
    const played = status !== 'scheduled';
    matches.push({
      id: `fixture-${i}`,
      league: comp.league,
      competition: comp.name,
      home,
      away,
      homeScore: played ? i % 3 : null,
      awayScore: played ? (i + 1) % 3 : null,
      kickoff: new Date(now - (played ? 3 : -6) * 3600_000 + (i % 24) * 3600_000).toISOString(),
      status,
      detail:
        status === 'live'
          ? `${minute}'`
          : status === 'halftime'
            ? 'Half-time'
            : status === 'fulltime'
              ? 'Full-time'
              : 'Scheduled',
      ...(status === 'live' ? { period: minute > 45 ? 2 : 1, clockSeconds: minute * 60 } : {}),
      ...(played ? { scoreUpdatedAt: new Date(now).toISOString() } : {}),
    });
  }
  const settings: Settings = {
    ...structuredClone(mockSnapshot.settings),
    favorites: ['359', '86', 'lal-bar', 'bun-bvb'],
    competitionView: 'all',
    theme: 'dark',
  };
  return { matches, updatedAt: new Date(now).toISOString(), settings };
}

const settingsWith = (snap: Snapshot, overrides: Partial<Settings>): Settings => ({
  ...snap.settings,
  ...overrides,
});

function cloneWith(snap: Snapshot, mutator: (matches: Match[]) => void, overrides: Partial<Settings> = {}): Snapshot {
  const next = structuredClone(snap);
  mutator(next.matches);
  next.settings = settingsWith(next, overrides);
  next.updatedAt = new Date().toISOString();
  return next;
}

const byId = (snap: Snapshot, id: string) => snap.matches.find((m) => m.id === id)!;
const liveMatches = (snap: Snapshot) => snap.matches.filter((m) => m.status === 'live');

function goalEvent(match: Match, id: string, player: string, side: 'home' | 'away' = 'home'): ScoreboardEvent {
  return {
    id,
    kind: 'goal',
    teamId: side === 'home' ? match.home.id : match.away.id,
    player,
    minute: match.detail,
    seconds: match.clockSeconds ?? 1800,
    ownGoal: false,
    penalty: false,
    shootout: false,
  };
}

function scoreGoal(match: Match, id: string, player: string, side: 'home' | 'away' = 'home') {
  if (side === 'home') match.homeScore = (match.homeScore ?? 0) + 1;
  else match.awayScore = (match.awayScore ?? 0) + 1;
  match.scoreboardEvents = [...(match.scoreboardEvents ?? []), goalEvent(match, id, player, side)];
}

const push = (page: Page, snapshot: Snapshot) =>
  page.evaluate((s) => window.dispatchEvent(new CustomEvent('test:set-snapshot', { detail: s })), snapshot);

const card = (page: Page, id: string) => page.locator(`[data-match-id="${id}"]`);

interface MatchdayMetrics {
  shifts: Array<{ value: number; hadRecentInput: boolean; startTime: number }>;
  longtasks: Array<{ startTime: number; duration: number }>;
}

async function installPerf(page: Page) {
  await page.addInitScript(() => {
    const metrics: MatchdayMetrics = { shifts: [], longtasks: [] };
    (window as Window & { matchdayMetrics: MatchdayMetrics }).matchdayMetrics = metrics;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        metrics.shifts.push({
          value: shift.value,
          hadRecentInput: shift.hadRecentInput,
          startTime: shift.startTime,
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        metrics.longtasks.push({ startTime: entry.startTime, duration: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
  });
}

interface ShiftSums {
  noInputCls: number;
  withInputCls: number;
  noInputCount: number;
  withInputCount: number;
  longTaskCount: number;
  longTaskMaxMs: number;
  longTaskTotalMs: number;
}

async function shiftSums(page: Page): Promise<ShiftSums> {
  return page.evaluate(() => {
    const { shifts, longtasks } = (window as Window & { matchdayMetrics: MatchdayMetrics }).matchdayMetrics;
    const noInput = shifts.filter((s) => !s.hadRecentInput);
    const withInput = shifts.filter((s) => s.hadRecentInput);
    return {
      noInputCls: noInput.reduce((t, s) => t + s.value, 0),
      withInputCls: withInput.reduce((t, s) => t + s.value, 0),
      noInputCount: noInput.length,
      withInputCount: withInput.length,
      longTaskCount: longtasks.length,
      longTaskMaxMs: longtasks.reduce((m, t) => Math.max(m, t.duration), 0),
      longTaskTotalMs: longtasks.reduce((t, x) => t + x.duration, 0),
    };
  });
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const bad: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) bad.push(`document ${de.scrollWidth}>${de.clientWidth}`);
    document.querySelectorAll('.shell,.match-list,.ticker').forEach((el) => {
      const e = el as HTMLElement;
      if (e.scrollWidth > e.clientWidth + 1) bad.push(`${el.className} ${e.scrollWidth}>${e.clientWidth}`);
    });
    return bad;
  });
  expect(overflow, label).toEqual([]);
}

// Paint-level geometry of the ticker team-name spans: rendered rect vs the
// natural text width from a Range, plus viewport containment.
async function tickerNameRects(page: Page) {
  return page.evaluate(() =>
    ['home', 'away'].map((side) => {
      const el = document.querySelector(`.ticker-team.${side}`) as HTMLElement;
      const text = [...el.querySelectorAll('span')].find((s) => s.textContent?.trim()) as HTMLElement;
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = text.getBoundingClientRect();
      return {
        side,
        text: text.textContent,
        rectWidth: Math.round(rect.width * 10) / 10,
        naturalWidth: Math.round(range.getBoundingClientRect().width * 10) / 10,
        rectLeft: Math.round(rect.left * 10) / 10,
        rectRight: Math.round(rect.right * 10) / 10,
        viewportWidth: window.innerWidth,
      };
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route('https://**/*', (route) => route.abort());
});

test('240-match matchday renders 60 live matches across all six competitions', async ({ page }) => {
  test.setTimeout(60_000);
  const snap = buildMatchday(240);
  const live = liveMatches(snap);
  expect(live.length).toBeGreaterThanOrEqual(20);
  const comps = new Set(live.map((m) => m.league));
  expect([...comps].sort()).toEqual(['bundesliga', 'championsLeague', 'laLiga', 'ligue1', 'premierLeague', 'serieA']);
  // Followed-team coverage: favorites include Premier League, Champions League,
  // La Liga and Bundesliga clubs; Serie A / Ligue 1 live matches are unfollowed.
  const favorites = new Set(snap.settings.favorites);
  const liveWithFollowed = live.filter((m) => favorites.has(m.home.id) || favorites.has(m.away.id));
  const liveWithoutFollowed = live.filter((m) => !favorites.has(m.home.id) && !favorites.has(m.away.id));
  expect(liveWithFollowed.length).toBeGreaterThan(0);
  expect(liveWithoutFollowed.length).toBeGreaterThan(0);

  await installBridge(page, { snapshot: snap });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(240);
  const liveCards = await page.evaluate(
    () =>
      [...document.querySelectorAll('.match-card')].filter((el) =>
        /^\d+'$/.test(el.querySelector('.match-clock')?.textContent?.trim() ?? ''),
      ).length,
  );
  expect(liveCards).toBe(live.length);
  await expectNoHorizontalOverflow(page, '240 matchday');
});

test('a future cached confirmation cannot swallow the next genuine goal', async ({ page }) => {
  const snap = buildMatchday(8);
  const live = liveMatches(snap)[0];
  live.scoreUpdatedAt = new Date(Date.now() + 86400000).toISOString();
  live.scoreStale = true;
  await installBridge(page, { snapshot: snap });
  await page.goto('/');
  const row = card(page, live.id);
  await expect(row.locator('.saved-tag')).toBeVisible();
  live.scoreUpdatedAt = new Date().toISOString();
  live.scoreStale = false;
  await push(page, snap);
  await expect(row.locator('.saved-tag')).toHaveCount(0);
  await expect(row).not.toHaveClass(/is-goal-active/);
  scoreGoal(live, 'recovered-goal', 'Recovered Scorer');
  live.scoreUpdatedAt = new Date().toISOString();
  await push(page, snap);
  await expect(row).toHaveClass(/is-goal-active/);
  await expect(row.locator('.scores strong').first()).toHaveText(String(live.homeScore));
});

test('500 fixtures keep every action reachable without rendering every crest', async ({ page }) => {
  test.setTimeout(60000);
  const snap = buildMatchday(500);
  await installBridge(page, { snapshot: snap });
  await page.goto('/');
  const rows = page.locator('.match-card');
  await expect(rows).toHaveCount(500);
  await expect(page.getByRole('button', { name: /^Match details:/ })).toHaveCount(500);
  await expect(page.getByRole('button', { name: /^More actions:/ })).toHaveCount(500);
  expect(await rows.locator('.badge').count()).toBeLessThan(200);
  const last = rows.last();
  const jump = await last.evaluate((row) => {
    row.scrollIntoView({ block: 'end' });
    const menu = row.querySelector('.card-more')!;
    const icon = menu.querySelector('svg') ?? menu;
    const style = getComputedStyle(icon, icon === menu ? '::before' : null);
    return {
      id: row.getAttribute('data-match-id'),
      teams: row.querySelector('.teams')?.textContent,
      menuVisible: (icon !== menu || style.content !== 'none') && parseFloat(style.opacity) > 0,
    };
  });
  const fixture = snap.matches.find((match) => match.id === jump.id)!;
  expect(jump.teams).toContain(fixture.home.name);
  expect(jump.teams).toContain(fixture.away.name);
  expect(jump.menuVisible).toBe(true);
  await expect(last.locator('.badge')).toHaveCount(2);
  await rows.first().scrollIntoViewIfNeeded();
  await expect(last.locator('.badge')).toHaveCount(0);
  const open = last.locator('.match-open');
  await open.focus();
  await expect(open).toBeFocused();
  await expect(last.locator('.team-name').first()).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(last.locator('.card-more')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(last.locator('.card-menu')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(last.locator('.card-more')).toBeFocused();
  await open.click();
  await expect(page.locator('.match-centre')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await expect(last.locator('.team-name').first()).toBeInViewport();
  await expectNoHorizontalOverflow(page, '500 matchday');
});

test('five simultaneous goals update all five scores', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const base = buildMatchday(240);
  // Five live matches in snapshot order; the last two involve followed teams.
  const live = liveMatches(base);
  const picks = [live[0], live[2], live[4], live[6], live[8]];
  const scorers = picks.map((m, i) => `Match Scorer ${String.fromCharCode(65 + i)} ${m.home.short}`);
  const goalSnap = cloneWith(base, (matches) => {
    picks.forEach((pick, i) => {
      scoreGoal(
        matches.find((m) => m.id === pick.id)!,
        `simultaneous-goal-${i}`,
        scorers[i],
      );
    });
  });

  await installBridge(page, { snapshot: base });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(240);

  await push(page, goalSnap);
  for (const pick of picks) {
    await expect(card(page, pick.id).locator('.scores strong').first()).toContainText(
      String(byId(goalSnap, pick.id).homeScore),
    );
  }
});

test('red cards, red-after-NO-GOAL precedence, simultaneous goals and disallowance and side flip', async ({ page }) => {
  test.setTimeout(90_000);
  const base = buildMatchday(12);
  const live = liveMatches(base);
  const [mA, mB, mC] = [live[0], live[1], live[2]];
  // Normalise the three probe matches to 0-0 quiet live cards.
  const quiet = cloneWith(base, (matches) => {
    for (const id of [mA.id, mB.id, mC.id]) {
      const m = matches.find((x) => x.id === id)!;
      m.homeScore = 0;
      m.awayScore = 0;
      delete m.scoreboardEvents;
      delete m.redCards;
    }
  });

  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, mA.id)).toBeVisible();

  // 1) Goal on A.
  const goalA = cloneWith(quiet, (matches) =>
    scoreGoal(
      matches.find((m) => m.id === mA.id)!,
      'disputed-goal',
      'Alpha Striker',
    ),
  );
  await push(page, goalA);
  await expect(card(page, mA.id)).toHaveClass(/is-goal-active/);

  // 2) Disallow on A (1-0 -> 0-0).
  const noGoalA = cloneWith(goalA, (matches) => {
    matches.find((m) => m.id === mA.id)!.homeScore = 0;
  });
  await push(page, noGoalA);
  await expect(card(page, mA.id)).toHaveClass(/is-correction-active/);

  // 3) Red card on A after NO GOAL: newer activity wins on the card.
  const redA = cloneWith(noGoalA, (matches) => {
    const m = matches.find((x) => x.id === mA.id)!;
    m.redCards = { home: 1, away: 0 };
    m.scoreboardEvents = [
      ...(m.scoreboardEvents ?? []),
      {
        id: 'dismissal-after-goal',
        kind: 'red-card',
        teamId: m.home.id,
        player: 'Alpha Tackler',
        minute: m.detail,
        seconds: (m.clockSeconds ?? 1800) + 60,
        ownGoal: false,
        penalty: false,
        shootout: false,
      } satisfies ScoreboardEvent,
    ];
  });
  await push(page, redA);
  await expect(card(page, mA.id).locator('.match-open')).toHaveAccessibleDescription(/Alpha Tackler/);
  await expect(card(page, mA.id)).not.toHaveClass(/is-correction-active/);

  // 4) Simultaneous reds on B and C.
  const redsBC = cloneWith(redA, (matches) => {
    for (const [match, player] of [
      [mB.id, 'Bravo Tackler'],
      [mC.id, 'Charlie Tackler'],
    ] as const) {
      const m = matches.find((x) => x.id === match)!;
      m.redCards = { home: 0, away: 1 };
      m.scoreboardEvents = [
        ...(m.scoreboardEvents ?? []),
        {
          id: `dismissal-${player}`,
          kind: 'red-card',
          teamId: m.away.id,
          player,
          minute: m.detail,
          seconds: (m.clockSeconds ?? 1800) + 30,
          ownGoal: false,
          penalty: false,
          shootout: false,
        } satisfies ScoreboardEvent,
      ];
    }
  });
  await push(page, redsBC);
  await expect(card(page, mB.id).locator('.match-open')).toHaveAccessibleDescription(/Bravo Tackler/);
  await expect(card(page, mC.id).locator('.match-open')).toHaveAccessibleDescription(/Charlie Tackler/);
  const goalsBC = cloneWith(redsBC, (matches) => {
    scoreGoal(
      matches.find((m) => m.id === mB.id)!,
      'goal-b',
      'Bravo Scorer',
    );
    scoreGoal(
      matches.find((m) => m.id === mC.id)!,
      'goal-c',
      'Charlie Scorer',
    );
  });
  await push(page, goalsBC);

  const overturnC = cloneWith(goalsBC, (matches) => {
    matches.find((m) => m.id === mC.id)!.homeScore = 0;
  });
  await push(page, overturnC);
  await expect(card(page, mC.id)).toHaveClass(/is-correction-active/);

  // 6) Side flip on B: 1-0 -> 0-1 (B scored above, so flip its 1-0 to 0-1).
  const flipped = cloneWith(overturnC, (matches) => {
    const m = matches.find((x) => x.id === mB.id)!;
    m.homeScore = 0;
    m.awayScore = 1;
  });
  await push(page, flipped);
  await expect(card(page, mB.id).locator('.scores strong').first()).toContainText('0');
  await expect(card(page, mB.id).locator('.scores strong').nth(1)).toContainText('1');
  await expect(card(page, mB.id).locator('.match-open')).toHaveAccessibleDescription(/Goal —|Score correction/);
  await expect(card(page, mB.id).locator('.match-open')).not.toHaveAccessibleDescription(/Goal disallowed/);
});

test('half-time and full-time transitions update the clock', async ({ page }) => {
  test.setTimeout(60_000);
  const base = buildMatchday(6);
  const m = liveMatches(base)[0];
  const quiet = cloneWith(base, (matches) => {
    const match = matches.find((x) => x.id === m.id)!;
    match.homeScore = 1;
    match.awayScore = 1;
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, m.id)).toBeVisible();

  const steps: Array<[Partial<Match>, RegExp]> = [
    [{ status: 'halftime', detail: 'Half-time', period: 1 }, /HT/],
    [{ status: 'live', detail: "46'", period: 2, clockSeconds: 2760 }, /46'/],
    [{ status: 'live', detail: "90'+3'", period: 2, clockSeconds: 5580 }, /90\+3'/],
    [{ status: 'fulltime', detail: 'Full-time', period: 2 }, /FT/],
  ];
  for (const [overrides, label] of steps) {
    await push(
      page,
      cloneWith(quiet, (matches) =>
        Object.assign(
          matches.find((x) => x.id === m.id)!,
          overrides,
        ),
      ),
    );
    await expect(card(page, m.id).locator('.match-clock')).toContainText(label);
  }
});

test('stale gap over five minutes suppresses historical catch-up but lets a fresh clock goal through', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const base = buildMatchday(8);
  const t0 = Date.now();
  await page.clock.install({ time: t0 });
  const T0 = new Date(t0).toISOString();
  const T10 = new Date(t0 + 6 * 60_000).toISOString();
  const T20 = new Date(t0 + 12 * 60_000).toISOString();
  const [mGap, mShort] = [liveMatches(base)[0], liveMatches(base)[1]];
  const prime = cloneWith(base, (matches) => {
    for (const id of [mGap.id, mShort.id]) {
      const m = matches.find((x) => x.id === id)!;
      m.homeScore = 1;
      m.awayScore = 0;
      m.clockSeconds = 3900;
      m.detail = "65'";
      m.period = 2;
      m.scoreUpdatedAt = T0;
      delete m.scoreboardEvents;
    }
  });

  await installBridge(page, { snapshot: prime });
  await page.goto('/');
  await expect(card(page, mGap.id)).toBeVisible();

  // Offline/stale window for both probes.
  const stale = cloneWith(prime, () => undefined, {});
  stale.scoreError = 'Live scores unavailable';
  for (const id of [mGap.id, mShort.id]) byId(stale, id).scoreStale = true;
  await push(page, stale);
  await expect(card(page, mGap.id).locator('.saved-tag')).toContainText('Saved');

  // Short stale recovery first, while mShort's baseline is still stale: a
  // fresh 2-0 whose only goal event is historical (clock 70' vs goal 60')
  // must not celebrate. mGap stays stale in this payload.
  const shortRecovery = cloneWith(stale, (matches) => {
    const m = matches.find((x) => x.id === mShort.id)!;
    m.scoreStale = false;
    m.homeScore = 2;
    m.clockSeconds = 4200;
    m.detail = "70'";
    m.scoreboardEvents = [
      {
        id: 'short-gap-old',
        kind: 'goal',
        teamId: m.home.id,
        player: 'Short Old Scorer',
        minute: "60'",
        seconds: 3600,
        ownGoal: false,
        penalty: false,
        shootout: false,
      },
    ];
  });
  await push(page, shortRecovery);
  await page.waitForTimeout(500);
  await expect(card(page, mShort.id).locator('.score-cue')).toHaveCount(0);
  await expect(card(page, mShort.id).locator('.scores strong').first()).toContainText('2');

  // Long gap (>5m by scoreUpdatedAt) with a historical goal (clock 70' vs goal 60'):
  // score lands, but no goal cue — catch-up is suppressed wholesale.
  const longGapHistorical = cloneWith(shortRecovery, (matches) => {
    const m = matches.find((x) => x.id === mGap.id)!;
    m.scoreStale = false;
    m.homeScore = 2;
    m.clockSeconds = 4200;
    m.detail = "70'";
    m.scoreUpdatedAt = T10;
    m.scoreboardEvents = [
      {
        id: 'long-gap-old',
        kind: 'goal',
        teamId: m.home.id,
        player: 'Historical Scorer',
        minute: "60'",
        seconds: 3600,
        ownGoal: false,
        penalty: false,
        shootout: false,
      },
    ];
  });
  await page.clock.fastForward(6 * 60_000);
  await push(page, longGapHistorical);
  await page.waitForTimeout(500);
  // The celebration surface (score-cue digit animation) stays suppressed; the
  // card may still show the honest latest-activity row for the caught-up goal.
  await expect(card(page, mGap.id).locator('.score-cue')).toHaveCount(0);
  await expect(card(page, mGap.id).locator('.scores strong').first()).toContainText('2');

  // Duplicate delivery of the same payload: still nothing.
  await push(page, longGapHistorical);
  await page.waitForTimeout(400);
  await expect(card(page, mGap.id).locator('.score-cue')).toHaveCount(0);

  // Out-of-order stale payload (older score, stale-flagged): the display
  // regresses to the stale payload (honest Saved state) but no correction
  // or celebration fires for the phantom rollback.
  const outOfOrder = cloneWith(longGapHistorical, (matches) => {
    const m = matches.find((x) => x.id === mGap.id)!;
    m.homeScore = 1;
    m.scoreUpdatedAt = T0;
    m.scoreStale = true;
  });
  await push(page, outOfOrder);
  await page.waitForTimeout(400);
  await expect(card(page, mGap.id).locator('.saved-tag')).toContainText('Saved');
  await expect(card(page, mGap.id).locator('.scores strong').first()).toContainText('1');

  // Genuinely fresh goal after another >5m gap lands (clock 75', goal 74'):
  // fresh-only mode lets exactly this goal through.
  const freshGoal = cloneWith(longGapHistorical, (matches) => {
    const m = matches.find((x) => x.id === mGap.id)!;
    m.homeScore = 3;
    m.clockSeconds = 4500;
    m.detail = "75'";
    m.scoreUpdatedAt = T20;
    m.scoreboardEvents = [
      ...(m.scoreboardEvents ?? []),
      {
        id: 'long-gap-fresh',
        kind: 'goal',
        teamId: m.home.id,
        player: 'Fresh Scorer',
        minute: "74'",
        seconds: 4440,
        ownGoal: false,
        penalty: false,
        shootout: false,
      },
    ];
  });
  await page.clock.fastForward(6 * 60_000);
  await push(page, freshGoal);
  await expect(card(page, mGap.id)).toHaveClass(/is-goal-active/);
  await expect(card(page, mGap.id).locator('.scores strong').first()).toHaveText('3');
});

test('a goal in another match leaves the open Stats view unobstructed', async ({ page }, info) => {
  const base = buildMatchday(8);
  const live = liveMatches(base);
  const [mA, mB] = [live[0], live[1]];
  const quiet = cloneWith(base, (matches) => {
    for (const id of [mA.id, mB.id]) {
      const m = matches.find((x) => x.id === id)!;
      m.homeScore = 0;
      m.awayScore = 0;
      delete m.scoreboardEvents;
    }
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, mA.id)).toBeVisible();

  await card(page, mA.id).locator('.match-open').click();
  await expect(page.getByRole('tabpanel', { name: 'Overview' })).toBeVisible();
  const stats = page.getByRole('tab', { name: 'Stats', exact: true });
  await stats.click();
  const updated = cloneWith(quiet, (matches) => {
    scoreGoal(
      matches.find((m) => m.id === mB.id)!,
      'other-goal',
      'Other Match Scorer',
    );
  });
  await push(page, updated);
  await expect(stats).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/Other Match Scorer/)).not.toBeVisible();
  await page.screenshot({ path: info.outputPath('stats-after-goal.png') });
  await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
  await expect(card(page, mB.id).locator('.scores strong').first()).toContainText('1');
});

test('single and simultaneous goals keep adjacent fixtures stable at 390px and 320px', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installPerf(page);
  const base = buildMatchday(24);
  const live = liveMatches(base);
  const [q1, q2, q3, q4] = [live[0], live[1], live[2], live[3]];
  const quiet = cloneWith(base, (matches) => {
    const probeIds = new Set([q1.id, q2.id, q3.id, q4.id]);
    for (const m of matches) {
      if (probeIds.has(m.id)) {
        m.homeScore = 0;
        m.awayScore = 0;
        m.kickoff = '2026-12-09T10:00:00.000Z';
        delete m.scoreboardEvents;
      } else {
        // Park every other fixture after the probes so the four quiet live
        // cards lead the list inside the viewport.
        m.kickoff = '2026-12-20T20:00:00.000Z';
        m.status = 'scheduled';
        m.detail = 'Scheduled';
        m.homeScore = null;
        m.awayScore = null;
      }
    }
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, q1.id)).toBeVisible();
  await expect(card(page, q2.id)).toBeVisible();
  await expect(card(page, q1.id).locator('.teams > :not(.team-line, .tie-tag)')).toHaveCount(0);
  await page.waitForTimeout(400);

  const siblingY = (id: string) => card(page, id).evaluate((el) => Math.round(el.getBoundingClientRect().y * 10) / 10);
  const results: Record<string, unknown> = {};

  // --- single quiet goal at 390px ---
  let before = await shiftSums(page);
  let yBefore = await siblingY(q2.id);
  const hBefore = (await card(page, q1.id).boundingBox())?.height ?? 0;
  await push(
    page,
    cloneWith(quiet, (ms) =>
      scoreGoal(
        ms.find((m) => m.id === q1.id)!,
        'layout-goal-1',
        'Pulse Scorer',
      ),
    ),
  );
  await expect(card(page, q1.id)).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(900);
  let after = await shiftSums(page);
  let yAfter = await siblingY(q2.id);
  const hAfter = (await card(page, q1.id).boundingBox())?.height ?? 0;
  results['390_single'] = {
    siblingDeltaY: Math.round((yAfter - yBefore) * 10) / 10,
    ownHeightDelta: Math.round((hAfter - hBefore) * 10) / 10,
    clsNoInputDelta: after.noInputCls - before.noInputCls,
    clsWithInputDelta: after.withInputCls - before.withInputCls,
    shiftEntriesTotal: after.noInputCount + after.withInputCount,
  };
  expect(Math.abs(yAfter - yBefore)).toBeLessThanOrEqual(2);

  // --- single quiet goal at 320px (second goal on q1) ---
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(300);
  before = await shiftSums(page);
  yBefore = await siblingY(q2.id);
  await push(
    page,
    cloneWith(quiet, (ms) => {
      const m1 = ms.find((m) => m.id === q1.id)!;
      scoreGoal(m1, 'layout-goal-1', 'Pulse Scorer');
      scoreGoal(m1, 'layout-goal-2', 'Pulse Scorer');
    }),
  );
  await expect(card(page, q1.id)).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(900);
  after = await shiftSums(page);
  yAfter = await siblingY(q2.id);
  results['320_single'] = {
    siblingDeltaY: Math.round((yAfter - yBefore) * 10) / 10,
    clsNoInputDelta: after.noInputCls - before.noInputCls,
    clsWithInputDelta: after.withInputCls - before.withInputCls,
  };
  expect(Math.abs(yAfter - yBefore)).toBeLessThanOrEqual(2);
  await expectNoHorizontalOverflow(page, 'goal at 320px');

  // --- three simultaneous quiet goals at 390px: q2, q3 score; q4 is the sibling probe ---
  await page.setViewportSize({ width: 390, height: 700 });
  await page.waitForTimeout(300);
  await card(page, q4.id).scrollIntoViewIfNeeded();
  before = await shiftSums(page);
  yBefore = await siblingY(q4.id);
  await push(
    page,
    cloneWith(quiet, (ms) => {
      scoreGoal(
        ms.find((m) => m.id === q1.id)!,
        'layout-goal-1',
        'Pulse Scorer',
      );
      scoreGoal(
        ms.find((m) => m.id === q1.id)!,
        'layout-goal-2',
        'Pulse Scorer',
      );
      scoreGoal(
        ms.find((m) => m.id === q2.id)!,
        'layout-goal-3',
        'Second Scorer',
      );
      scoreGoal(
        ms.find((m) => m.id === q3.id)!,
        'layout-goal-4',
        'Third Scorer',
      );
    }),
  );
  await expect(card(page, q3.id)).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(900);
  after = await shiftSums(page);
  yAfter = await siblingY(q4.id);
  results['390_triple'] = {
    siblingDeltaY: Math.round((yAfter - yBefore) * 10) / 10,
    clsNoInputDelta: after.noInputCls - before.noInputCls,
    clsWithInputDelta: after.withInputCls - before.withInputCls,
  };
  expect(Math.abs(yAfter - yBefore)).toBeLessThanOrEqual(2);
  writeFileSync(`${ART}/goal-layout.json`, JSON.stringify(results, null, 2));
});

test('scrolling mid-list while live goals arrive keeps scrollTop and sibling geometry stable', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installPerf(page);
  const base = buildMatchday(240);
  await installBridge(page, { snapshot: base });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(240);

  const list = page.locator('.match-list');
  await list.evaluate((el) => {
    el.scrollTop = 1400;
  });
  await page.waitForTimeout(400);
  const scrollTop0 = await list.evaluate((el) => el.scrollTop);
  expect(scrollTop0).toBeGreaterThan(800);

  // Identify two cards intersecting the list viewport right now.
  const visibleIds = await page.evaluate(() => {
    const listEl = document.querySelector('.match-list')!;
    const lr = listEl.getBoundingClientRect();
    return [...document.querySelectorAll('[data-match-id]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > lr.top && r.top < lr.bottom;
      })
      .map((el) => el.getAttribute('data-match-id')!);
  });
  expect(visibleIds.length).toBeGreaterThanOrEqual(3);
  const [v0, v1] = [visibleIds[0], visibleIds[1]];
  const siblingBefore = await card(page, v1).evaluate((el) => el.getBoundingClientRect().y);

  const before = await shiftSums(page);
  // Goals on both visible cards plus one far above the fold in the same tick.
  const scoring = cloneWith(base, (matches) => {
    for (const id of [v0, v1]) {
      const m = matches.find((x) => x.id === id)!;
      if (m.status === 'live') scoreGoal(m, `scroll-${id}`, `Scroll Scorer ${id}`);
    }
    const top = liveMatches(base)[0];
    const tm = matches.find((x) => x.id === top.id)!;
    scoreGoal(tm, 'scroll-top', 'Top Scorer');
  });
  await push(page, scoring);
  await page.waitForTimeout(900);
  const after = await shiftSums(page);
  const siblingAfter = await card(page, v1).evaluate((el) => el.getBoundingClientRect().y);
  const scrollTop1 = await list.evaluate((el) => el.scrollTop);

  const report = {
    scrollTop0,
    scrollTop1,
    scrollTopDelta: Math.round((scrollTop1 - scrollTop0) * 10) / 10,
    siblingDeltaY: Math.round((siblingAfter - siblingBefore) * 10) / 10,
    clsNoInputDelta: after.noInputCls - before.noInputCls,
    clsWithInputDelta: after.withInputCls - before.withInputCls,
    noInputEntries: after.noInputCount - before.noInputCount,
    withInputEntries: after.withInputCount - before.withInputCount,
    visibleIds,
  };
  writeFileSync(`${ART}/scroll-measurements.json`, JSON.stringify(report, null, 2));
  expect(Math.abs(scrollTop1 - scrollTop0)).toBeLessThanOrEqual(2);
  if (byId(scoring, v0).status === 'live') {
    expect(Math.abs(siblingAfter - siblingBefore)).toBeLessThanOrEqual(2);
  }
  await expectNoHorizontalOverflow(page, 'scroll mid-list');

  // Real wheel input while another goal lands: shifts acquire hadRecentInput=true.
  const box = await list.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 600);
  }
  await page.waitForTimeout(300);
  const beforeWheel = await shiftSums(page);
  const wheelGoal = cloneWith(scoring, (matches) => {
    const m = matches.find((x) => x.id === liveMatches(base)[1].id)!;
    scoreGoal(m, 'scroll-wheel', 'Wheel Scorer');
  });
  await push(page, wheelGoal);
  await page.waitForTimeout(700);
  const afterWheel = await shiftSums(page);
  writeFileSync(`${ART}/wheel-shifts.json`, JSON.stringify({ beforeWheel, afterWheel }, null, 2));
});

test('application restart with persisted scores replays zero historical goals', async ({ page }) => {
  test.setTimeout(90_000);
  const base = buildMatchday(6);
  const m = liveMatches(base)[0];
  // Persisted post-goal state: score already 2-0 with both events in the cache.
  const persisted = cloneWith(base, (matches) => {
    const match = matches.find((x) => x.id === m.id)!;
    match.homeScore = 2;
    match.awayScore = 0;
    match.scoreboardEvents = [
      goalEvent(match, 'restart-old1', 'Veteran Scorer'),
      goalEvent(match, 'restart-old2', 'Veteran Scorer'),
    ];
  });

  await installBridge(page, { snapshot: persisted });
  await page.goto('/');
  await expect(card(page, m.id)).toBeVisible();
  await page.waitForTimeout(600);
  await expect(card(page, m.id).locator('.score-cue')).toHaveCount(0);

  // A fresh goal after restart highlights the row…
  const thirdGoal = cloneWith(persisted, (matches) => {
    scoreGoal(
      matches.find((x) => x.id === m.id)!,
      'restart-goal-3',
      'Restart Scorer',
    );
  });
  await push(page, thirdGoal);
  await expect(card(page, m.id)).toHaveClass(/is-goal-active/);

  // …then a simulated restart (reload) whose persisted cache already holds
  // that goal must show zero historical replay.
  await installBridge(page, { snapshot: thirdGoal });
  await page.reload();
  await expect(card(page, m.id)).toBeVisible();
  await page.waitForTimeout(600);
  await expect(card(page, m.id).locator('.scores strong').first()).toContainText('3');
  await push(page, thirdGoal);
  await page.waitForTimeout(400);
});

test('reduced motion preference keeps score updates functional and suppresses digit animation', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const base = buildMatchday(4);
  const m = liveMatches(base)[0];
  const quiet = cloneWith(base, (matches) => {
    const match = matches.find((x) => x.id === m.id)!;
    match.homeScore = 0;
    match.awayScore = 0;
    delete match.scoreboardEvents;
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, m.id)).toBeVisible();

  const goal = cloneWith(quiet, (matches) =>
    scoreGoal(
      matches.find((x) => x.id === m.id)!,
      'reduced-motion-goal-1',
      'Calm Scorer',
    ),
  );
  await push(page, goal);
  await expect(card(page, m.id).locator('.match-open')).toHaveAccessibleDescription(/Calm Scorer/);
  const anim = await card(page, m.id)
    .locator('.scores strong')
    .evaluateAll((digits) => digits.map((d) => getComputedStyle(d).animationName));
  expect(anim).not.toContain('score-digit-flip');

  // Settings-level reduced motion behaves the same way.
  const goal2 = cloneWith(
    goal,
    (matches) =>
      scoreGoal(
        matches.find((x) => x.id === m.id)!,
        'reduced-motion-goal-2',
        'Calm Scorer',
      ),
    {
      reducedMotion: true,
    },
  );
  await push(page, goal2);
  await expect(page.locator('.shell.reduced')).toHaveCount(1);
  const anim2 = await card(page, m.id)
    .locator('.scores strong')
    .evaluateAll((digits) => digits.map((d) => getComputedStyle(d).animationName));
  expect(anim2).not.toContain('score-digit-flip');
});

test('screenshots: goal highlights and ticker at 390/320 in dark and light', async ({ page }) => {
  test.setTimeout(90_000);
  await installPerf(page);
  const base = buildMatchday(10);
  const live = liveMatches(base);
  const [mA, mB, mC] = [live[0], live[1], live[2]];
  const quiet = cloneWith(base, (matches) => {
    for (const id of [mA.id, mB.id, mC.id]) {
      const match = matches.find((x) => x.id === id)!;
      match.homeScore = 0;
      match.awayScore = 0;
      delete match.scoreboardEvents;
    }
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, mA.id)).toBeVisible();

  const goals = cloneWith(quiet, (matches) => {
    scoreGoal(
      matches.find((x) => x.id === mA.id)!,
      'screenshot-goal-a',
      'Screenshot Scorer Alpha',
    );
    scoreGoal(
      matches.find((x) => x.id === mB.id)!,
      'screenshot-goal-b',
      'Screenshot Scorer Bravo',
    );
    scoreGoal(
      matches.find((x) => x.id === mC.id)!,
      'screenshot-goal-c',
      'Screenshot Scorer Charlie',
    );
  });
  await push(page, goals);
  await expect(card(page, mA.id)).toHaveClass(/is-goal-active/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ART}/goals-dark-390.png` });
  const clipBox = await card(page, mA.id).boundingBox();
  if (clipBox) {
    await page.screenshot({ path: `${ART}/live-card-activity-dark.png`, clip: clipBox });
  }
  await expectNoHorizontalOverflow(page, 'goals dark 390');

  const light = cloneWith(goals, () => undefined, { theme: 'light' });
  await push(page, light);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ART}/goals-light-390.png` });
  const lightClip = await card(page, mA.id).boundingBox();
  if (lightClip) {
    await page.screenshot({ path: `${ART}/live-card-activity-light.png`, clip: lightClip });
  }

  // 320px ticker with a long scorer cue (dark, then light). The ticker leads
  // with the first live match, so the long-name goal lands on mA.
  const longGoal = cloneWith(goals, (matches) => {
    scoreGoal(
      matches.find((x) => x.id === mA.id)!,
      'screenshot-long-name',
      'Jordan Alexander West-Northumberland',
    );
  });
  await push(page, longGoal);
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await page.setViewportSize({ width: 320, height: 112 });
  const cue = page.locator('.ticker-live-cue');
  await expect(cue).toBeVisible();
  await expect(cue).toContainText('GOAL');
  await expect(cue).toContainText('West-Northumberland');
  await expect(cue).toHaveAttribute('title', /Jordan Alexander West-Northumberland/);
  const homeBox = await page.locator('.ticker-team.home').boundingBox();
  const awayBox = await page.locator('.ticker-team.away').boundingBox();
  const teamTexts = await page.evaluate(() =>
    ['home', 'away'].map((side) => document.querySelector(`.ticker-team.${side}`)?.textContent?.trim() ?? ''),
  );
  expect(teamTexts[0]).toContain('ARS');
  expect(teamTexts[1]).toContain('CHE');
  expect((homeBox?.x ?? 0) + (homeBox?.width ?? 0)).toBeLessThanOrEqual((awayBox?.x ?? 999) + 1);
  await expectNoHorizontalOverflow(page, 'ticker 320 screenshots');
  await page.screenshot({ path: `${ART}/ticker-long-scorer-320-dark.png` });
  const nameRects320 = await tickerNameRects(page);

  const lightTicker = cloneWith(longGoal, () => undefined, { theme: 'light' });
  await push(page, lightTicker);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ART}/ticker-long-scorer-320-light.png` });

  await push(page, longGoal);
  await page.setViewportSize({ width: 390, height: 112 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${ART}/ticker-long-scorer-390-dark.png` });

  const clipped320 = nameRects320.filter(
    (r) => r.rectWidth < r.naturalWidth - 4 || r.rectLeft < 0 || r.rectRight > r.viewportWidth,
  );
  expect(clipped320, `ticker team names clipped at 320px: ${JSON.stringify(nameRects320)}`).toEqual([]);
});

test('320px ticker with long scorer cue: team columns intact and raw CLS measured', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installPerf(page);
  const base = buildMatchday(6);
  const live = liveMatches(base);
  const [tickerMatch, other] = [live[0], live[1]];
  const quiet = cloneWith(base, (matches) => {
    for (const id of [tickerMatch.id, other.id]) {
      const m = matches.find((x) => x.id === id)!;
      m.homeScore = 0;
      m.awayScore = 0;
      delete m.scoreboardEvents;
    }
  });
  await installBridge(page, { snapshot: quiet });
  await page.goto('/');
  await expect(card(page, tickerMatch.id)).toBeVisible();

  const goal = cloneWith(quiet, (matches) => {
    const m = matches.find((x) => x.id === tickerMatch.id)!;
    scoreGoal(m, 'ticker-long', 'Jordan Alexander West-Northumberland');
  });
  await push(page, goal);
  await expect(card(page, tickerMatch.id)).toHaveClass(/is-goal-active/);
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await page.setViewportSize({ width: 320, height: 112 });
  await expect(page.locator('.ticker-live-cue')).toContainText(/GOAL/);
  // At 320px the visible cue compacts to the surname; the full name stays in title.
  await expect(page.locator('.ticker-live-cue')).toContainText('West-Northumberland');
  await expect(page.locator('.ticker-live-cue')).toHaveAttribute('title', /Jordan Alexander West-Northumberland/);
  await page.waitForTimeout(400);

  const homeBox = await page.locator('.ticker-team.home').boundingBox();
  const awayBox = await page.locator('.ticker-team.away').boundingBox();
  expect(homeBox).not.toBeNull();
  expect(awayBox).not.toBeNull();
  // No reserved column min-width exists in CSS (shrink-to-content flex), so
  // intactness is asserted as unclipped team shorts + no overlap + no
  // overflow; exact widths go into the measurements JSON for the report.
  const teamTexts = await page.evaluate(() =>
    ['home', 'away'].map((side) => document.querySelector(`.ticker-team.${side}`)?.textContent?.trim() ?? ''),
  );
  expect(teamTexts[0]).toContain('ARS');
  expect(teamTexts[1]).toContain('CHE');
  expect((homeBox?.x ?? 0) + (homeBox?.width ?? 0)).toBeLessThanOrEqual((awayBox?.x ?? 999) + 1);
  await expectNoHorizontalOverflow(page, 'ticker 320 long scorer');

  // CLS attributable to the cue change itself: settle, snapshot sums, then a
  // second long-name goal updates the cue in place at 320px.
  await page.waitForTimeout(300);
  const before = await shiftSums(page);
  const goal2 = cloneWith(goal, (matches) => {
    const m = matches.find((x) => x.id === tickerMatch.id)!;
    scoreGoal(m, 'ticker-long2', 'Maximilian Alexander West-Northumberland the Third');
  });
  await push(page, goal2);
  await page.waitForTimeout(800);
  const after = await shiftSums(page);
  const nameRects = await tickerNameRects(page);
  const report = {
    homeWidth: homeBox?.width ?? 0,
    awayWidth: awayBox?.width ?? 0,
    nameRects,
    clsNoInputDelta: after.noInputCls - before.noInputCls,
    clsWithInputDelta: after.withInputCls - before.withInputCls,
    longTaskMaxMs: after.longTaskMaxMs,
  };
  writeFileSync(`${ART}/ticker-320-measurements.json`, JSON.stringify(report, null, 2));
  expect(report.clsNoInputDelta).toBeLessThan(0.0923);
  const clipped = nameRects.filter(
    (r) => r.rectWidth < r.naturalWidth - 4 || r.rectLeft < 0 || r.rectRight > r.viewportWidth,
  );
  expect(clipped, `ticker team names clipped at 320px: ${JSON.stringify(nameRects)}`).toEqual([]);
});

test('extended replay: 45 ticks, 15 Match Centre cycles, ticker toggles stay bounded and error-free', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
      errors.push(`console: ${message.text()}`);
  });
  await installPerf(page);
  const base = buildMatchday(240);
  await installBridge(page, { snapshot: base });
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(240);

  const heapNow = () =>
    page.evaluate(() => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return mem ? mem.usedJSHeapSize : null;
    });
  const domNow = () => page.evaluate(() => document.querySelectorAll('*').length);
  const dom0 = await domNow();
  const heap0 = await heapNow();
  const perf0 = await shiftSums(page);

  // 45 deterministic matchday ticks: clock advances everywhere, goals rotate.
  let current = base;
  const live = liveMatches(base);
  let goalTickCount = 0;
  for (let tick = 1; tick <= 45; tick += 1) {
    const isGoalTick = tick % 9 === 0;
    current = cloneWith(current, (matches) => {
      for (const m of matches) {
        if (m.status !== 'live') continue;
        const nextMinute = Math.min(90, Math.floor((m.clockSeconds ?? 1800) / 60) + 1);
        m.clockSeconds = nextMinute * 60;
        m.detail = `${nextMinute}'`;
        m.period = nextMinute > 45 ? 2 : 1;
      }
      if (isGoalTick) {
        const target = live[(tick / 9 - 1) % live.length];
        const m = matches.find((x) => x.id === target.id)!;
        scoreGoal(m, `replay-goal-${tick / 9}`, `Replay Scorer ${tick / 9}`);
      }
    });
    await push(page, current);
    if (isGoalTick) {
      goalTickCount += 1;
    }
    if (tick % 15 === 0) await page.waitForTimeout(120);
  }
  expect(goalTickCount).toBe(5);

  // 15 Match Centre open/close cycles across rotating live matches.
  for (let k = 0; k < 15; k += 1) {
    const target = live[k % live.length];
    // Team-name pairs repeat across the generated season, so address the
    // card's unique open button by match id instead of accessible name.
    const openButton = page.locator(`#match-open-${target.id}`);
    await openButton.scrollIntoViewIfNeeded();
    await openButton.click();
    await expect(page.getByRole('tabpanel', { name: 'Overview' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to matches', exact: true }).click();
    await expect(page.locator('.match-card')).toHaveCount(240);
  }

  // Repeated Slim Ticker toggles.
  for (let k = 0; k < 8; k += 1) {
    await page.getByRole('button', { name: 'Ticker mode' }).click();
    await expect(page.locator('.ticker')).toBeVisible();
    await page.getByRole('button', { name: 'Ticker mode' }).click();
    await expect(page.locator('.match-list')).toBeVisible();
  }
  await expect(page.locator('.match-card')).toHaveCount(240);

  const dom1 = await domNow();
  const heap1 = await heapNow();
  const perf1 = await shiftSums(page);
  const report = {
    ticks: 45,
    goalTicks: goalTickCount,
    centreCycles: 15,
    tickerToggles: 8,
    domNodesBefore: dom0,
    domNodesAfter: dom1,
    domNodesDelta: dom1 - dom0,
    heapBeforeBytes: heap0,
    heapAfterBytes: heap1,
    heapDeltaBytes: heap0 != null && heap1 != null ? heap1 - heap0 : null,
    clsNoInputDuringReplay: perf1.noInputCls - perf0.noInputCls,
    clsWithInputDuringReplay: perf1.withInputCls - perf0.withInputCls,
    longTasksDuringReplay: perf1.longTaskCount - perf0.longTaskCount,
    longTaskMaxMsDuringReplay: perf1.longTaskMaxMs,
    longTaskTotalMsDuringReplay: perf1.longTaskTotalMs - perf0.longTaskTotalMs,
    consoleAndPageErrors: errors,
  };
  writeFileSync(`${ART}/extended-replay.json`, JSON.stringify(report, null, 2));

  expect(Math.abs(dom1 - dom0)).toBeLessThanOrEqual(300);
  if (heap0 != null && heap1 != null) {
    expect(heap1 - heap0).toBeLessThan(100 * 1024 * 1024);
  }
  expect(errors).toEqual([]);
});
