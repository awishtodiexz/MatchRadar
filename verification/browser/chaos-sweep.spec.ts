import { expect, test, type Locator, type Page } from '@playwright/test';

import { installBridge } from './bridge';

const SEEDS = [71, 72, 73] as const;
const STEPS = 60;
const WIDTHS = [320, 340, 390, 420] as const;
const HEIGHTS = [460, 700] as const;
const SEARCH_TERMS = ['Arsenal', 'zzzz-no-match', 'Real', 'Chelsea', 'a'] as const;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)];

async function firstVisible(locator: Locator): Promise<boolean> {
  try {
    return (await locator.count()) > 0 && (await locator.first().isVisible());
  } catch {
    return false;
  }
}

/** Pick a random visible+enabled element from a locator set; null when none is reachable. */
async function randomVisible(locator: Locator, rand: Rand): Promise<Locator | null> {
  const count = await locator.count().catch(() => 0);
  if (count === 0) return null;
  const start = Math.floor(rand() * count);
  for (let i = 0; i < count; i++) {
    const candidate = locator.nth((start + i) % count);
    try {
      if ((await candidate.isVisible()) && (await candidate.isEnabled())) return candidate;
    } catch {
      // element detached mid-sweep; try the next one
    }
  }
  return null;
}

async function clickQuietly(locator: Locator): Promise<void> {
  await locator.click({ timeout: 2000 }).catch(() => {});
}

interface Action {
  name: string;
  run: (page: Page, rand: Rand) => Promise<void>;
}

const ACTIONS: Action[] = [
  {
    name: 'fixture-tab',
    run: async (page, rand) => {
      const tab = await randomVisible(page.locator('.fixture-tabs button'), rand);
      if (tab) await clickQuietly(tab);
    },
  },
  {
    name: 'open-match',
    run: async (page, rand) => {
      const row = await randomVisible(page.getByRole('button', { name: /Match details:/ }), rand);
      if (row) {
        await row.scrollIntoViewIfNeeded().catch(() => {});
        await clickQuietly(row);
        await page.waitForTimeout(200);
      }
    },
  },
  {
    name: 'go-back',
    run: async (page) => {
      const back = page.getByRole('button', { name: /^Back to (matches|match)$/ });
      if (await firstVisible(back)) {
        await clickQuietly(back.first());
        return;
      }
      // Settings / detail with no visible back control: Escape is the way home.
      if (await firstVisible(page.locator('.settings-tabs button, .detail-hero'))) {
        await page.keyboard.press('Escape').catch(() => {});
      }
    },
  },
  {
    name: 'open-settings',
    run: async (page) => {
      if (await firstVisible(page.locator('.settings-tabs button'))) return;
      const control = page.locator('#settings-control');
      if (await firstVisible(control)) await clickQuietly(control);
    },
  },
  {
    name: 'switch-settings-tab',
    run: async (page, rand) => {
      const tab = await randomVisible(page.locator('.settings-tabs button'), rand);
      if (tab) await clickQuietly(tab);
    },
  },
  {
    name: 'fill-clear-search',
    run: async (page, rand) => {
      for (const name of ['Search matches', 'Search clubs'] as const) {
        const search = page.getByRole('searchbox', { name });
        if (!(await firstVisible(search))) continue;
        await search.fill(pick(rand, SEARCH_TERMS), { timeout: 2000 }).catch(() => {});
        const clear = page.getByRole('button', { name: 'Clear search' });
        if (await firstVisible(clear)) await clickQuietly(clear.first());
        else await search.fill('', { timeout: 2000 }).catch(() => {});
        return;
      }
    },
  },
  {
    name: 'toggle-following',
    run: async (page) => {
      const following = page.getByRole('button', { name: 'Following only', exact: true });
      if (await firstVisible(following)) await clickQuietly(following);
    },
  },
  {
    name: 'competition-menu-escape',
    run: async (page) => {
      const trigger = page.getByRole('button', { name: /^Competition:/ });
      if (!(await firstVisible(trigger))) return;
      await clickQuietly(trigger.first());
      await page.keyboard.press('Escape').catch(() => {});
    },
  },
  {
    name: 'hover-row',
    run: async (page, rand) => {
      const row = await randomVisible(page.locator('.match-card'), rand);
      if (row) await row.hover({ timeout: 1500 }).catch(() => {});
    },
  },
  {
    name: 'tab-burst',
    run: async (page, rand) => {
      const presses = 1 + Math.floor(rand() * 5);
      for (let i = 0; i < presses; i++) await page.keyboard.press('Tab').catch(() => {});
    },
  },
  {
    name: 'resize-viewport',
    run: async (page, rand) => {
      await page.setViewportSize({ width: pick(rand, WIDTHS), height: pick(rand, HEIGHTS) }).catch(() => {});
    },
  },
  {
    name: 'toggle-ticker',
    run: async (page) => {
      const ticker = page.getByRole('button', { name: 'Ticker mode' });
      if (await firstVisible(ticker)) await clickQuietly(ticker.first());
    },
  },
];

async function checkInvariants(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const metrics = await page
    .evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }))
    .catch(() => null);
  if (!metrics) return ['page unreachable during invariant check'];
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    problems.push(`scrollWidth ${metrics.scrollWidth} exceeds innerWidth ${metrics.innerWidth} + 1`);
  }
  const shell = page.locator('.shell');
  if ((await shell.count().catch(() => 0)) > 0) {
    const box = await shell
      .first()
      .boundingBox()
      .catch(() => null);
    if (box && (box.x < -1 || box.x + box.width > metrics.innerWidth + 1)) {
      problems.push(
        `shell box x=${box.x.toFixed(1)} width=${box.width.toFixed(1)} outside viewport width ${metrics.innerWidth}`,
      );
    }
  }
  return problems;
}

for (const seed of SEEDS) {
  test(`chaos sweep seed ${seed}: ${STEPS} seeded actions keep layout invariants`, async ({ page }) => {
    test.setTimeout(180_000);
    const rand = mulberry32(seed);
    const pageErrors: string[] = [];
    const failures: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page);
    await page.goto('/');
    await expect(page.locator('.shell')).toBeVisible();
    await expect(page.getByRole('button', { name: /Match details:/ }).first()).toBeVisible();

    for (let step = 0; step < STEPS; step++) {
      const action = ACTIONS[Math.floor(rand() * ACTIONS.length)];
      const where = `seed=${seed} step=${step} action=${action.name}`;
      try {
        await action.run(page, rand);
      } catch (error) {
        failures.push(`${where}: action threw: ${error instanceof Error ? error.message : String(error)}`);
      }

      for (const problem of await checkInvariants(page)) failures.push(`${where}: ${problem}`);

      if ((step + 1) % 10 === 0) {
        await page.waitForTimeout(600);
        const skeletons = await page
          .evaluate(
            () =>
              [...document.querySelectorAll('.skeletons')].filter((el) => {
                const rect = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
              }).length,
          )
          .catch(() => -1);
        if (skeletons !== 0) {
          failures.push(`${where}: skeleton softlock: ${skeletons} .skeletons still visible after 600ms settle`);
        }
        for (const problem of await checkInvariants(page)) failures.push(`${where}: ${problem}`);
      }
    }

    expect(failures, `chaos failures (replay: seed ${seed}):\n${failures.join('\n')}`).toEqual([]);
    expect(pageErrors, `pageerrors on seed ${seed}:\n${pageErrors.join('\n')}`).toEqual([]);
  });
}
