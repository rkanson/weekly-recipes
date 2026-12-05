import { execFileSync, spawn } from 'node:child_process';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';
import { openDb } from './db.mjs';
import { createPersistServer, pollInterval } from './persist.mjs';
import { createPush, endpointAllowed, isInside, listReadyWeeks, menuNotification, pushDiagLine } from './push.mjs';

const API_TOKEN = 'test-api-token-0123456789';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const WEEK_A = '2026-11-09 (Nov 9-15)';
const WEEK_B = '2026-11-16 (Nov 16-22)';
const WEEK_C = '2026-11-23 (Nov 23-29)';

function pushClient() {
  const sent = [];
  const push = createPush({
    publicKey: 'test-public',
    privateKey: 'test-private',
    subject: 'mailto:recipes@example.com',
    sendNotification(subscription, payload, topic) {
      const body = JSON.parse(payload);
      sent.push({ endpoint: subscription.endpoint, body, topic });
      if (subscription.endpoint.includes('/gone')) {
        throw Object.assign(new Error('gone'), { statusCode: 410 });
      }
      return Promise.resolve();
    }
  });
  return { push, sent };
}

function clientKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    p256dh: Buffer.from(ecdh.getPublicKey()).toString('base64url'),
    auth: randomBytes(16).toString('base64url')
  };
}

