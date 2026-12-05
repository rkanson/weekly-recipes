import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearerToken, publicError, sameOrigin, tokensEqual } from './auth.mjs';
import { openDb } from './db.mjs';
import { createPersistServer } from './persist.mjs';
import { createPush } from './push.mjs';

const TOKEN = 'test-api-token-0123456789';
const WEEK = '2026-11-09 (Nov 9-15)';

function menuBody() {
  return JSON.stringify({ week: WEEK, meals: [{ slot: 'Mon', title: 'Turkey Tacos' }] });
}

async function withServer(options, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'recipes-auth-'));
  const db = openDb(join(dir, 'recipes.sqlite'));
  const push =
    options.push ||
    createPush({
      publicKey: 'test-public',
      privateKey: 'test-private',
      subject: 'mailto:recipes@example.com',
      sendNotification() {
        return Promise.resolve();
      }
    });
  const server = createPersistServer(db, { ...options, push });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function hit(path, { method = 'GET', headers = {}, body, token, origin } = {}) {
    const sent = { ...headers };
    if (token) sent.Authorization = 'Bearer ' + token;
    if (origin) sent.Origin = origin;
    if (body != null && !sent['Content-Type']) sent['Content-Type'] = 'application/json';
    const res = await fetch(base + path, { method, headers: sent, body });
    const raw = await res.text();
    return {
      status: res.status,
      www: res.headers.get('www-authenticate'),
      body: raw ? JSON.parse(raw) : null
    };
  }
  try {
    await fn(hit, base, db);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('bearer comparison fails closed', () => {
  assert.equal(tokensEqual(TOKEN, TOKEN), true);
  assert.equal(tokensEqual(TOKEN, TOKEN + 'x'), false);
  assert.equal(tokensEqual('short', TOKEN), false);
  assert.equal(tokensEqual(TOKEN, ''), false);
  assert.equal(tokensEqual(TOKEN, 'too-short'), false);
  assert.equal(tokensEqual('', ''), false);
  assert.equal(bearerToken('Bearer ' + TOKEN), TOKEN);
  assert.equal(bearerToken('bearer ' + TOKEN), TOKEN);
  assert.equal(bearerToken('Basic ' + TOKEN), '');
  assert.equal(bearerToken(''), '');
});

test('same-origin matches the Host header only', () => {
  const host = 'recipes.example';
  assert.equal(sameOrigin({ headers: { host, origin: 'https://recipes.example' } }), true);
  assert.equal(sameOrigin({ headers: { host: 'recipes.example:443', origin: 'https://recipes.example' } }), true);
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1', origin: 'http://127.0.0.1:8080' } }), false);
  assert.equal(sameOrigin({ headers: { host: 'app.example.com:8095', origin: 'http://app.example.com:8095' } }), true);
  assert.equal(sameOrigin({ headers: { host, origin: 'https://evil.example' } }), false);
  assert.equal(sameOrigin({ headers: { host, origin: 'https://recipes.example.evil' } }), false);
  assert.equal(sameOrigin({ headers: { host } }), false);
  assert.equal(
    sameOrigin({ headers: { host, origin: 'https://recipes.example', 'sec-fetch-site': 'cross-site' } }),
    false
  );
  assert.equal(sameOrigin({ headers: { host, referer: 'https://recipes.example/app/' } }), true);
});

test('PUBLIC_ORIGIN requires that origin exactly', () => {
  const expected = 'https://recipes.example';
  assert.equal(sameOrigin({ headers: { origin: expected } }, expected), true);
  assert.equal(sameOrigin({ headers: { referer: expected + '/app/' } }, expected), true);
  assert.equal(sameOrigin({ headers: { host: 'recipes.example', origin: expected } }, 'https://other.example'), false);
  assert.equal(sameOrigin({ headers: { origin: 'https://recipes.example.evil' } }, expected), false);
  assert.equal(sameOrigin({ headers: { origin: expected } }, 'not a url'), false);
  assert.equal(
    sameOrigin({ headers: { origin: expected, 'sec-fetch-site': 'cross-site' } }, expected),
    false
  );
  assert.equal(
    sameOrigin({ headers: { origin: expected, 'sec-fetch-site': 'same-origin' } }, expected),
    true
  );
});

test('public errors hide engine details', () => {
  assert.deepEqual(publicError(Object.assign(new Error('week is required'), { status: 400 })), {
    status: 400,
    message: 'week is required'
  });
  assert.deepEqual(publicError(new Error('SQLITE_ERROR: no such table at /data/recipes.sqlite')), {
    status: 500,
    message: 'bad request'
  });
});

test('menu and mcp writes require the bearer token', async () => {
  await withServer({ apiToken: TOKEN }, async (hit) => {
    const open = await hit('/api/menu', { method: 'PUT', body: menuBody() });
    assert.equal(open.status, 401);
    assert.match(open.www, /Bearer/);
    assert.equal(open.body.error, 'unauthorized');

    const wrong = await hit('/api/menu', { method: 'PUT', body: menuBody(), token: 'not-the-token-but-long-enough' });
    assert.equal(wrong.status, 401);

    const posted = await hit('/api/menu', { method: 'PUT', body: menuBody(), token: TOKEN });
    assert.equal(posted.status, 200);
    assert.equal(posted.body.menus[0].files[0], 'Mon - Turkey Tacos.png');

    const mcp = await hit('/api/mcp', {
      method: 'POST',
      token: TOKEN,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });
    assert.equal(mcp.status, 200);
    assert.equal(mcp.body.result.tools.length, 3);

    const denied = await hit('/api/mcp', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'clear_week_menu', arguments: { week: WEEK } }
      })
    });
    assert.equal(denied.status, 401);
    const still = await hit('/api/state');
    assert.equal(still.status, 200);
    assert.equal(still.body.menus.length, 1);
  });
});

