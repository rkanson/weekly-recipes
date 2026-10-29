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

  test('header controls fit on a phone and keep screen on is visible', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.logo')).toBeVisible();
    const title = await page.locator('.title').boundingBox();
    const week = await page.locator('#week').boundingBox();
    const wake = await page.locator('#wake').boundingBox();
    expect(title).not.toBeNull();
    expect(week).not.toBeNull();
    expect(wake).not.toBeNull();
    expect(week!.y).toBeGreaterThan(title!.y + title!.height - 4);
    expect(wake!.y).toBeGreaterThan(week!.y + week!.height - 4);
    await expect(page.locator('#wake')).toHaveText('Keep screen on');
    const overflow = await page.locator('.bar').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const sel of ['#week-prev', '#week', '#week-next', '#show-cooked', '#refresh', '.logo', '#wake']) {
      const box = await page.locator(sel).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(321);
    }
  });

  test('keep screen on stays in the recipe toolbar on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/2026-10-19/mon');
    const wake = page.locator('#viewer-wake');
    await expect(wake).toBeVisible();
    await expect(wake).toHaveText('Keep screen on');
    const box = await wake.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeLessThan(160);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await wake.click();
    await expect(wake).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#wake')).toHaveAttribute('aria-pressed', 'true');
  });

  test('cooked marks from the persistence api hide the card', async ({ page }) => {
    await page.route('**/api/state', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          cooked: [{ week: '2026-10-19 (Oct 19-25)', file: 'Mon - Turkey Tacos.png' }],
          showCooked: false,
          seeded: true
        })
      })
    );
    await page.goto('/app/2026-10-19');
    await expect(page.locator('.section.mon .tile')).toHaveCount(0);
    await expect(page.locator('.tile')).toHaveCount(3);
  });

  test('marking cooked writes the persistence api', async ({ page }) => {
    await page.route('**/api/state', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ cooked: [], showCooked: false, seeded: true })
      })
    );
    await page.route('**/api/cooked', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ cooked: [], showCooked: false, seeded: true })
      })
    );
    await page.goto('/app/2026-10-19/mon');
    const put = page.waitForRequest((req) => req.method() === 'PUT' && req.url().includes('/api/cooked'));
    await page.locator('#viewer-cooked').click();
    const body = (await put).postDataJSON() as { week: string; files: string[]; cooked: boolean };
    expect(body.week).toBe('2026-10-19 (Oct 19-25)');
    expect(body.cooked).toBe(true);
    expect(body.files).toContain('Mon - Turkey Tacos.png');
  });

  test('marking cooked on one phone updates the other', async ({ browser }) => {
    const cooked: { week: string; file: string }[] = [];
    let showCooked = false;
    const payload = () => JSON.stringify({ cooked, showCooked });
    const handle = async (route: import('@playwright/test').Route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (req.method() === 'GET' && path === '/api/state') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: payload() });
        return;
      }
      if (req.method() === 'POST' && path === '/api/cooked/union') {
        const body = req.postDataJSON() as { cooked?: { week: string; file: string }[] };
        for (const row of body.cooked || []) {
          if (!cooked.some((item) => item.week === row.week && item.file === row.file)) cooked.push(row);
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: payload() });
        return;
      }
      if (req.method() === 'PUT' && path === '/api/cooked') {
        const body = req.postDataJSON() as { week: string; files?: string[]; cooked?: boolean };
        for (const file of body.files || []) {
          const at = cooked.findIndex((item) => item.week === body.week && item.file === file);
          if (body.cooked && at < 0) cooked.push({ week: body.week, file });
          if (!body.cooked && at >= 0) cooked.splice(at, 1);
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: payload() });
        return;
      }
      if (req.method() === 'PUT' && path === '/api/prefs') {
        showCooked = !!(req.postDataJSON() as { showCooked?: boolean }).showCooked;
        await route.fulfill({ status: 200, contentType: 'application/json', body: payload() });
        return;
      }
      await route.fallback();
    };

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pageA.route('**/api/**', handle);
    await pageB.route('**/api/**', handle);
    try {
      await pageA.goto('/app/2026-10-19');
      await pageB.goto('/app/2026-10-19');
      await expect(pageA.locator('.section.mon .tile')).toHaveCount(1);
      await expect(pageB.locator('.section.mon .tile')).toHaveCount(1);
      await pageA.locator('.section.mon .tile').click();
      await pageA.locator('#viewer-cooked').click();
      await expect(pageA.locator('.section.mon .tile')).toHaveCount(0);
      await expect(pageB.locator('.section.mon .tile')).toHaveCount(0, { timeout: 10000 });
    } finally {
      await contextA.close();
      await contextB.close();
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
