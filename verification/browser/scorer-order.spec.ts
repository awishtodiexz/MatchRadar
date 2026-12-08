import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Match } from '../../src/types';
import type { MatchSummary } from '../../src/useMatchSummary';

test('first-half stoppage-time scorers stay before second-half scorers', async ({ page }) => {
  const base = mockSnapshot.matches.find((match) => match.status === 'fulltime') ?? mockSnapshot.matches[0];
  const match: Match = {
    ...base,
    id: 'scorer-order',
    status: 'fulltime',
    homeScore: 2,
    awayScore: 0,
    scoreStale: false,
  };
  const summary: MatchSummary = {
    matchId: match.id,
    updatedAt: new Date().toISOString(),
    stale: false,
    error: null,
    venue: null,
    events: [],
    statistics: [],
    players: [],
    scorers: [
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Alpha Stoppage',
        minute: "45'+2'",
        penalty: false,
        ownGoal: false,
      },
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Beta Secondhalf',
        minute: "46'",
        penalty: false,
        ownGoal: false,
      },
    ],
  };
  await installBridge(page, { snapshot: { ...mockSnapshot, matches: [match] }, summary });
  await page.goto('/');
  await page
    .getByRole('button', { name: new RegExp(`Match details:.*${match.home.name}.*${match.away.name}`) })
    .click();
  await expect(page.locator('.hero-scorers-side.home li .scorer-name')).toHaveText(['A. Stoppage', 'B. Secondhalf']);
  await expect(page.locator('.hero-scorers-side.home li .scorer-mins').first()).toHaveText("45+2'");
});
