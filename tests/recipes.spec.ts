import { test, expect } from '@playwright/test';

const RESUME_WEEK = '2026-10-19 (Oct 19-25)';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-26T15:00:00Z') });
});

test.describe('Recipes viewer', () => {
  test('loads week grid and opens viewer with deep link', async ({ page }) => {
    await page.goto('/app/2026-10-19/d1');
    await expect(page.locator('.section.dinners h2')).toHaveText('Dinners');
    await expect(page.locator('.section.dinners .tile')).toHaveCount(1);
    await expect(page.locator('#viewer')).not.toBeHidden();
    await expect(page.locator('#viewer-caption')).toHaveText('Turkey Tacos');
  });

  test('deep link does not add a history entry', async ({ page }) => {
    await page.goto('/app/2026-10-19/d1');
    await expect(page.locator('#viewer')).not.toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
    await expect(page).toHaveURL(/\/app\/2026-10-19$/);
  });

  test('older and newer week buttons follow the calendar', async ({ page }) => {
    await page.goto('/app');
    await expect(page.locator('#week')).toHaveValue('2026-10-26 (Oct 26-Nov 1)');
    await expect(page.locator('#week-next')).toBeDisabled();
    await page.locator('#week-prev').click();
    await expect(page.locator('#week')).toHaveValue('2026-10-19 (Oct 19-25)');
    await expect(page.locator('.tile .cap').first()).toHaveText('Turkey Tacos');
    await expect(page.locator('#week-prev')).toBeDisabled();
    await page.locator('#week-next').click();
    await expect(page.locator('#week')).toHaveValue('2026-10-26 (Oct 26-Nov 1)');
  });

  test('today route resolves to current calendar week folder', async ({ page }) => {
    await page.goto('/app/today');
    await expect(page.locator('#week')).toHaveValue('2026-10-26 (Oct 26-Nov 1)');
  });

  test('trailing slash on today redirects', async ({ page }) => {
    await page.goto('/app/today/');
    await expect(page).toHaveURL(/\/app\/2026-10-26$/);
    await expect(page.locator('#week')).toHaveValue('2026-10-26 (Oct 26-Nov 1)');
  });

  test('bare app restores the saved card', async ({ page }) => {
    await page.addInitScript(
      (week) => {
        localStorage.setItem('recipes.resume.v1', JSON.stringify({ week, slug: 'd1' }));
      },
      RESUME_WEEK
    );
    await page.goto('/app');
    await expect(page.locator('#viewer-caption')).toHaveText('Turkey Tacos');
    await expect(page.locator('#viewer')).not.toBeHidden();
  });

  test('week url stays on the grid when a card was saved', async ({ page }) => {
    await page.addInitScript(
      (week) => {
        localStorage.setItem('recipes.resume.v1', JSON.stringify({ week, slug: 'd1' }));
      },
      RESUME_WEEK
    );
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.tile .cap').first()).toHaveText('Turkey Tacos');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('keyboard closes viewer', async ({ page }) => {
    await page.goto('/app/2026-10-19/d1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('weekday and bonus cards appear in their sections', async ({ page }) => {
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.section.wed .tile .cap')).toHaveText('Midweek Pasta');
    await expect(page.locator('.section.bonus .tile .cap')).toHaveText('Brownies');
  });

  test('marking cooked hides a card until show cooked is on', async ({ page }) => {
    await page.goto('/app/2026-10-19/d1');
    await page.locator('#viewer-cooked').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.section.dinners .tile')).toHaveCount(0);
    await page.locator('#show-cooked').click();
    await expect(page.locator('.section.dinners .tile.cooked')).toHaveCount(1);
  });
});
