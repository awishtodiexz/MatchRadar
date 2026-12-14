import { test, expect } from '@playwright/test';
import { installBridge } from './bridge';
import { mockSnapshot } from '../../src/test-fixtures/fixtures';
import type { Snapshot } from '../../src/types';

// Permanent bounds sweep (the clipping bots): at every supported width,
// text size and theme, the shell and its key regions must stay inside the
// window and the page must never overflow horizontally. text-size.spec.ts
// covers tab-label clipping; this spec covers shell/card bounds.

const WIDTHS = [320, 390];
const TEXT_SIZES = [100, 150] as const;
const THEMES = ['dark', 'light'] as const;

for (const width of WIDTHS) {
  for (const textSize of TEXT_SIZES) {
    for (const theme of THEMES) {
      test(`shell bounds hold at ${width}px text${textSize} ${theme}`, async ({ page }) => {
        const snap: Snapshot = structuredClone(mockSnapshot);
        snap.settings = { ...snap.settings, theme, textSize };
        await installBridge(page, { snapshot: snap });
        await page.setViewportSize({ width, height: 700 });
        await page.goto('/');
        await expect(page.locator('.match-card').first()).toBeVisible();

        const report = await page.evaluate(() => {
          const shell = document.querySelector('.shell')!.getBoundingClientRect();
          const inside = (el: Element, label: string) => {
            const r = el.getBoundingClientRect();
            const ok = r.left >= shell.left - 1 && r.right <= shell.right + 1 && r.width > 0;
            return ok
              ? null
              : `${label}: [${r.left.toFixed(1)}, ${r.right.toFixed(1)}] outside shell [${shell.left}, ${shell.right}]`;
          };
          const failures: string[] = [];
          if (shell.width > window.innerWidth + 1)
            failures.push(`shell width ${shell.width} > viewport ${window.innerWidth}`);
          if (document.documentElement.scrollWidth > window.innerWidth + 1)
            failures.push(`page scrollWidth ${document.documentElement.scrollWidth} > viewport ${window.innerWidth}`);
          document.querySelectorAll('.match-card').forEach((el, i) => {
            const f = inside(el, `match-card[${i}]`);
            if (f) failures.push(f);
          });
          document.querySelectorAll('.fixture-tabs button').forEach((el, i) => {
            const f = inside(el, `fixture-tab[${i}]`);
            if (f) failures.push(f);
          });
          for (const sel of ['.header', 'footer', '.filter-strip']) {
            const el = document.querySelector(sel);
            if (el) {
              const f = inside(el, sel);
              if (f) failures.push(f);
            }
          }
          return failures;
        });
        expect(report).toEqual([]);
      });
    }
  }
}

test('empty ticker fits the 112px window at 320px wide', async ({ page }) => {
  const snap: Snapshot = structuredClone(mockSnapshot);
  snap.matches = [];
  await installBridge(page, { snapshot: snap });
  await page.setViewportSize({ width: 320, height: 112 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await expect(page.locator('.ticker-empty')).toBeVisible();
  await page.waitForTimeout(400);
  const failures = await page.evaluate(() => {
    const out: string[] = [];
    for (const sel of ['.ticker-empty', '.ticker-card-empty']) {
      const el = document.querySelector(sel);
      if (!el) {
        out.push(`${sel} missing`);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.top < -1 || r.bottom > window.innerHeight + 1)
        out.push(`${sel} vertical [${r.top.toFixed(1)}, ${r.bottom.toFixed(1)}] outside [0, ${window.innerHeight}]`);
      if (r.width === 0) out.push(`${sel} has zero width`);
    }
    return out;
  });
  expect(failures).toEqual([]);
});

test('ticker text scale stays forced to 100% at 320x112', async ({ page }) => {
  const snap: Snapshot = structuredClone(mockSnapshot);
  snap.settings = { ...snap.settings, textSize: 150 };
  await installBridge(page, { snapshot: snap });
  await page.setViewportSize({ width: 320, height: 112 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ticker mode' }).click();
  await expect(page.locator('.ticker-card')).toBeVisible();
  await page.waitForTimeout(400);
  const report = await page.evaluate(() => {
    const score = document.querySelector('.ticker-score');
    const card = document.querySelector('.ticker-card')?.getBoundingClientRect();
    return {
      fontSize: score ? getComputedStyle(score).fontSize : null,
      cardBottom: card ? card.bottom : null,
      height: window.innerHeight,
    };
  });
  expect(report.fontSize).toBe('24px');
  expect(report.cardBottom).toBeLessThanOrEqual(report.height + 1);
});

test('hero long team names stay in bounds at 320px and 150% text', async ({ page }) => {
  const snap: Snapshot = structuredClone(mockSnapshot);
  const src = snap.matches[0];
  snap.matches = [
    {
      ...src,
      id: 'long-names',
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
      detail: 'Scheduled',
      kickoff: new Date(Date.now() + 3 * 3_600_000).toISOString(),
      home: { id: '390', name: 'Wolverhampton Wanderers', short: 'WOL' },
      away: { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' },
    },
  ];
  snap.settings = { ...snap.settings, textSize: 150, favorites: ['390'] };
  await installBridge(page, { snapshot: snap });
  await page.setViewportSize({ width: 320, height: 460 });
  await page.goto('/');
  await page.locator('[data-match-id="long-names"] .match-open').click();
  await expect(page.locator('.detail-hero')).toBeVisible();
  await page.waitForTimeout(500);
  const failures = await page.evaluate(() => {
    const out: string[] = [];
    const hero = document.querySelector('.detail-hero')?.getBoundingClientRect();
    const score = document.querySelector('.detail-score')?.getBoundingClientRect();
    if (!hero || !score) return ['hero or score missing'];
    document.querySelectorAll('.versus-name').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.left < hero.left - 1 || r.right > hero.right + 1)
        out.push(`versus-name[${i}] horizontal [${r.left.toFixed(1)}, ${r.right.toFixed(1)}] outside hero`);
      const b = el.querySelector('b');
      if (b) {
        const line = parseFloat(getComputedStyle(b).lineHeight) || 16;
        const wrapped = b.clientHeight > line * 1.4;
        if (b.scrollWidth > b.clientWidth + 1 && !wrapped)
          out.push(
            `versus-name[${i}] token overflows unhyphenated (scrollWidth ${b.scrollWidth} > clientWidth ${b.clientWidth})`,
          );
      }
    });
    return out;
  });
  expect(failures).toEqual([]);
});
