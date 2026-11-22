import { expect, test } from '@playwright/test';

const PUBLIC_KEY = 'BPwo7YZ2AUZb_QlS2HS2c0CIxxRpbE98Yh0oAJNROVrYqJQgVhBG1u59plsKmnpfI6YndhEo5-iyBhwfinJfDWc';

const EMPTY_STATE = JSON.stringify({ cooked: [], showCooked: null, menus: [] });

test('the notify control explains when the server has no push key', async ({ page }) => {
  const paths: string[] = [];
  page.context().on('request', (req) => paths.push(new URL(req.url()).pathname));
  const vapid = page.waitForResponse((res) => res.url().includes('/api/push/vapid'));
  await page.goto('/app/');
  await vapid;
  await expect.poll(() => paths.includes('/app/sw.js')).toBe(true);
  await expect(page.locator('#show-cooked')).toBeVisible();
  await expect(page.locator('#notify')).toBeVisible();
  await expect(page.locator('#notify')).toHaveText('Notify');
  await expect(page.locator('#notify-note')).toContainText("aren't turned on");
});

test('Notify subscribes from the tap and sends the access cookie', async ({ page }) => {
  await page.addInitScript(() => {
    let current: {
      endpoint: string;
      expirationTime: null;
      toJSON: () => { endpoint: string; expirationTime: null; keys: { p256dh: string; auth: string } };
      unsubscribe: () => Promise<boolean>;
    } | null = null;
    const sample = () => ({
      endpoint: 'https://push.example/device-1',
      expirationTime: null,
      toJSON() {
        return {
          endpoint: this.endpoint,
          expirationTime: null,
          keys: { p256dh: 'abc', auth: 'def' }
        };
      },
      unsubscribe() {
        current = null;
        return Promise.resolve(true);
      }
    });
    class FakePush {
      getSubscription() {
        return Promise.resolve(current);
      }
      subscribe() {
        current = sample();
        return Promise.resolve(current);
      }
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      configurable: true,
      get() {
        return new FakePush();
      }
    });
  });
  await page.context().grantPermissions(['notifications']);
  await page.context().addCookies([
    { name: 'CF_Authorization', value: 'household-session', url: 'http://127.0.0.1:9876' }
  ]);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ publicKey: PUBLIC_KEY })
      });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: EMPTY_STATE });
      return;
    }
    if (path === '/api/push/subscribe' || path === '/api/push/unsubscribe') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/');
  const notify = page.locator('#notify');
  await expect(notify).toBeVisible();
  await expect(notify).toHaveText('Notify');
  await expect(notify).toHaveAttribute('aria-pressed', 'false');

  const posted = page.waitForRequest(
    (req) => req.url().includes('/api/push/subscribe') && req.method() === 'POST'
  );
  await notify.click();
  const req = await posted;
  expect(req.headers()['cookie'] || '').toContain('CF_Authorization=household-session');
  const body = JSON.parse(req.postData() || '{}');
  expect(body.endpoint).toBe('https://push.example/device-1');
  expect(body.keys).toEqual({ p256dh: 'abc', auth: 'def' });
  await expect(notify).toHaveText('Notifying');
  await expect(notify).toHaveAttribute('aria-pressed', 'true');
  await expect(notify).toHaveClass(/on/);

  await page.setViewportSize({ width: 320, height: 700 });
  const overflow = await page.locator('.bar').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const removed = page.waitForRequest(
    (req) => req.url().includes('/api/push/unsubscribe') && req.method() === 'POST'
  );
  await notify.click();
  const off = await removed;
  expect(JSON.parse(off.postData() || '{}').endpoint).toBe('https://push.example/device-1');
  await expect(notify).toHaveText('Notify');
  await expect(notify).toHaveAttribute('aria-pressed', 'false');
});

test.describe('iPhone Safari', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  });

  test('asks for the Home Screen app before a permission prompt', async ({ page }) => {
    let subscribed = false;
    page.on('request', (req) => {
      if (req.url().includes('/api/push/subscribe')) subscribed = true;
    });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/push/vapid') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ publicKey: PUBLIC_KEY })
        });
        return;
      }
      if (path === '/api/state' || path === '/api/cooked/union') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: EMPTY_STATE });
        return;
      }
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/');
    await expect(page.locator('#notify')).toBeVisible();
    await page.locator('#notify').click();
    await expect(page.locator('#notify-note')).toContainText('Home Screen');
    await expect(page.locator('#notify-note')).toContainText('iOS 16.4');
    await expect(page.locator('#notify')).toHaveText('Notify');
    expect(subscribed).toBe(false);
  });
});

test('an installed iPhone still asks for the key when WebKit hides PushManager', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (msg) => logs.push(msg.text()));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      if (String(query).includes('display-mode')) {
        const matches = String(query).includes('standalone');
        return {
          matches,
          media: String(query),
          onchange: null,
          addListener() {},
          removeListener() {},
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() {
            return false;
          }
        } as MediaQueryList;
      }
      return orig(query);
    };
    Object.defineProperty(window, 'Notification', { configurable: true, get: () => undefined });
    Object.defineProperty(window, 'PushManager', { configurable: true, get: () => undefined });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ publicKey: PUBLIC_KEY })
      });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: EMPTY_STATE });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  const paths: string[] = [];
  page.context().on('request', (req) => paths.push(new URL(req.url()).pathname));
  const vapid = page.waitForRequest((req) => req.url().includes('/api/push/vapid'));
  await page.goto('/app/', { waitUntil: 'domcontentloaded' });
  await vapid;
  await expect.poll(() => paths.includes('/app/sw.js')).toBe(true);
  await expect(page.locator('#notify')).toBeVisible();
  await expect(page.locator('#notify-note')).toContainText('Home Screen');
  expect(logs.some((line) => line.includes('recipes notifications'))).toBe(true);
});