test('an unset or short token rejects menu writes', async () => {
  await withServer({ apiToken: '' }, async (hit) => {
    const res = await hit('/api/menu', { method: 'POST', body: menuBody(), token: TOKEN });
    assert.equal(res.status, 401);
  });
  await withServer({ apiToken: 'short-token' }, async (hit) => {
    const res = await hit('/api/menu', { method: 'PUT', body: menuBody(), token: 'short-token' });
    assert.equal(res.status, 401);
  });
});

test('household writes accept a same-origin browser and reject everyone else', async () => {
  await withServer({ apiToken: TOKEN }, async (hit, base) => {
    const bare = await hit('/api/cooked', {
      method: 'PUT',
      body: JSON.stringify({ week: WEEK, files: ['Mon - Turkey Tacos.png'], cooked: true })
    });
    assert.equal(bare.status, 403);

    const evil = await hit('/api/cooked', {
      method: 'PUT',
      origin: 'https://evil.example',
      body: JSON.stringify({ week: WEEK, files: ['Mon - Turkey Tacos.png'], cooked: true })
    });
    assert.equal(evil.status, 403);

    const phone = await hit('/api/cooked', {
      method: 'PUT',
      origin: base,
      body: JSON.stringify({ week: WEEK, files: ['Mon - Turkey Tacos.png'], cooked: true })
    });
    assert.equal(phone.status, 200);
    assert.equal(phone.body.cooked.length, 1);

    const prefs = await hit('/api/prefs', {
      method: 'PUT',
      origin: base,
      body: JSON.stringify({ showCooked: true })
    });
    assert.equal(prefs.status, 200);
    assert.equal(prefs.body.showCooked, true);

    const union = await hit('/api/cooked/union', {
      method: 'POST',
      origin: base,
      body: JSON.stringify({ cooked: [{ week: WEEK, file: 'Bonus - Cookies.png' }] })
    });
    assert.equal(union.status, 200);
    assert.equal(union.body.cooked.length, 2);

    const sub = await hit('/api/push/subscribe', {
      method: 'POST',
      origin: base,
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/phone', keys: { p256dh: 'abc', auth: 'def' } })
    });
    assert.equal(sub.status, 200);

    const gone = await hit('/api/push/unsubscribe', {
      method: 'POST',
      origin: base,
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/phone' })
    });
    assert.equal(gone.status, 200);

    const stranger = await hit('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/stranger', keys: { p256dh: 'abc', auth: 'def' } })
    });
    assert.equal(stranger.status, 403);
  });
});

test('push diag is hidden unless enabled, and then requires the token', async () => {
  await withServer({ apiToken: TOKEN, pushDiag: false }, async (hit) => {
    const hidden = await hit('/api/push/diag', { method: 'POST', token: TOKEN, body: '{}' });
    assert.equal(hidden.status, 404);
  });
  await withServer({ apiToken: TOKEN, pushDiag: true }, async (hit) => {
    const denied = await hit('/api/push/diag', { method: 'POST', body: JSON.stringify({ reason: 'x' }) });
    assert.equal(denied.status, 401);
    const ok = await hit('/api/push/diag', { method: 'POST', token: TOKEN, body: JSON.stringify({ reason: 'tap' }) });
    assert.equal(ok.status, 204);
  });
});

test('write rate limit and subscribe body size fail closed', async () => {
  await withServer({ apiToken: TOKEN, rateLimit: { writeLimit: 2, readLimit: 20, windowMs: 60_000 } }, async (hit) => {
    const first = await hit('/api/menu', { method: 'PUT', token: TOKEN, body: menuBody() });
    assert.equal(first.status, 200);
    const second = await hit('/api/menu', { method: 'PUT', token: TOKEN, body: menuBody() });
    assert.equal(second.status, 200);
    const third = await hit('/api/menu', { method: 'PUT', token: TOKEN, body: menuBody() });
    assert.equal(third.status, 429);
    assert.equal(third.body.error, 'too many requests');
  });
  await withServer({ apiToken: TOKEN }, async (hit, base) => {
    const huge = await hit('/api/push/subscribe', {
      method: 'POST',
      origin: base,
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', pad: 'a'.repeat(9000) })
    });
    assert.equal(huge.status, 413);
  });
});

test('PUBLIC_ORIGIN rejects a different Origin on household writes', async () => {
  await withServer({ apiToken: TOKEN, publicOrigin: 'https://recipes.example' }, async (hit, base) => {
    const spoofedHost = await hit('/api/cooked', {
      method: 'PUT',
      origin: base,
      body: JSON.stringify({ week: WEEK, files: ['Mon - Turkey Tacos.png'], cooked: true })
    });
    assert.equal(spoofedHost.status, 403);
    const exact = await hit('/api/cooked', {
      method: 'PUT',
      origin: 'https://recipes.example',
      body: JSON.stringify({ week: WEEK, files: ['Mon - Turkey Tacos.png'], cooked: true })
    });
    assert.equal(exact.status, 200);
  });
});

test('reads stay public', async () => {
  await withServer({ apiToken: '' }, async (hit) => {
    const health = await hit('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    const state = await hit('/api/state');
    assert.equal(state.status, 200);
    assert.deepEqual(state.body.menus, []);
    const vapid = await hit('/api/push/vapid');
    assert.equal(vapid.status, 200);
    assert.equal(vapid.body.publicKey, 'test-public');
  });
});