async function withDb(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'recipes-push-'));
  const db = openDb(join(dir, 'recipes.sqlite'));
  try {
    await fn(db, dir);
  } finally {
    try {
      db.close();
    } catch {
      /* the test may already have closed it */
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

async function withServer(push, fn) {
  await withDb(async (db) => {
    const server = createPersistServer(db, { push, apiToken: API_TOKEN });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function json(path, options = {}) {
      const res = await fetch(base + path, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Connection: 'close',
          Authorization: 'Bearer ' + API_TOKEN,
          Origin: base,
          ...(options.headers || {})
        }
      });
      const raw = await res.text();
      let body = null;
      if (raw && (res.headers.get('content-type') || '').includes('text/event-stream')) {
        const line = raw.split('\n').find((item) => item.startsWith('data: '));
        body = line ? JSON.parse(line.slice('data: '.length)) : null;
      } else if (raw) {
        body = JSON.parse(raw);
      }
      return { status: res.status, body };
    }
    try {
      await fn(json, db);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
}

function menuBody(week, title) {
  return JSON.stringify({ week, meals: [{ slot: 'Mon', title }] });
}

test('a push diagnostic is one log line and is not stored', async () => {
  const line = JSON.parse(
    pushDiagLine(
      {
        permission: 'denied',
        serviceWorker: true,
        pushManager: 'function',
        displayMode: 'standalone',
        standalone: true,
        controller: 'https://recipes.example/app/sw.js',
        registrations: [{ scope: 'https://recipes.example/app/', script: 'https://recipes.example/app/sw.js', state: 'activated' }],
        registerError: { name: 'SecurityError', message: 'The script resource is behind a redirect' },
        endpoint: 'https://web.push.apple.com/secret',
        reason: 'tap'
      },
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)'
    )
  );
  assert.equal(line.permission, 'denied');
  assert.equal(line.registerError.name, 'SecurityError');
  assert.equal(line.endpoint, undefined);
  assert.match(line.ua, /iPhone/);

  const logs = [];
  const orig = console.log;
  console.log = (...args) => {
    logs.push(args.join(' '));
  };
  try {
    await withDb(async (db) => {
      const server = createPersistServer(db, { apiToken: API_TOKEN, pushDiag: true });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = 'http://127.0.0.1:' + server.address().port;
      try {
        const res = await fetch(base + '/api/push/diag', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'iPhone-test',
            Connection: 'close',
            Authorization: 'Bearer ' + API_TOKEN
          },
          body: JSON.stringify({ permission: 'default', serviceWorker: true, reason: 'load', endpoint: 'https://secret.example/push' })
        });
        assert.equal(res.status, 204);
        const state = await fetch(base + '/api/state', { headers: { Connection: 'close' } });
        const body = await state.json();
        assert.equal(JSON.stringify(body).includes('secret'), false);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  } finally {
    console.log = orig;
  }
  const logged = logs.find((entry) => entry.startsWith('push-diag '));
  assert.ok(logged);
  const parsed = JSON.parse(logged.slice('push-diag '.length));
  assert.equal(parsed.permission, 'default');
  assert.equal(parsed.reason, 'load');
  assert.equal(parsed.ua, 'iPhone-test');
  assert.equal(JSON.stringify(parsed).includes('secret'), false);
});

test('a recipe symlink outside the mirror is not a new week', async () => {
  await withDb(async (_db, dir) => {
    const recipes = join(dir, 'recipes');
    const outside = join(dir, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'Mon - Secret.png'), 'x');
    mkdirSync(recipes);
    symlinkSync(outside, join(recipes, WEEK_A));
    assert.equal(isInside(recipes, join(recipes, WEEK_A)), false);
    assert.deepEqual(listReadyWeeks(recipes), []);
    const real = join(recipes, WEEK_B);
    mkdirSync(real);
    writeFileSync(join(real, 'Mon - Soup.png'), 'x');
    assert.deepEqual(listReadyWeeks(recipes), [WEEK_B]);
  });
});

test('notification names the week and opens it', () => {
  assert.deepEqual(menuNotification(WEEK_A), {
    title: 'Nov 9-15',
    body: 'New weekly menu',
    url: '/app/2026-11-09',
    tag: 'menu-2026-11-09'
  });
  assert.equal(pollInterval('15000'), 15000);
  assert.equal(pollInterval('50'), 60000);
  assert.equal(pollInterval(undefined), 60000);
});

test('bad vapid keys leave push off', () => {
  const push = createPush({
    publicKey: 'not-a-key',
    privateKey: 'also-not',
    subject: 'mailto:recipes@example.com'
  });
  assert.equal(push.configured, false);
  assert.equal(push.publicKey, '');
});

test('push stays off until keys are configured', async () => {
  await withDb(async (db) => {
    const server = createPersistServer(db);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
      const vapid = await fetch(base + '/api/push/vapid');
      assert.equal(vapid.status, 404);
      const sub = await fetch(base + '/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'abc', auth: 'def' } })
      });
      assert.equal(sub.status, 503);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test('a posted menu notifies each device once', async () => {
  const { push, sent } = pushClient();
  await withServer(push, async (json, db) => {
    push.baseline(db, '');
    const vapid = await json('/api/push/vapid');
    assert.equal(vapid.status, 200);
    assert.equal(vapid.body.publicKey, 'test-public');

    const blocked = await json('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: 'http://push.example/admin', keys: { p256dh: 'abc', auth: 'def' } })
    });
    assert.equal(blocked.status, 400);
    const loopback = await json('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: 'http://127.0.0.1:9/push', keys: { p256dh: 'abc', auth: 'def' } })
    });
    assert.equal(loopback.status, 400);

    for (const endpoint of ['https://fcm.googleapis.com/fcm/send/phone', 'https://fcm.googleapis.com/fcm/send/laptop']) {
      const saved = await json('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint, keys: { p256dh: 'abc', auth: 'def' } })
      });
      assert.equal(saved.status, 200);
    }

    const posted = await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_A, 'Turkey Tacos') });
    assert.equal(posted.status, 200);
    assert.equal(JSON.stringify(posted.body).includes('fcm.googleapis.com'), false);
    assert.equal(sent.length, 2);
    assert.deepEqual(
      sent.map((item) => item.endpoint).sort(),
      ['https://fcm.googleapis.com/fcm/send/laptop', 'https://fcm.googleapis.com/fcm/send/phone']
    );
    assert.equal(sent[0].body.title, 'Nov 9-15');
    assert.equal(sent[0].body.url, '/app/2026-11-09');
    assert.equal(sent[0].topic, 'menu-2026-11-09');

    const again = await json('/api/menu', { method: 'POST', body: menuBody(WEEK_A, 'Chili') });
    assert.equal(again.status, 200);
    assert.deepEqual(again.body.menus[0].files, ['Mon - Chili.png']);
    assert.equal(sent.length, 2);

    const cleared = await json('/api/menu', {
      method: 'PUT',
      body: JSON.stringify({ week: WEEK_A, meals: [] })
    });
    assert.deepEqual(cleared.body.menus, []);
    assert.equal(sent.length, 2);

    const removed = await json('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/laptop' })
    });
    assert.equal(removed.status, 200);

    const next = await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_B, 'Soup') });
    assert.equal(next.status, 200);
    assert.deepEqual(
      sent.slice(2).map((item) => item.endpoint),
      ['https://fcm.googleapis.com/fcm/send/phone']
    );
  });
});