test('the tap asks for permission before it fetches', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __clickLog: string[]; __arm: boolean };
    w.__clickLog = [];
    w.__arm = false;
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      if (w.__arm) {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        w.__clickLog.push('fetch ' + url);
      }
      return origFetch(input, init);
    };
    const ask = Notification.requestPermission.bind(Notification);
    Notification.requestPermission = () => {
      w.__clickLog.push('permission');
      return ask();
    };
    let current: { endpoint: string; expirationTime: null; unsubscribe: () => Promise<boolean>; toJSON: () => object } | null =
      null;
    class FakePush {
      getSubscription() {
        return Promise.resolve(current);
      }
      subscribe() {
        current = {
          endpoint: 'https://push.example/device-1',
          expirationTime: null,
          unsubscribe: () => Promise.resolve(true),
          toJSON() {
            return { endpoint: 'https://push.example/device-1', expirationTime: null, keys: { p256dh: 'abc', auth: 'def' } };
          }
        };
        return Promise.resolve(current);
      }
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      configurable: true,
      get() {
        return new FakePush();
      }
    });
  });
  await page.context().grantPermissions(['notifications']);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicKey: PUBLIC_KEY }) });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union' || path === '/api/push/subscribe') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: path === '/api/push/subscribe' ? '{"ok":true}' : EMPTY_STATE });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/app/');
  await expect(page.locator('#notify')).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { __clickLog: string[]; __arm: boolean };
    w.__arm = true;
    w.__clickLog = [];
  });
  await page.locator('#notify').click();
  await expect(page.locator('#notify')).toHaveText('Notifying');
  const log = await page.evaluate(() => (window as unknown as { __clickLog: string[] }).__clickLog);
  const steps = log.filter((line) => line === 'permission' || line.includes('/api/push/'));
  expect(steps[0]).toBe('permission');
  expect(steps.some((line) => line.includes('/api/push/subscribe'))).toBe(true);
  expect(steps.some((line) => line.includes('/api/push/vapid'))).toBe(false);
});

test('a denial that was not already denied asks for a retry', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as Window & { __asked?: boolean };
    const Wrapped = function Notification() {} as unknown as typeof Notification;
    Wrapped.requestPermission = () => {
      w.__asked = true;
      return Promise.resolve('denied');
    };
    Object.defineProperty(Wrapped, 'permission', { get: () => 'default' as NotificationPermission });
    window.Notification = Wrapped;
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicKey: PUBLIC_KEY }) });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: EMPTY_STATE });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/app/');
  await page.locator('#notify').click();
  await expect(page.locator('#notify-note')).toContainText('try again');
  await expect(page.locator('#notify-note')).not.toContainText('Settings');
  expect(await page.evaluate(() => (window as Window & { __asked?: boolean }).__asked)).toBe(true);
});

test('Settings is mentioned only when permission was already denied', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as Window & { __asked?: boolean };
    const Wrapped = function Notification() {} as unknown as typeof Notification;
    Wrapped.requestPermission = () => {
      w.__asked = true;
      return Promise.resolve('denied');
    };
    Object.defineProperty(Wrapped, 'permission', { get: () => 'denied' as NotificationPermission });
    window.Notification = Wrapped;
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicKey: PUBLIC_KEY }) });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: EMPTY_STATE });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/app/');
  await page.locator('#notify').click();
  await expect(page.locator('#notify-note')).toContainText('Settings');
  await expect(page.locator('#notify-note')).not.toContainText('try again');
});

test('a failed service worker registration is not described as a Settings block', async ({ page }) => {
  await page.addInitScript(() => {
    const Wrapped = function Notification() {} as unknown as typeof Notification;
    Wrapped.requestPermission = () => Promise.resolve('denied' as NotificationPermission);
    Object.defineProperty(Wrapped, 'permission', { get: () => 'denied' as NotificationPermission });
    window.Notification = Wrapped;
    navigator.serviceWorker.register = () =>
      Promise.reject(new DOMException('The script resource is behind a redirect', 'SecurityError'));
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/push/vapid') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicKey: PUBLIC_KEY }) });
      return;
    }
    if (path === '/api/state' || path === '/api/cooked/union' || path === '/api/push/diag') {
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/app/');
  await page.locator('#notify').click();
  await expect(page.locator('#notify-note')).toContainText("Couldn't set up notifications");
  await expect(page.locator('#notify-note')).toContainText('redirect');
  await expect(page.locator('#notify-note')).not.toContainText('Enable them in Settings');
  await page.locator('#notify-details').click();
  await expect(page.locator('#notify-diag')).toContainText('SecurityError');
});
