import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.mjs';
import { createPersistServer } from './persist.mjs';

async function withServer(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'recipes-db-'));
  const db = openDb(join(dir, 'recipes.sqlite'));
  const server = createPersistServer(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = 'http://127.0.0.1:' + address.port;
  async function json(path, options) {
    const res = await fetch(base + path, options);
    const body = await res.json();
    return { status: res.status, body };
  }
  try {
    await fn(json);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('health and empty state', async () => {
  await withServer(async (json) => {
    const health = await json('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    const state = await json('/api/state');
    assert.deepEqual(state.body.cooked, []);
    assert.equal(state.body.showCooked, null);
  });
});

test('every phone adds to the same cooked list', async () => {
  await withServer(async (json) => {
    const week = '2026-10-19 (Oct 19-25)';
    const first = await json('/api/cooked/union', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cooked: [{ week, file: 'Mon - Turkey Tacos.png' }]
      })
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.cooked, [{ week, file: 'Mon - Turkey Tacos.png' }]);

    const second = await json('/api/cooked/union', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cooked: [{ week, file: 'Bonus - Brownies.png' }]
      })
    });
    assert.deepEqual(
      second.body.cooked.map((row) => row.file),
      ['Bonus - Brownies.png', 'Mon - Turkey Tacos.png']
    );

    const marked = await json('/api/cooked', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week,
        files: ['Wed - Midweek Pasta.png', '3 Wed - Midweek Pasta.png'],
        cooked: true
      })
    });
    assert.equal(marked.status, 200);
    assert.equal(marked.body.cooked.length, 4);

    const cleared = await json('/api/cooked', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week, files: ['Mon - Turkey Tacos.png'], cooked: false })
    });
    assert.equal(
      cleared.body.cooked.some((row) => row.file === 'Mon - Turkey Tacos.png'),
      false
    );

    const kept = await json('/api/cooked/union', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cooked: [{ week, file: 'Bonus - Brownies.png' }] })
    });
    assert.equal(
      kept.body.cooked.some((row) => row.file === 'Mon - Turkey Tacos.png'),
      false
    );

    const prefs = await json('/api/prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ showCooked: false })
    });
    assert.equal(prefs.body.showCooked, false);
  });
});

test('rejects path-like names and reloads from the file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipes-db-'));
  const path = join(dir, 'recipes.sqlite');
  const db = openDb(path);
  const server = createPersistServer(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const bad = await fetch(base + '/api/cooked', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week: '../etc', files: ['x.png'], cooked: true })
  });
  assert.equal(bad.status, 400);

  const week = '2026-10-26 (Oct 26-Nov 1)';
  const saved = await fetch(base + '/api/cooked', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week, files: ['Mon - Later Week.png'], cooked: true })
  });
  assert.equal(saved.status, 200);
  await new Promise((resolve) => server.close(resolve));
  db.close();

  const again = openDb(path);
  const rows = again.prepare('SELECT week, file FROM cooked').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].week, week);
  assert.equal(rows[0].file, 'Mon - Later Week.png');
  again.close();
  rmSync(dir, { recursive: true, force: true });
});
