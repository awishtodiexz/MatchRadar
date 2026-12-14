import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installBridge } from './bridge';
import { leagueSnapshot } from '../../src/test-fixtures/leagueFixtures';
import { LEAGUES } from '../../src/leagues';

for (const viewport of [
  { name: '320x460', width: 320, height: 460 },
  { name: '392x721', width: 392, height: 721 },
]) {
  test(`multi-competition filtering and single-select Table picker at ${viewport.name}`, async ({ page }) => {
    const outDir = join('verification', 'artifacts', 'competition-filtering', viewport.name);
    await mkdir(outDir, { recursive: true });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route('https://**/*', (route) => route.abort());
    await installBridge(page, { snapshot: leagueSnapshot() });
    await page.goto('/');

    const trigger = page.getByRole('button', { name: /^Competition:/ });
    await expect(trigger).toBeVisible();
    await expect(trigger.locator('.competition-trigger-label')).toHaveText('Premier League');
    await expect(page.getByRole('button', { name: 'All' })).toContainText('1');

    // Open multi-select dropdown: All competitions at top, no legacy combined option
    await trigger.click();
    const listbox = page.getByRole('listbox', { name: 'Competition' });
    await expect(listbox).toBeVisible();
    await expect(listbox).toHaveAttribute('aria-multiselectable', 'true');
    await expect(listbox.getByRole('option', { name: 'All competitions' })).toBeVisible();
    await expect(listbox.getByRole('option', { name: 'Premier League + Champions League' })).toHaveCount(0);

    // Last remaining competition cannot be unchecked
    const plOption = listbox.getByRole('option', { name: 'Premier League' });
    await expect(plOption).toHaveAttribute('aria-disabled', 'true');
    await plOption.click({ force: true });
    await expect(plOption).toHaveAttribute('aria-selected', 'true');

    // Select La Liga and Serie A -> 3 leagues, dropdown stays open
    await listbox.getByRole('option', { name: 'La Liga' }).click();
    await listbox.getByRole('option', { name: 'Serie A' }).click();
    await expect(listbox).toBeVisible();
    await expect(trigger.locator('.competition-trigger-label')).toHaveText('3 leagues');
    await page.screenshot({ path: join(outDir, '01-multi-select-open.png'), animations: 'disabled' });

    // Click outside to close dropdown
    await page.locator('header').click({ position: { x: 10, y: 10 } });
    await expect(listbox).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'All' })).toContainText('3');
    await expect(page.locator('.filter-strip')).toBeVisible();
    expect(await page.locator('.filter-strip').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: join(outDir, '02-three-leagues-list.png'), animations: 'disabled' });

    // Select All competitions -> trigger displays "All leagues", all 6 leagues shown
    await trigger.click();
    await page.getByRole('option', { name: 'All competitions' }).click();
    await expect(trigger.locator('.competition-trigger-label')).toHaveText('All leagues');
    await page.screenshot({ path: join(outDir, '03-all-competitions-open.png'), animations: 'disabled' });
    await page.locator('header').click({ position: { x: 10, y: 10 } });
    await expect(page.getByRole('button', { name: 'All', exact: true })).toContainText(String(LEAGUES.length));
    await page.screenshot({ path: join(outDir, '04-all-competitions-list.png'), animations: 'disabled' });

    // Table tab remains single-selection with the same dropdown styling, no checkboxes, no All competitions
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    const tableTrigger = page.getByRole('button', { name: /^Table competition:/ });
    await expect(tableTrigger).toBeVisible();
    await tableTrigger.click();
    const tableList = page.getByRole('listbox', { name: 'Table competition' });
    await expect(tableList).toBeVisible();
    await expect(tableList.getByRole('option', { name: 'All competitions' })).toHaveCount(0);
    await expect(tableList.locator('.competition-checkbox')).toHaveCount(0);
    await expect(tableList.getByRole('option')).toHaveCount(LEAGUES.length);
    await page.screenshot({ path: join(outDir, '05-table-single-select.png'), animations: 'disabled' });
    await tableList.getByRole('option', { name: 'Ligue 1' }).click();
    await expect(tableList).toHaveCount(0);
    await expect(tableTrigger.locator('.competition-trigger-label')).toHaveText('Ligue 1');
  });
}
