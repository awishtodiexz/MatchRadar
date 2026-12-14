import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { defaults } from '../../src/test-fixtures/fixtures';
import type { Match, Snapshot } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

const ARTIFACTS = join(process.cwd(), 'verification', 'artifacts', 'refinements');

const atm = { id: '1068', name: 'Atlético Madrid', short: 'ATM' };
const bet = { id: '244', name: 'Real Betis', short: 'BET' };

const atmBetisMatch: Match = {
  id: 'atm-betis-5-6',
  league: 'laLiga',
  competition: 'La Liga',
  home: atm,
  away: bet,
  homeScore: 5,
  awayScore: 6,
  kickoff: '2026-12-06T20:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};

const lowScoringMatch: Match = {
  id: 'milan-parma-1-0',
  league: 'serieA',
  competition: 'Serie A',
  home: { id: '103', name: 'AC Milan', short: 'ACM' },
  away: { id: '115', name: 'Parma', short: 'PAR' },
  homeScore: 1,
  awayScore: 0,
  kickoff: '2026-12-06T17:00:00Z',
  status: 'fulltime',
  detail: 'Full-time',
};

const now = Date.now();
const hoursFromNow = (h: number) => new Date(now + h * 3_600_000).toISOString();

const upcomingMatches: Match[] = [
  {
    id: 'up-venezia',
    league: 'serieA',
    competition: 'Serie A',
    home: { id: '17530', name: 'Venezia', short: 'VEN' },
    away: { id: '3997', name: 'Sassuolo', short: 'SAS' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(8.85),
    status: 'scheduled',
    detail: 'Scheduled',
  },
  {
    id: 'up-fiorentina',
    league: 'serieA',
    competition: 'Serie A',
    home: { id: '109', name: 'Fiorentina', short: 'FIO' },
    away: { id: '2925', name: 'Cagliari', short: 'CAG' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(11.1),
    status: 'scheduled',
    detail: 'Scheduled',
  },
  {
    id: 'up-sevilla',
    league: 'laLiga',
    competition: 'La Liga',
    home: { id: '243', name: 'Sevilla', short: 'SEV' },
    away: { id: '99', name: 'Málaga', short: 'MCF' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(11.35),
    status: 'scheduled',
    detail: 'Scheduled',
  },
  {
    id: 'up-ucl-barca',
    league: 'championsLeague',
    competition: 'Champions League',
    home: { id: '83', name: 'Barcelona', short: 'BAR' },
    away: { id: '382', name: 'Manchester City', short: 'MCI' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(33),
    status: 'scheduled',
    detail: 'Scheduled',
  },
  {
    id: 'up-ucl-bayern',
    league: 'championsLeague',
    competition: 'Champions League',
    home: { id: '132', name: 'Bayern Munich', short: 'BAY' },
    away: { id: '494', name: 'Slavia Prague', short: 'SLA' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(33),
    status: 'scheduled',
    detail: 'Scheduled',
  },
  {
    id: 'up-ucl-psg',
    league: 'championsLeague',
    competition: 'Champions League',
    home: { id: '362', name: 'Aston Villa', short: 'AVL' },
    away: { id: '160', name: 'Paris Saint-Germain', short: 'PSG' },
    homeScore: null,
    awayScore: null,
    kickoff: hoursFromNow(31.5),
    status: 'scheduled',
    detail: 'Scheduled',
  },
];

const atmBetisSummary: MatchSummary = {
  matchId: atmBetisMatch.id,
  venue: 'Riyadh Air Metropolitano',
  venueCity: 'Madrid',
  capacity: 70460,
  seasonName: '2026-27',
  broadcasts: ['ESPN Deportes', 'ESPN+'],
  attendance: 67006,
  updatedAt: '2026-12-06T22:15:00Z',
  stale: false,
  error: null,
  formations: { [atm.id]: '4-4-2', [bet.id]: '4-2-3-1' },
  events: [
    {
      id: 'g1',
      minute: "6'",
      period: 1,
      seconds: 360,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 1, Real Betis 0. Marc Pubill (Atlético Madrid) right footed shot from the centre of the box. Assisted by Lee Kang-In.',
      teamId: atm.id,
      participants: ['Marc Pubill', 'Lee Kang-In'],
    },
    {
      id: 's1',
      minute: "14'",
      period: 1,
      seconds: 840,
      kind: 'shot-on',
      text: 'Attempt saved.',
      teamId: atm.id,
      participants: ['Julián Álvarez'],
    },
    {
      id: 'g2',
      minute: "31'",
      period: 1,
      seconds: 1860,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 2, Real Betis 0. Giuliano Simeone (Atlético Madrid) right footed shot. Assisted by Jonathan David.',
      teamId: atm.id,
      participants: ['Giuliano Simeone', 'Jonathan David'],
    },
    {
      id: 'g3',
      minute: "39'",
      period: 1,
      seconds: 2340,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 2, Real Betis 1. Isco (Real Betis) right footed shot from the edge of the box. Assisted by Héctor Bellerín.',
      teamId: bet.id,
      participants: ['Isco', 'Héctor Bellerín'],
    },
    {
      id: 'ht',
      minute: "45+2'",
      period: 1,
      seconds: 2820,
      kind: 'halftime',
      text: 'First half ends.',
      teamId: null,
    },
    {
      id: 'g4',
      minute: "46'",
      period: 2,
      seconds: 2760,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 2, Real Betis 2. Abde Ezzalzouli (Real Betis) right footed shot. Assisted by Nelson Deossa.',
      teamId: bet.id,
      participants: ['Abde Ezzalzouli', 'Nelson Deossa'],
    },
    {
      id: 'g5',
      minute: "51'",
      period: 2,
      seconds: 3060,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 2, Real Betis 3. Cucho Hernández (Real Betis) header from the centre of the box. Assisted by Pablo Fornals.',
      teamId: bet.id,
      participants: ['Cucho Hernández', 'Pablo Fornals'],
    },
    {
      id: 'g6',
      minute: "55'",
      period: 2,
      seconds: 3300,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 2, Real Betis 4. Nelson Deossa (Real Betis) left footed shot. Assisted by Pablo Fornals.',
      teamId: bet.id,
      participants: ['Nelson Deossa', 'Pablo Fornals'],
    },
    {
      id: 'sub-b1',
      minute: "58'",
      period: 2,
      seconds: 3480,
      kind: 'substitution',
      text: 'Substitution, Real Betis. Dani Ceballos replaces Isco.',
      teamId: bet.id,
      participants: ['Dani Ceballos', 'Isco'],
    },
    {
      id: 'g7',
      minute: "64'",
      period: 2,
      seconds: 3840,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 3, Real Betis 4. Álex Baena (Atlético Madrid) right footed shot.',
      teamId: atm.id,
      participants: ['Álex Baena'],
    },
    {
      id: 'g8',
      minute: "67'",
      period: 2,
      seconds: 4020,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 4, Real Betis 4. Jonathan David (Atlético Madrid) right footed shot from very close range to the centre of the goal. Assisted by Julián Álvarez.',
      teamId: atm.id,
      participants: ['Jonathan David', 'Julián Álvarez'],
    },
    {
      id: 's-peak',
      minute: "68'",
      period: 2,
      seconds: 4080,
      kind: 'shot-on',
      text: 'Attempt saved by Álvaro Valles.',
      teamId: atm.id,
      participants: ['Álex Baena'],
    },
    {
      id: 'sub-b2',
      minute: "70'",
      period: 2,
      seconds: 4200,
      kind: 'substitution',
      text: 'Substitution, Real Betis. Antony replaces Pablo Fornals.',
      teamId: bet.id,
      participants: ['Antony', 'Pablo Fornals'],
    },
    {
      id: 'sub-b3',
      minute: "70'",
      period: 2,
      seconds: 4205,
      kind: 'substitution',
      text: 'Substitution, Real Betis. Troy Parrott replaces Cucho Hernández.',
      teamId: bet.id,
      participants: ['Troy Parrott', 'Cucho Hernández'],
    },
    {
      id: 'sub-b4',
      minute: "77'",
      period: 2,
      seconds: 4620,
      kind: 'substitution',
      text: 'Substitution, Real Betis. Ángel Ortiz replaces Héctor Bellerín.',
      teamId: bet.id,
      participants: ['Ángel Ortiz', 'Héctor Bellerín'],
    },
    {
      id: 'yc1',
      minute: "78'",
      period: 2,
      seconds: 4680,
      kind: 'yellow-card',
      text: 'Marc Bartra (Real Betis) is shown the yellow card for a bad foul.',
      teamId: bet.id,
      participants: ['Marc Bartra'],
      reason: 'Bad foul',
    },
    {
      id: 'var1',
      minute: "81'",
      period: 2,
      seconds: 4850,
      kind: 'var---referee-decision-cancelled',
      text: 'VAR Decision: Other Decision Cancelled.',
      teamId: atm.id,
      participants: ['Alejandro Grimaldo'],
    },
    {
      id: 'g9',
      minute: "81'",
      period: 2,
      seconds: 4860,
      kind: 'penalty---scored',
      text: 'Goal! Atlético Madrid 5, Real Betis 4. Alejandro Grimaldo (Atlético Madrid) converts the penalty with a left footed shot to the centre of the goal.',
      teamId: atm.id,
      participants: ['Alejandro Grimaldo'],
    },
    {
      id: 'g10',
      minute: "86'",
      period: 2,
      seconds: 5160,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 5, Real Betis 5. Troy Parrott (Real Betis) right footed shot from the centre of the box to the bottom left corner. Assisted by Dani Ceballos with a through ball.',
      teamId: bet.id,
      participants: ['Troy Parrott', 'Dani Ceballos'],
    },
    {
      id: 'f1',
      minute: "90'",
      period: 2,
      seconds: 5400,
      kind: 'foul',
      text: 'Foul by Natan on Jonathan David.',
      teamId: bet.id,
      participants: ['Natan', 'Jonathan David'],
    },
    {
      id: 'c1',
      minute: "90'",
      period: 2,
      seconds: 5405,
      kind: 'corner',
      text: 'Corner, Atlético Madrid. Conceded by Ángel Ortiz.',
      teamId: atm.id,
    },
    {
      id: 'yc2',
      minute: "90+5'",
      period: 2,
      seconds: 5700,
      kind: 'yellow-card',
      text: 'Dani Ceballos (Real Betis) is shown the yellow card for a bad foul.',
      teamId: bet.id,
      participants: ['Dani Ceballos'],
      reason: 'Bad foul',
    },
    {
      id: 's-late',
      minute: "90+7'",
      period: 2,
      seconds: 5820,
      kind: 'shot-off-target',
      text: 'Attempt missed. Koke (Atlético Madrid) right footed shot from the centre of the box is close, but misses to the left. Assisted by Jonathan David.',
      teamId: atm.id,
      participants: ['Koke'],
    },
    {
      id: 'g11',
      minute: "90+9'",
      period: 2,
      seconds: 5940,
      kind: 'goal',
      text: 'Goal! Atlético Madrid 5, Real Betis 6. Abde Ezzalzouli (Real Betis) right footed shot from outside the box to the bottom right corner. Assisted by Antony following a fast break.',
      teamId: bet.id,
      participants: ['Abde Ezzalzouli', 'Antony'],
    },
    {
      id: 'ft',
      minute: "90+10'",
      period: 2,
      seconds: 6000,
      kind: 'end-regular-time',
      text: 'Second half ends.',
      teamId: null,
    },
  ],
  statistics: [
    { teamId: atm.id, name: 'expectedGoals', label: 'Expected goals', value: '3.21' },
    { teamId: bet.id, name: 'expectedGoals', label: 'Expected goals', value: '1.85' },
    { teamId: atm.id, name: 'possessionPct', label: 'Possession', value: '60.6%' },
    { teamId: bet.id, name: 'possessionPct', label: 'Possession', value: '39.4%' },
    { teamId: atm.id, name: 'totalShots', label: 'Shots', value: '15' },
    { teamId: bet.id, name: 'totalShots', label: 'Shots', value: '13' },
    { teamId: atm.id, name: 'shotsOnTarget', label: 'On target', value: '7' },
    { teamId: bet.id, name: 'shotsOnTarget', label: 'On target', value: '9' },
    { teamId: atm.id, name: 'bigChanceCreated', label: 'Big chances created', value: '4' },
    { teamId: bet.id, name: 'bigChanceCreated', label: 'Big chances created', value: '5' },
    { teamId: atm.id, name: 'wonCorners', label: 'Corners', value: '8' },
    { teamId: bet.id, name: 'wonCorners', label: 'Corners', value: '3' },
    { teamId: atm.id, name: 'totalPasses', label: 'Passes', value: '713' },
    { teamId: bet.id, name: 'totalPasses', label: 'Passes', value: '457' },
    { teamId: atm.id, name: 'passPct', label: 'Pass completion', value: '87.4%' },
    { teamId: bet.id, name: 'passPct', label: 'Pass completion', value: '84.9%' },
    { teamId: atm.id, name: 'foulsCommitted', label: 'Fouls', value: '12' },
    { teamId: bet.id, name: 'foulsCommitted', label: 'Fouls', value: '6' },
    { teamId: atm.id, name: 'yellowCards', label: 'Yellow cards', value: '0' },
    { teamId: bet.id, name: 'yellowCards', label: 'Yellow cards', value: '2' },
    { teamId: atm.id, name: 'offsides', label: 'Offsides', value: '3' },
    { teamId: bet.id, name: 'offsides', label: 'Offsides', value: '5' },
  ],
  players: [
    // Real Betis 4-2-3-1
    { teamId: bet.id, name: 'Álvaro Valles', position: 'G', starter: true, jersey: '1', formationPlace: 1 },
    { teamId: bet.id, name: 'Fran García', position: 'LB', starter: true, jersey: '11', formationPlace: 2 },
    { teamId: bet.id, name: 'Natan', position: 'CD-L', starter: true, jersey: '4', formationPlace: 3 },
    { teamId: bet.id, name: 'Marc Bartra', position: 'CD-R', starter: true, jersey: '5', formationPlace: 4 },
    { teamId: bet.id, name: 'Héctor Bellerín', position: 'RB', starter: true, jersey: '2', formationPlace: 5 },
    { teamId: bet.id, name: 'Marc Roca', position: 'DM-L', starter: true, jersey: '21', formationPlace: 6 },
    { teamId: bet.id, name: 'Nelson Deossa', position: 'DM-R', starter: true, jersey: '18', formationPlace: 7 },
    { teamId: bet.id, name: 'Abde Ezzalzouli', position: 'AML', starter: true, jersey: '10', formationPlace: 8 },
    { teamId: bet.id, name: 'Isco', position: 'AM', starter: true, jersey: '22', formationPlace: 9 },
    { teamId: bet.id, name: 'Pablo Fornals', position: 'AMR', starter: true, jersey: '8', formationPlace: 10 },
    { teamId: bet.id, name: 'Cucho Hernández', position: 'CF', starter: true, jersey: '9', formationPlace: 11 },
    { teamId: bet.id, name: 'Dani Ceballos', position: 'SUB', starter: false, jersey: '25' },
    { teamId: bet.id, name: 'Antony', position: 'SUB', starter: false, jersey: '7' },
    { teamId: bet.id, name: 'Troy Parrott', position: 'SUB', starter: false, jersey: '19' },
    { teamId: bet.id, name: 'Ángel Ortiz', position: 'SUB', starter: false, jersey: '12' },
    // Atlético Madrid 4-4-2
    { teamId: atm.id, name: 'Jan Oblak', position: 'G', starter: true, jersey: '13', formationPlace: 1 },
    { teamId: atm.id, name: 'Alejandro Grimaldo', position: 'LB', starter: true, jersey: '3', formationPlace: 2 },
    { teamId: atm.id, name: 'Robin Le Normand', position: 'CD-L', starter: true, jersey: '24', formationPlace: 3 },
    { teamId: atm.id, name: 'José María Giménez', position: 'CD-R', starter: true, jersey: '2', formationPlace: 4 },
    { teamId: atm.id, name: 'Marc Pubill', position: 'RB', starter: true, jersey: '18', formationPlace: 5 },
    { teamId: atm.id, name: 'Álex Baena', position: 'LM', starter: true, jersey: '10', formationPlace: 6 },
    { teamId: atm.id, name: 'Koke', position: 'CM-L', starter: true, jersey: '6', formationPlace: 7 },
    { teamId: atm.id, name: 'Marcos Llorente', position: 'CM-R', starter: true, jersey: '14', formationPlace: 8 },
    { teamId: atm.id, name: 'Giuliano Simeone', position: 'RM', starter: true, jersey: '22', formationPlace: 9 },
    { teamId: atm.id, name: 'Jonathan David', position: 'CF-L', starter: true, jersey: '9', formationPlace: 10 },
    { teamId: atm.id, name: 'Julián Álvarez', position: 'CF-R', starter: true, jersey: '19', formationPlace: 11 },
  ],
  substitutions: [
    { minute: "58'", teamId: bet.id, playerIn: 'Dani Ceballos', playerOut: 'Isco' },
    { minute: "70'", teamId: bet.id, playerIn: 'Antony', playerOut: 'Pablo Fornals' },
    { minute: "70'", teamId: bet.id, playerIn: 'Troy Parrott', playerOut: 'Cucho Hernández' },
    { minute: "77'", teamId: bet.id, playerIn: 'Ángel Ortiz', playerOut: 'Héctor Bellerín' },
  ],
  form: {
    [atm.id]: [
      {
        result: 'L',
        opponent: 'Valencia',
        opponentId: '94',
        score: '1-2',
        atHome: false,
        date: '2026-11-10T18:00:00Z',
      },
      { result: 'W', opponent: 'Sevilla', opponentId: '243', score: '2-0', atHome: true, date: '2026-11-16T18:00:00Z' },
      { result: 'W', opponent: 'Getafe', opponentId: '2922', score: '3-1', atHome: true, date: '2026-11-22T18:00:00Z' },
      { result: 'W', opponent: 'Osasuna', opponentId: '97', score: '1-0', atHome: false, date: '2026-11-28T18:00:00Z' },
      {
        result: 'L',
        opponent: 'Barcelona',
        opponentId: '83',
        score: '1-2',
        atHome: false,
        date: '2026-12-02T18:00:00Z',
      },
    ],
    [bet.id]: [
      { result: 'W', opponent: 'Espanyol', opponentId: '88', score: '2-1', atHome: true, date: '2026-11-10T18:00:00Z' },
      {
        result: 'D',
        opponent: 'Villarreal',
        opponentId: '102',
        score: '1-1',
        atHome: false,
        date: '2026-11-16T18:00:00Z',
      },
      { result: 'W', opponent: 'Alavés', opponentId: '96', score: '2-0', atHome: true, date: '2026-11-22T18:00:00Z' },
      {
        result: 'L',
        opponent: 'Real Madrid',
        opponentId: '86',
        score: '0-2',
        atHome: false,
        date: '2026-11-28T18:00:00Z',
      },
      {
        result: 'W',
        opponent: 'CD Extremadura',
        opponentId: '999',
        score: '3-1',
        atHome: false,
        date: '2026-12-02T18:00:00Z',
      },
    ],
  },
  leaders: [
    { teamId: atm.id, category: 'Shots', name: 'Álex Baena', value: '3' },
    { teamId: bet.id, category: 'Shots', name: 'Abde Ezzalzouli', value: '3' },
    { teamId: atm.id, category: 'Passes', name: 'Marc Pubill', value: '91' },
    { teamId: bet.id, category: 'Passes', name: 'Marc Roca', value: '48' },
  ],
};

const makeSnapshot = (theme: 'light' | 'dark'): Snapshot => ({
  matches: [atmBetisMatch, lowScoringMatch, ...upcomingMatches],
  updatedAt: new Date().toISOString(),
  partial: false,
  settings: {
    ...defaults,
    theme,
    competitionView: 'all',
    favorites: ['382'],
    matchAlerts: {},
  },
});

const VIEWPORTS = [
  { name: '320x460', width: 320, height: 460 },
  { name: '390x900', width: 390, height: 900 },
  { name: '390x700', width: 390, height: 700 },
  { name: '440x760', width: 440, height: 760 },
  { name: '540x900', width: 540, height: 900 },
] as const;

test.beforeAll(async () => {
  await mkdir(ARTIFACTS, { recursive: true });
});

for (const theme of ['light', 'dark'] as const) {
  test(`scoreboard alignment and Match Centre interactions (${theme} theme)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await installBridge(page, {
      snapshot: makeSnapshot(theme),
      summary: atmBetisSummary,
    });
    await page.goto('/');

    // 1. Main scoreboard upcoming alignment
    await page.getByRole('button', { name: /^Upcoming/ }).click();
    await expect(page.locator('[data-match-id="up-venezia"]')).toBeVisible();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-01-scoreboard-upcoming-390x900.png`) });

    // Verify all upcoming kickoff times right-align within 1.5px regardless of countdown length or bell
    const timeRights = await page
      .locator('.match-card[data-status="scheduled"] .fixture-time > span')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
    expect(timeRights.length).toBeGreaterThanOrEqual(5);
    expect(Math.max(...timeRights) - Math.min(...timeRights)).toBeLessThanOrEqual(1.5);

    // 2. Open Atlético Madrid 5–6 Real Betis
    await page.getByRole('button', { name: /^All/ }).click();
    await page.locator('[data-match-id="atm-betis-5-6"] .match-open').click();
    await expect(page.locator('.detail-hero')).toBeVisible();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-02-overview-top-390x900.png`) });

    // Scroll to momentum + stats + subdued pre-match context
    await page.locator('.momentum-card').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-03-overview-momentum-390x900.png`) });

    // Verify momentum goal balls never overlap: close goals stack vertically at their true minute
    for (const side of ['home', 'away'] as const) {
      const boxes = await page
        .locator(`.momentum-goal.is-${side} .football-icon`)
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          expect(overlapX > 1 && overlapY > 1).toBe(false);
        }
    }

    // 3. Stats tab: compact scoreboard immediately, neutral disciplinary stats
    await page.getByRole('tab', { name: 'Stats' }).click();
    await expect(page.locator('.detail-hero')).toHaveCount(0);
    await expect(page.locator('.mini-score')).toBeVisible();
    await expect(page.getByRole('row', { name: /Fouls/ }).locator('.stat-bar')).toHaveAttribute('data-winner', 'none');
    await expect(page.getByRole('row', { name: /Yellow cards/ }).locator('.stat-bar')).toHaveAttribute(
      'data-winner',
      'none',
    );
    await expect(page.getByRole('row', { name: /Offsides/ }).locator('.stat-bar')).toHaveAttribute(
      'data-winner',
      'none',
    );
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-04-stats-390x900.png`) });

    // 4. Lineups tab (Real Betis 4-2-3-1 with multiple goals, assists, cards, subs)
    await page.getByRole('tab', { name: 'Lineups' }).click();
    await expect(page.locator('.detail-hero')).toHaveCount(0);
    await expect(page.locator('.mini-score')).toBeVisible();
    await page.getByRole('tab', { name: /Real Betis/ }).click();
    await expect(page.locator('.lineup-pitch')).toBeVisible();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-05-lineups-390x900.png`) });

    // 5. Commentary tab (All + Key moments with VAR translation + milestones)
    await page.getByRole('tab', { name: 'Commentary' }).click();
    await expect(page.locator('.detail-hero')).toHaveCount(0);
    await expect(page.locator('.mini-score')).toBeVisible();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-06-commentary-all-390x900.png`) });

    await page.getByRole('button', { name: /^Key moments/ }).click();
    await expect(page.getByText('On-field decision overturned following VAR review.')).toBeVisible();
    await expect(page.getByText('Full-time')).toBeVisible();
    await expect(page.getByText('Half-time')).toBeVisible();
    await page.screenshot({ path: join(ARTIFACTS, `${theme}-07-commentary-key-390x900.png`) });
  });
}

test('responsive layout checks across all required viewports', async ({ page }) => {
  await installBridge(page, {
    snapshot: makeSnapshot('light'),
    summary: atmBetisSummary,
  });
  await page.goto('/');
  await page.locator('[data-match-id="atm-betis-5-6"] .match-open').click();

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.getByRole('tab', { name: 'Lineups' }).click();
    await page.getByRole('tab', { name: /Real Betis/ }).click();
    await expect(page.locator('.lineup-pitch')).toBeVisible();

    // No horizontal page overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    if (vp.name === '320x460' || vp.name === '440x760' || vp.name === '540x900') {
      await page.screenshot({ path: join(ARTIFACTS, `light-lineups-${vp.name}.png`) });
      await page.getByRole('tab', { name: 'Commentary' }).click();
      await page.screenshot({ path: join(ARTIFACTS, `light-commentary-${vp.name}.png`) });
    }
  }
});