test('mcp post uses the same once-per-week record', async () => {
  const { push, sent } = pushClient();
  await withServer(push, async (json, db) => {
    push.baseline(db, '');
    await json('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
        keys: { p256dh: 'abc', auth: 'def' }
      })
    });
    const posted = await json('/api/mcp', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'post_week_menu', arguments: { week: WEEK_A, meals: [{ slot: 'Mon', title: 'Tacos' }] } }
      })
    });
    assert.equal(posted.body.result.isError, false);
    assert.equal(sent.length, 1);
    const repeat = await json('/api/mcp', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'post_week_menu', arguments: { week: WEEK_A, meals: [{ slot: 'Tue', title: 'Chili' }] } }
      })
    });
    assert.equal(repeat.body.result.isError, false);
    assert.equal(sent.length, 1);
  });
});

test('an expired subscription is removed and the week is not retried', async () => {
  const { push, sent } = pushClient();
  await withServer(push, async (json, db) => {
    push.baseline(db, '');
    for (const endpoint of ['https://fcm.googleapis.com/fcm/send/gone', 'https://fcm.googleapis.com/fcm/send/ok']) {
      await json('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint, keys: { p256dh: 'abc', auth: 'def' } })
      });
    }
    await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_A, 'Tacos') });
    assert.equal(sent.length, 2);
    const left = db.prepare('SELECT endpoint FROM push_subscription').all();
    assert.deepEqual(
      left.map((row) => row.endpoint),
      ['https://fcm.googleapis.com/fcm/send/ok']
    );
    await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_B, 'Soup') });
    assert.deepEqual(
      sent.slice(2).map((item) => item.endpoint),
      ['https://fcm.googleapis.com/fcm/send/ok']
    );
  });
});

test('weeks already on disk are not announced, and a new folder is announced once', async () => {
  const { push, sent } = pushClient();
  await withDb(async (db, dir) => {
    const recipes = join(dir, 'recipes');
    const existing = join(recipes, WEEK_A);
    mkdirSync(existing, { recursive: true });
    writeFileSync(join(existing, 'Mon - Already There.png'), 'x');
    writeFileSync(join(existing, 'overview.png'), 'x');
    mkdirSync(join(recipes, 'Photos'), { recursive: true });
    writeFileSync(join(recipes, 'Photos', 'cake.png'), 'x');

    push.baseline(db, recipes);
    push.addSubscription(db, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
      keys: { p256dh: 'abc', auth: 'def' }
    });
    await push.scan(db, recipes);
    assert.equal(sent.length, 0);

    const empty = join(recipes, WEEK_B);
    mkdirSync(empty);
    writeFileSync(join(empty, 'preview.png'), 'x');
    assert.deepEqual(await push.scan(db, recipes), []);
    assert.equal(sent.length, 0);

    writeFileSync(join(empty, 'Mon - Soup.png'), 'x');
    assert.deepEqual(await push.scan(db, recipes), [WEEK_B]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.title, 'Nov 16-22');
    assert.equal(sent[0].body.url, '/app/2026-11-16');
    assert.deepEqual(await push.scan(db, recipes), []);
    assert.equal(sent.length, 1);

    db.close();
    const again = openDb(join(dir, 'recipes.sqlite'));
    const restarted = createPush({
      publicKey: 'test-public',
      privateKey: 'test-private',
      subject: 'mailto:recipes@example.com',
      sendNotification(subscription, payload, topic) {
        sent.push({ endpoint: subscription.endpoint, body: JSON.parse(payload), topic });
      }
    });
    assert.equal(restarted.baseline(again, recipes), false);
    assert.deepEqual(await restarted.scan(again, recipes), []);
    assert.equal(sent.length, 1);
    again.close();
  });
});

