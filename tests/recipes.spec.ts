import { test, expect } from '@playwright/test';

const RESUME_WEEK = '2026-10-19 (Oct 19-25)';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-26T15:00:00Z') });
});

test.describe('Recipes viewer', () => {
  test('loads week grid and opens viewer with deep link', async ({ page }) => {
    await page.goto('/app/2026-10-19/mon');
    await expect(page.locator('.section.mon h2')).toHaveText('Monday');
    await expect(page.locator('.section.mon .tile')).toHaveCount(1);
    await expect(page.locator('#viewer')).not.toBeHidden();
    await expect(page.locator('#viewer-caption')).toHaveText('Turkey Tacos');
  });

  test('deep link does not add a history entry', async ({ page }) => {
    await page.goto('/app/2026-10-19/mon');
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
        localStorage.setItem('recipes.resume.v1', JSON.stringify({ week, slug: 'mon' }));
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
        localStorage.setItem('recipes.resume.v1', JSON.stringify({ week, slug: 'mon' }));
      },
      RESUME_WEEK
    );
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.tile .cap').first()).toHaveText('Turkey Tacos');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('keyboard closes viewer', async ({ page }) => {
    await page.goto('/app/2026-10-19/mon');
    await expect(page.locator('#viewer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('weekday and bonus cards appear once, without meal sections', async ({ page }) => {
    await page.goto('/app/2026-10-19');
    await expect(page.getByRole('heading', { name: 'Dinners' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Breakfasts' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Lunches' })).toHaveCount(0);
    await expect(page.locator('.section.mon .tile .cap')).toHaveText('Turkey Tacos');
    await expect(page.locator('.section.wed .tile .cap')).toHaveText('Midweek Pasta');
    await expect(page.locator('.section.sat .tile .cap')).toHaveText('Eggs');
    await expect(page.locator('.section.bonus .tile .cap')).toHaveText('Brownies');
    const caps = await page.locator('.tile .cap').allTextContents();
    expect(new Set(caps).size).toBe(caps.length);
    expect(caps).toHaveLength(4);
  });

  test('show cooked reveals marked cards and does not mark the week', async ({ page }) => {
    await page.goto('/app/2026-10-19/mon');
    await expect(page.locator('#show-cooked')).toHaveText('Show cooked');
    await page.locator('#viewer-cooked').click();
    await expect(page.locator('#viewer')).toBeHidden();
    await expect(page.locator('.section.mon .tile')).toHaveCount(0);
    await expect(page.locator('.tile')).toHaveCount(3);
    await page.locator('#show-cooked').click();
    await expect(page.locator('#show-cooked')).toHaveText('Hide cooked');
    await expect(page.locator('.section.mon .tile.cooked')).toHaveCount(1);
    await expect(page.locator('.tile.cooked')).toHaveCount(1);
  });

  test('all uncooked lists recipes from every week', async ({ page }) => {
    await page.goto('/app/2026-10-19/mon');
    await expect(page.locator('#viewer')).toBeVisible();
    await page.locator('#viewer-cooked').click();
    await page.keyboard.press('Escape');
    await page.locator('#week').selectOption('uncooked');
    await expect(page).toHaveURL(/\/app\/uncooked$/);
    await page.goto('/app/uncooked');
    await expect(page.locator('#week')).toHaveValue('uncooked');
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeDisabled();
    await expect(page.locator('.section h2').nth(0)).toHaveText('Oct 26-Nov 1');
    await expect(page.locator('.section h2').nth(1)).toHaveText('Oct 19-25');
    await expect(page.locator('.tile', { hasText: 'Turkey Tacos' })).toHaveCount(0);
    await expect(page.locator('.tile', { hasText: 'Later Week' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Midweek Pasta' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Brownies' })).toHaveCount(1);
    await page.locator('#show-cooked').click();
    await expect(page.locator('.tile.cooked', { hasText: 'Turkey Tacos' })).toHaveCount(1);
    await page.locator('#show-cooked').click();
    await page.locator('.tile', { hasText: 'Midweek Pasta' }).click();
    await expect(page.locator('#viewer-caption')).toHaveText('Wednesday · Midweek Pasta');
    await page.locator('#viewer-cooked').click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/app\/uncooked$/);
    await expect(page.locator('.tile', { hasText: 'Midweek Pasta' })).toHaveCount(0);
    await page.locator('#week').selectOption('2026-10-26 (Oct 26-Nov 1)');
    await expect(page.locator('#week-next')).toBeDisabled();
    await expect(page.locator('.tile', { hasText: 'Later Week' })).toHaveCount(1);
  });

  test('duplicate copy filenames merge into one photo tile', async ({ page }) => {
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.section.mon .tile .cap-name', { hasText: 'Chicken Fajita Bowls' })).toHaveCount(1);
    await expect(
      page.locator('.section.mon .tile.photo .cap-name', { hasText: 'Chicken Fajita Bowls' })
    ).toHaveCount(1);
    await page.locator('.section.mon .tile.photo', { hasText: 'Chicken Fajita Bowls' }).click();
    await expect(page.locator('#viewer')).not.toBeHidden();
    await expect(page.locator('#viewer-img')).toHaveAttribute('src', /Mon%20-%20Chicken%20Fajita%20Bowls\.png/);
  });

  test('header is two rows and controls fit on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.logo')).toBeVisible();
    const title = await page.locator('.title').boundingBox();
    const week = await page.locator('#week').boundingBox();
    expect(title).not.toBeNull();
    expect(week).not.toBeNull();
    expect(week!.y).toBeGreaterThan(title!.y + title!.height - 4);
    const overflow = await page.locator('.bar').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const sel of ['#week-prev', '#week', '#week-next', '#show-cooked', '#refresh', '.logo']) {
      const box = await page.locator(sel).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(321);
    }
  });

  test('recipe tile images use listing mtime as a cache-bust query', async ({ page }) => {
    await page.goto('/app/2026-10-19');
    const src = await page.locator('.section.mon .tile img').getAttribute('src');
    expect(src).toMatch(/\?v=\d+$/);
    expect(src).toContain(encodeURIComponent('Mon - Turkey Tacos.png'));
  });

  test('after a file is replaced, the next load picks up a new image version', async ({ page }) => {
    const week = '2026-10-19 (Oct 19-25)';
    const card = 'Mon - Turkey Tacos.png';
    await page.goto('/app/2026-10-19');
    const img = page.locator('.section.mon .tile img');
    const before = await img.getAttribute('src');
    expect(before).toMatch(/\?v=\d+$/);

    await page.request.get(
      '/test/touch-mtime?week=' + encodeURIComponent(week) + '&name=' + encodeURIComponent(card)
    );
    await page.reload();
    await expect(page.locator('.section.mon .tile')).toBeVisible();
    await expect
      .poll(async () => img.getAttribute('src'))
      .not.toBe(before);
    const after = await img.getAttribute('src');
    expect(after).toMatch(/\?v=\d+$/);
  });

  test('service worker caches recipe images by full URL including version', async ({ page }) => {
    await page.goto('/app/2026-10-19');
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null);
    await page.reload();
    await expect(page.locator('.section.mon .tile img')).toBeVisible();
    const src = await page.locator('.section.mon .tile img').getAttribute('src');
    const cached = await page.evaluate(async (url) => {
      const cache = await caches.open('recipes-images-v2');
      const hit = await cache.match(url);
      return !!hit;
    }, src!);
    expect(cached).toBe(true);
  });

  test('light and dark surfaces keep text readable', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.tile').first()).toBeVisible();
    await expectReadable(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectReadable(page, 'dark');
  });
});

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: string): number {
  const parts = rgb.match(/[\d.]+/g);
  if (!parts || parts.length < 3) throw new Error('Unparsed color ' + rgb);
  const [r, g, b] = parts.slice(0, 3).map((n) => channel(Number(n)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const hi = Math.max(luminance(a), luminance(b));
  const lo = Math.min(luminance(a), luminance(b));
  return (hi + 0.05) / (lo + 0.05);
}

async function expectReadable(page: import('@playwright/test').Page, scheme: 'light' | 'dark'): Promise<void> {
  const sample = await page.evaluate(() => {
    const status = document.querySelector('#status') as HTMLElement;
    status.hidden = false;
    status.classList.add('error');
    status.textContent = 'Could not load';
    const body = getComputedStyle(document.body);
    const tile = document.querySelector('.tile') as HTMLElement;
    const cap = tile.querySelector('.cap') as HTMLElement;
    const heading = document.querySelector('.section h2') as HTMLElement;
    const select = document.querySelector('#week') as HTMLElement;
    const img = tile.querySelector('img') as HTMLElement;
    return {
      body: body.backgroundColor,
      cap: getComputedStyle(cap).color,
      tile: getComputedStyle(tile).backgroundColor,
      heading: getComputedStyle(heading).color,
      error: getComputedStyle(status).color,
      selectColor: getComputedStyle(select).color,
      selectBg: getComputedStyle(select).backgroundColor,
      imgBg: getComputedStyle(img).backgroundColor
    };
  });
  expect(contrast(sample.cap, sample.tile), scheme + ' caption').toBeGreaterThan(4.5);
  expect(contrast(sample.heading, sample.body), scheme + ' heading').toBeGreaterThan(4.5);
  expect(contrast(sample.error, sample.body), scheme + ' error').toBeGreaterThan(4.5);
  expect(contrast(sample.selectColor, sample.selectBg), scheme + ' week picker').toBeGreaterThan(4.5);
  const imgL = luminance(sample.imgBg);
  if (scheme === 'dark') expect(imgL).toBeLessThan(0.2);
  else expect(imgL).toBeGreaterThan(0.7);
}
