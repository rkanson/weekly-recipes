import { test, expect } from '@playwright/test';

const RESUME_WEEK = '2026-10-26 (Oct 26-Nov 1)';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-26T15:00:00Z') });
});

test.describe('Recipes viewer', () => {
  test('loads week grid and opens viewer with deep link', async ({ page }) => {
    await page.goto('/app/2026-10-26/mon');
    await expect(page.locator('.section.mon h2')).toHaveText('Monday');
    await expect(page.locator('.section.mon .tile')).toHaveCount(1);
    await expect(page.locator('#viewer')).not.toBeHidden();
    await expect(page.locator('#viewer-caption')).toHaveText('Chicken Fajita Bowls');
  });

  test('deep link does not add a history entry', async ({ page }) => {
    await page.goto('/app/2026-10-26/mon');
    await expect(page.locator('#viewer')).not.toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
    await expect(page).toHaveURL(/\/app\/2026-10-26$/);
  });

  test('a posted menu is a preview week before card pictures exist', async ({ page }) => {
    const week = '2026-11-09 (Nov 9-15)';
    const state = {
      cooked: [] as { week: string; file: string }[],
      showCooked: false,
      menus: [
        {
          week: RESUME_WEEK,
          files: ['Mon - Chicken Fajita Bowls.png', 'Tue - Sheet-Pan Sausage.png'],
          details: { 'Tue - Sheet-Pan Sausage.png': 'with peppers and onions' }
        },
        {
          week,
          files: [
            'B1 - Berry Yogurt Bowls.png',
            'Mon - Turkey Taco Skillet.png',
            'Mon - Turkey Taco Skillet.png',
            'Fri - Beef Chili Bowls with Avocado & Cheese.png',
            'Bonus - Peanut Butter Cookies.png'
          ],
          details: { 'Mon - Turkey Taco Skillet.png': 'with avocado & cheese' }
        }
      ]
    };
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/state' || path === '/api/cooked/union') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(state)
        });
        return;
      }
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/app');
    await expect(page.locator('#week')).toHaveValue(RESUME_WEEK);
    await expect(page.locator('.section.mon .tile.preview')).toHaveCount(0);
    await expect(page.locator('.section.mon .tile.card')).toHaveCount(1);
    await expect(page.locator('.section.tue .tile.preview .cap-name')).toHaveText('Sheet-Pan Sausage');
    await expect(page.locator('.section.tue .tile.preview .preview-detail')).toHaveText('with peppers and onions');
    await expect(page.locator('.section.tue .tile.preview .cap-flag')).toHaveText('Picture coming');
    await expect(page.locator('#week option:checked')).toHaveText('Oct 26-Nov 1 · Preview');
    await expect(page.locator('#week option[value="menu"]')).toHaveText('Menu');
    await expect(page.locator('#menu-jump')).toBeVisible();
    await expect(page.locator('.menu-jump-label')).toHaveText('Nov 9-15');
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeEnabled();
    await expect(page.locator('#week option[value="' + week + '"]')).toHaveText('Nov 9-15 · Preview');
    await page.locator('#week-next').click();
    await expect(page.locator('#week')).toHaveValue(week);
    await expect(page).toHaveURL(/\/app\/2026-11-09$/);
    await expect(page.locator('#menu-jump')).toBeHidden();
    await expect(page.locator('#status')).toHaveText('Pictures show up here as the cards are made.');
    await expect(page.locator('.meal')).toHaveCount(4);
    await expect(page.locator('.meal-slot')).toHaveText(['Breakfast', 'Monday', 'Friday', 'Bonus']);
    await expect(page.locator('.meal-name')).toHaveText([
      'Berry Yogurt Bowls',
      'Turkey Taco Skillet',
      'Beef Chili Bowls',
      'Peanut Butter Cookies'
    ]);
    await expect(page.locator('.meal', { hasText: 'Turkey Taco Skillet' }).locator('.meal-detail')).toHaveText(
      'with avocado & cheese'
    );
    await expect(page.locator('.meal', { hasText: 'Beef Chili Bowls' }).locator('.meal-detail')).toHaveText(
      'with Avocado & Cheese'
    );
    await expect(page.locator('.meal-note')).toHaveCount(0);
    await page.locator('.meal', { hasText: 'Turkey Taco Skillet' }).click();
    await expect(page.locator('#viewer')).toBeHidden();

    await page.locator('#week').selectOption('menu');
    await expect(page).toHaveURL(/\/app\/menu$/);
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeDisabled();
    await expect(page.locator('.menu-plan h2')).toHaveText(['Nov 9-15', 'Oct 26-Nov 1']);
    await expect(page.locator('.menu-plan').nth(0).locator('.meal')).toHaveCount(4);
    await expect(page.locator('.menu-plan').nth(1).locator('.meal-name')).toHaveText([
      'Chicken Fajita Bowls',
      'Sheet-Pan Sausage'
    ]);
    await expect(page.locator('.menu-plan').nth(1).locator('.meal-thumb')).toHaveCount(1);
    await expect(page.locator('.menu-plan').nth(0).locator('.plan-note')).toHaveText(
      'Pictures show up as the cards are made.'
    );
    await expect(page.locator('.menu-plan').nth(1).locator('.meal-detail')).toHaveText('with peppers and onions');
    await expect(page.locator('.menu-plan').nth(1).locator('.meal-note')).toHaveText('Picture coming');
    await page.locator('.menu-plan').nth(1).locator('button.meal', { hasText: 'Chicken Fajita Bowls' }).click();
    await expect(page.locator('#viewer')).toBeVisible();
    await expect(page.locator('#viewer-img')).toBeVisible();
    await expect(page.locator('#viewer-caption')).toHaveText('Chicken Fajita Bowls');
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
    await expect(page).toHaveURL(/\/app\/menu$/);
    await page.goto('/app/menu');
    await expect(page.locator('#week')).toHaveValue('menu');
    await expect(page.locator('.menu-plan h2').first()).toHaveText('Nov 9-15');
  });

  test('the only week is the current one and both steps are disabled', async ({ page }) => {
    await page.goto('/app');
    await expect(page.locator('#week')).toHaveValue('2026-10-26 (Oct 26-Nov 1)');
    await expect(page.locator('.section.mon .tile .cap-name')).toHaveText('Chicken Fajita Bowls');
    await expect(page.locator('#week option[value="menu"]')).toHaveCount(0);
    await expect(page.locator('#menu-jump')).toBeHidden();
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeDisabled();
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
    await expect(page.locator('#viewer-caption')).toHaveText('Chicken Fajita Bowls');
    await expect(page.locator('#viewer')).not.toBeHidden();
  });

  test('week url stays on the grid when a card was saved', async ({ page }) => {
    await page.addInitScript(
      (week) => {
        localStorage.setItem('recipes.resume.v1', JSON.stringify({ week, slug: 'mon' }));
      },
      RESUME_WEEK
    );
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.section.mon .tile .cap-name')).toHaveText('Chicken Fajita Bowls');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('keyboard closes viewer', async ({ page }) => {
    await page.goto('/app/2026-10-26/mon');
    await expect(page.locator('#viewer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#viewer')).toBeHidden();
  });

  test('breakfast and lunch slots are listed, weekday cards stay on their day', async ({ page }) => {
    await page.goto('/app/2026-10-26');
    await expect(page.getByRole('heading', { name: 'Dinners' })).toHaveCount(0);
    await expect(page.locator('.section.breakfast h2')).toHaveText('Breakfast');
    await expect(page.locator('.section.lunch h2')).toHaveText('Lunch');
    await expect(page.locator('.section h2').nth(0)).toHaveText('Breakfast');
    await expect(page.locator('.section h2').nth(1)).toHaveText('Lunch');
    await expect(page.locator('.section.breakfast .tile .cap-name')).toHaveText([
      'Spinach & Cheddar Egg Muffins',
      'Greek Yogurt Berry Bowls'
    ]);
    await expect(page.locator('.section.lunch .tile .cap-name')).toHaveText([
      'Chicken Salad Lettuce Wraps',
      'Creamy Tomato Soup & Cheese Crisps'
    ]);
    await expect(page.locator('.section.breakfast .tile.card')).toHaveCount(2);
    await expect(page.locator('.section.mon .tile .cap-name')).toHaveText('Chicken Fajita Bowls');
    await expect(page.locator('.section.wed .tile .cap-name')).toHaveText('Bunless Cheeseburgers & Zucchini Fries');
    await expect(page.locator('.section.bonus .tile .cap-name')).toHaveText('Cheesy Broccoli-Cauliflower Bites');
    const caps = await page.locator('.tile .cap-name').allTextContents();
    expect(new Set(caps).size).toBe(caps.length);
    expect(caps).toHaveLength(7);
    await page.goto('/app/2026-10-26/b1');
    await expect(page.locator('#viewer-caption')).toHaveText('Spinach & Cheddar Egg Muffins');
    await expect(page.locator('#viewer-img')).toHaveAttribute(
      'src',
      /B1%20-%20Spinach%20%26%20Cheddar%20Egg%20Muffins\.png/
    );
  });

  test('show cooked reveals marked cards and does not mark the week', async ({ page }) => {
    await page.goto('/app/2026-10-26/mon');
    await expect(page.locator('#show-cooked')).toHaveText('Show cooked');
    await page.locator('#viewer-cooked').click();
    await expect(page.locator('#viewer')).toBeHidden();
    await expect(page.locator('.section.mon .tile')).toHaveCount(0);
    await expect(page.locator('.tile')).toHaveCount(6);
    await page.locator('#show-cooked').click();
    await expect(page.locator('#show-cooked')).toHaveText('Hide cooked');
    await expect(page.locator('.section.mon .tile.cooked')).toHaveCount(1);
    await expect(page.locator('.tile.cooked')).toHaveCount(1);
  });

  test('all uncooked lists recipes from every week', async ({ page }) => {
    await page.goto('/app/2026-10-26/mon');
    await expect(page.locator('#viewer')).toBeVisible();
    await page.locator('#viewer-cooked').click();
    await page.keyboard.press('Escape');
    await page.locator('#week').selectOption('uncooked');
    await expect(page).toHaveURL(/\/app\/uncooked$/);
    await page.goto('/app/uncooked');
    await expect(page.locator('#week')).toHaveValue('uncooked');
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeDisabled();
    await expect(page.locator('.section h2')).toHaveText('Oct 26-Nov 1');
    await expect(page.locator('.tile', { hasText: 'Chicken Fajita Bowls' })).toHaveCount(0);
    await expect(page.locator('.tile', { hasText: 'Breakfast · Greek Yogurt Berry Bowls' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Lunch · Chicken Salad Lettuce Wraps' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Wednesday · Bunless Cheeseburgers & Zucchini Fries' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Bonus · Cheesy Broccoli-Cauliflower Bites' })).toHaveCount(1);
    await page.locator('#show-cooked').click();
    await expect(page.locator('.tile.cooked', { hasText: 'Chicken Fajita Bowls' })).toHaveCount(1);
    await page.locator('#show-cooked').click();
    await page.locator('.tile', { hasText: 'Bunless Cheeseburgers' }).click();
    await expect(page.locator('#viewer-caption')).toHaveText('Wednesday · Bunless Cheeseburgers & Zucchini Fries');
    await page.locator('#viewer-cooked').click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/app\/uncooked$/);
    await expect(page.locator('.tile', { hasText: 'Bunless Cheeseburgers' })).toHaveCount(0);
    await page.locator('#week').selectOption('2026-10-26 (Oct 26-Nov 1)');
    await expect(page.locator('#week-prev')).toBeDisabled();
    await expect(page.locator('#week-next')).toBeDisabled();
    await expect(page.locator('.tile', { hasText: 'Greek Yogurt Berry Bowls' })).toHaveCount(1);
    await expect(page.locator('.tile', { hasText: 'Bunless Cheeseburgers' })).toHaveCount(0);
  });

  test('monday opens the recipe card image', async ({ page }) => {
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.section.mon .tile.card .cap-name', { hasText: 'Chicken Fajita Bowls' })).toHaveCount(1);
    await page.locator('.section.mon .tile', { hasText: 'Chicken Fajita Bowls' }).click();
    await expect(page.locator('#viewer')).not.toBeHidden();
    const src = await page.locator('#viewer-img').getAttribute('src');
    expect(src).toMatch(/Mon%20-%20Chicken%20Fajita%20Bowls\.png/);
    const body = await (await page.request.get(src!)).body();
    expect(body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(body.length).toBeGreaterThan(100000);
  });

  test('header controls fit on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.logo')).toBeVisible();
    await expect(page.locator('#refresh')).toHaveCount(0);
    await expect(page.locator('#wake')).toHaveCount(0);
    const title = await page.locator('.title').boundingBox();
    const week = await page.locator('#week').boundingBox();
    expect(title).not.toBeNull();
    expect(week).not.toBeNull();
    expect(week!.y).toBeGreaterThan(title!.y + title!.height - 4);
    const overflow = await page.locator('.bar').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const sel of ['#week-prev', '#week', '#week-next', '#show-cooked', '.logo']) {
      const box = await page.locator(sel).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(321);
    }
  });

  test('pull down refreshes the week list', async ({ page }) => {
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.section.mon .tile')).toBeVisible();
    const listing = page.waitForRequest((req) => req.url().includes('list=1'));
    await page.evaluate(() => {
      const target = document.body;
      const touch = (type: string, y: number, touches: boolean) => {
        const point = new Touch({ identifier: 1, target, clientX: 180, clientY: y });
        target.dispatchEvent(
          new TouchEvent(type, {
            touches: touches ? [point] : [],
            changedTouches: [point],
            bubbles: true,
            cancelable: true
          })
        );
      };
      touch('touchstart', 180, true);
      touch('touchmove', 420, true);
      touch('touchend', 420, false);
    });
    await listing;
    await expect(page.locator('.section.mon .tile')).toBeVisible();
  });

  test('keep screen on stays in the recipe toolbar on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/2026-10-26/mon');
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
  });

  test('cooked marks from the persistence api hide the card', async ({ page }) => {
    await page.route('**/api/state', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          cooked: [{ week: '2026-10-26 (Oct 26-Nov 1)', file: 'Mon - Chicken Fajita Bowls.png' }],
          showCooked: false,
          seeded: true
        })
      })
    );
    await page.goto('/app/2026-10-26');
    await expect(page.locator('.section.mon .tile')).toHaveCount(0);
    await expect(page.locator('.tile')).toHaveCount(6);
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
    await page.goto('/app/2026-10-26/mon');
    const put = page.waitForRequest((req) => req.method() === 'PUT' && req.url().includes('/api/cooked'));
    await page.locator('#viewer-cooked').click();
    const body = (await put).postDataJSON() as { week: string; files: string[]; cooked: boolean };
    expect(body.week).toBe('2026-10-26 (Oct 26-Nov 1)');
    expect(body.cooked).toBe(true);
    expect(body.files).toContain('Mon - Chicken Fajita Bowls.png');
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
      await pageA.goto('/app/2026-10-26');
      await pageB.goto('/app/2026-10-26');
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
    await page.goto('/app/2026-10-26');
    const src = await page.locator('.section.mon .tile img').getAttribute('src');
    expect(src).toMatch(/\?v=\d+$/);
    expect(src).toContain(encodeURIComponent('Mon - Chicken Fajita Bowls.png'));
  });

  test('after a file is replaced, the next load picks up a new image version', async ({ page }) => {
    const week = '2026-10-26 (Oct 26-Nov 1)';
    const card = 'Mon - Chicken Fajita Bowls.png';
    await page.goto('/app/2026-10-26');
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
    await page.goto('/app/2026-10-26');
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null);
    await page.reload();
    await expect(page.locator('.section.mon .tile img')).toBeVisible();
    const src = await page.locator('.section.mon .tile img').getAttribute('src');
    await expect
      .poll(async () =>
        page.evaluate(async (url) => {
          const cache = await caches.open('recipes-images-v2');
          const hit = await cache.match(url);
          return !!hit;
        }, src!)
      )
      .toBe(true);
  });

  test('desktop packs the week into a multi-column grid', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/2026-10-26');
    const breakfast = page.locator('.section.breakfast .tile').first();
    const secondBreakfast = page.locator('.section.breakfast .tile').nth(1);
    const lunch = page.locator('.section.lunch .tile').first();
    const monday = page.locator('.section.mon .tile');
    await expect(breakfast.locator('.cap-kicker')).toBeVisible();
    await expect(breakfast.locator('.cap-kicker')).toHaveText('Breakfast');
    await expect(monday.locator('.cap-kicker')).toHaveText('Monday');
    const boxes = {
      breakfast: await breakfast.boundingBox(),
      secondBreakfast: await secondBreakfast.boundingBox(),
      lunch: await lunch.boundingBox(),
      monday: await monday.boundingBox()
    };
    expect(boxes.breakfast).not.toBeNull();
    expect(boxes.secondBreakfast).not.toBeNull();
    expect(boxes.lunch).not.toBeNull();
    expect(boxes.monday).not.toBeNull();
    expect(boxes.secondBreakfast!.x).toBeGreaterThan(boxes.breakfast!.x + boxes.breakfast!.width - 4);
    expect(boxes.lunch!.x).toBeGreaterThan(boxes.secondBreakfast!.x + 40);
    expect(boxes.monday!.y).toBeLessThan(boxes.breakfast!.y + boxes.breakfast!.height);
    expect(boxes.monday!.x).toBeGreaterThan(boxes.lunch!.x);
    expect(boxes.breakfast!.width).toBeLessThan(420);
    const columns = await page.locator('.tile').evaluateAll((tiles) => {
      const xs = tiles.map((tile) => Math.round(tile.getBoundingClientRect().x));
      return new Set(xs).size;
    });
    expect(columns).toBeGreaterThanOrEqual(4);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.section.breakfast h2')).toBeVisible();
    await expect(page.locator('.cap-kicker').first()).toBeHidden();
    const stackedBreakfast = await page.locator('.section.breakfast .tile').first().boundingBox();
    const stackedMonday = await page.locator('.section.mon .tile').boundingBox();
    expect(stackedMonday!.y).toBeGreaterThan(stackedBreakfast!.y + stackedBreakfast!.height);
  });

  test('light and dark surfaces keep text readable', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/app/2026-10-26');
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