test('a menu posted before push is enabled is not announced later', async () => {
  const { push, sent } = pushClient();
  await withServer(push, async (json, db) => {
    await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_A, 'Tacos') });
    assert.equal(sent.length, 0);
    push.baseline(db, '');
    await json('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
        keys: { p256dh: 'abc', auth: 'def' }
      })
    });
    await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_A, 'Tacos Again') });
    assert.equal(sent.length, 0);
    await json('/api/menu', { method: 'PUT', body: menuBody(WEEK_B, 'Soup') });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.title, 'Nov 16-22');
  });
});

test('a simulated new menu pushes once, and a restart does not push again', async () => {
  const keys = webpush.generateVAPIDKeys();
  const hits = [];
  const certDir = mkdtempSync(join(tmpdir(), 'recipes-push-cert-'));
  const keyPath = join(certDir, 'key.pem');
  const certPath = join(certDir, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', keyPath, '-out', certPath, '-days', '1', '-nodes', '-subj', '/CN=127.0.0.1'],
    { stdio: 'ignore' }
  );
  const catcher = createHttpsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      hits.push({
        url: req.url,
        encoding: req.headers['content-encoding'],
        topic: req.headers.topic,
        ttl: req.headers.ttl,
        authorization: req.headers.authorization || '',
        body: Buffer.concat(chunks)
      });
      res.writeHead(201);
      res.end();
    });
  });
  await new Promise((resolve) => catcher.listen(0, '127.0.0.1', resolve));
  const catcherPort = catcher.address().port;
  const recipes = mkdtempSync(join(tmpdir(), 'recipes-mirror-'));
  const dataDir = mkdtempSync(join(tmpdir(), 'recipes-push-data-'));
  const dataPath = join(dataDir, 'recipes.sqlite');
  let child = null;
  let logRef = { text: '' };

  function start() {
    logRef = { text: '' };
    const bucket = logRef;
    child = spawn(process.execPath, ['server/persist.mjs'], {
      cwd: repoRoot,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME || '/tmp',
        TMPDIR: process.env.TMPDIR || '/tmp',
        NODE_ENV: 'test',
        NODE_TLS_REJECT_UNAUTHORIZED: '0',
        DATA_PATH: dataPath,
        PORT: '0',
        HOST: '127.0.0.1',
        VAPID_PUBLIC_KEY: keys.publicKey,
        VAPID_PRIVATE_KEY: keys.privateKey,
        VAPID_SUBJECT: 'mailto:recipes@example.com',
        RECIPES_ROOT: recipes,
        MENU_POLL_MS: '1000',
        API_TOKEN: API_TOKEN
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', (chunk) => {
      bucket.text += chunk;
    });
    child.stderr.on('data', (chunk) => {
      bucket.text += chunk;
    });
  }

  function logs() {
    return logRef.text;
  }

  function stop() {
    return new Promise((resolve) => {
      if (!child || child.exitCode != null || child.signalCode != null) {
        resolve();
        return;
      }
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill('SIGTERM');
    });
  }

  async function portOf() {
    const start = Date.now();
    while (Date.now() - start < 5000) {
      const match = logs().match(/listening on 127\.0\.0\.1:(\d+)/);
      if (match && match[1] !== '0') return match[1];
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('server did not listen\n' + logs());
  }

  async function api(port, path, options = {}) {
    const base = 'http://127.0.0.1:' + port;
    const res = await fetch(base + path, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + API_TOKEN,
        Origin: base,
        ...(options.headers || {})
      }
    });
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null };
  }

  async function waitHits(count) {
    const start = Date.now();
    while (Date.now() - start < 5000) {
      if (hits.length >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error('expected ' + count + ' pushes, saw ' + hits.length + '\n' + logs());
  }

  try {
    start();
    const port = await portOf();
    assert.match(logs(), /menu push enabled/);
    assert.match(logs(), /baseline recorded 0 existing/);
    const sub = clientKeys();
    const saved = await api(port, '/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({
        endpoint: 'https://127.0.0.1:' + catcherPort + '/device',
        keys: sub
      })
    });
    assert.equal(saved.status, 200);

    const posted = await api(port, '/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: menuBody(WEEK_A, 'Turkey Tacos')
    });
    assert.equal(posted.status, 200);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].encoding, 'aes128gcm');
    assert.equal(hits[0].topic, 'menu-2026-11-09');
    assert.equal(hits[0].ttl, '86400');
    assert.match(hits[0].authorization, /^vapid /);
    assert.equal(hits[0].body.includes(Buffer.from('Nov 9-15')), false);
    assert.equal(hits[0].body.includes(Buffer.from('Turkey Tacos')), false);

    await stop();
    start();
    const restarted = await portOf();
    assert.match(logs(), /menu push enabled/);
    assert.doesNotMatch(logs(), /baseline recorded/);
    const repost = await api(restarted, '/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: menuBody(WEEK_A, 'Chili Instead')
    });
    assert.equal(repost.status, 200);
    assert.equal(hits.length, 1);

    mkdirSync(join(recipes, WEEK_C));
    writeFileSync(join(recipes, WEEK_C, 'Mon - Pasta.png'), 'x');
    await waitHits(2);
    assert.equal(hits.length, 2);
    assert.equal(hits[1].topic, 'menu-2026-11-23');

    await stop();
    start();
    await portOf();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal(hits.length, 2);

    const third = await portOf();
    const another = await api(third, '/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: menuBody(WEEK_B, 'Soup')
    });
    assert.equal(another.status, 200);
    assert.equal(hits.length, 3);
    assert.equal(hits[2].topic, 'menu-2026-11-16');
    console.log(
      'push-verification: afterMenu=1 afterRestart=1 afterFolder=2 afterSecondRestart=2 afterNextWeek=3'
    );
  } catch (err) {
    console.error(logs());
    throw err;
  } finally {
    await stop();
    await new Promise((resolve) => catcher.close(resolve));
    rmSync(recipes, { recursive: true, force: true });
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(certDir, { recursive: true, force: true });
  }
});

test('push endpoints are limited to browser push hosts', () => {
  assert.equal(endpointAllowed('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(endpointAllowed('https://web.push.apple.com/abc'), true);
  assert.equal(endpointAllowed('https://api.push.apple.com/abc'), true);
  assert.equal(endpointAllowed('https://updates.push.services.mozilla.com/wpush/abc'), true);
  assert.equal(endpointAllowed('https://wns.notify.windows.com/abc'), true);
  assert.equal(endpointAllowed('https://evil.example/push'), false);
  assert.equal(endpointAllowed('https://127.0.0.1/push'), false);
  assert.equal(endpointAllowed('https://fcm.googleapis.com.evil/push'), false);
  assert.equal(endpointAllowed('http://fcm.googleapis.com/push'), false);
});

test('a stored endpoint on a disallowed host is deleted and not called', async () => {
  const { push, sent } = pushClient();
  await withDb(async (db) => {
    push.baseline(db, '');
    const stamp = new Date().toISOString();
    db.prepare(
      `INSERT INTO push_subscription (endpoint, p256dh, auth, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run('https://127.0.0.1/push', 'abc', 'def', stamp, stamp);
    const delivered = await push.sendWeek(db, WEEK_A);
    assert.equal(delivered, 0);
    assert.equal(sent.length, 0);
    const left = db.prepare('SELECT endpoint FROM push_subscription').all();
    assert.deepEqual(left, []);
  });
});
