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
    const type = res.headers.get('content-type') || '';
    const raw = await res.text();
    let body = null;
    if (raw && type.includes('text/event-stream')) {
      const line = raw.split('\n').find((item) => item.startsWith('data: '));
      body = line ? JSON.parse(line.slice('data: '.length)) : null;
    } else if (raw) {
      body = JSON.parse(raw);
    }
    return { status: res.status, body, type };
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
    assert.deepEqual(state.body.menus, []);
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

test('a posted menu is stored for the preview week', async () => {
  await withServer(async (json) => {
    const week = '2026-11-09 (Nov 9-15)';
    const posted = await json('/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week,
        meals: [
          { slot: 'Mon', title: 'Turkey Tacos' },
          { slot: 'b2', title: 'Yogurt Bowls' },
          { slot: 'Bonus', name: 'Cookies' }
        ],
        files: ['Mon - Turkey Tacos.png']
      })
    });
    assert.equal(posted.status, 200);
    assert.deepEqual(posted.body.menus, [
      {
        week,
        files: ['Mon - Turkey Tacos.png', 'B2 - Yogurt Bowls.png', 'Bonus - Cookies.png']
      }
    ]);

    const replaced = await json('/api/menu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week, meals: [{ slot: 'Tue', title: 'Chili' }] })
    });
    assert.deepEqual(replaced.body.menus[0].files, ['Tue - Chili.png']);

    const cleared = await json('/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week, meals: [] })
    });
    assert.deepEqual(cleared.body.menus, []);

    const bad = await json('/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week: '../etc', meals: [] })
    });
    assert.equal(bad.status, 400);
  });
});

test('a meal title can carry a side under the dish name', async () => {
  await withServer(async (json) => {
    const week = '2026-11-09 (Nov 9-15)';
    const posted = await json('/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week,
        meals: [
          { slot: 'B1', title: 'Apple-Cinnamon Oatmeal Bowls' },
          { slot: 'B2', title: 'Uncured Bacon & Hidden-Spinach Cheddar Plates with avocado and berries' },
          { slot: 'L1', title: 'Leftover Chili Cheese Lettuce Cups' },
          { slot: 'L2', title: 'Chicken Strip Salad Plates with carrots and cucumber' },
          { slot: 'Mon', title: 'Garlic-Butter Sirloin Bites with Cassava Fries & Cucumber Sticks' },
          { slot: 'Tue', title: 'Hidden-Spinach Turkey Meatloaf Muffins & Cucumber Sticks' },
          { slot: 'Wed', title: 'Uncured Apple Chicken Sausage Skillet with Peppers & Onions over cauliflower rice' },
          { slot: 'Thu', title: 'Cheesy Chicken & Cauliflower "Mac" Bake' },
          { slot: 'Fri', title: 'Beef Chili Bowls with Avocado & Cheese' },
          { slot: 'Sat', title: 'Crispy Almond Chicken Strips with Carrot–Cucumber Dippers & yogurt ranch' },
          { slot: 'Sun', title: 'Slow-Cooker Turkey & Vegetable Soup' }
        ]
      })
    });
    assert.equal(posted.status, 200);
    assert.deepEqual(posted.body.menus[0].files, [
      'B1 - Apple-Cinnamon Oatmeal Bowls.png',
      'B2 - Uncured Bacon & Hidden-Spinach Cheddar Plates.png',
      'L1 - Leftover Chili Cheese Lettuce Cups.png',
      'L2 - Chicken Strip Salad Plates.png',
      'Mon - Garlic-Butter Sirloin Bites.png',
      'Tue - Hidden-Spinach Turkey Meatloaf Muffins.png',
      'Wed - Uncured Apple Chicken Sausage Skillet.png',
      'Thu - Cheesy Chicken & Cauliflower "Mac" Bake.png',
      'Fri - Beef Chili Bowls.png',
      'Sat - Crispy Almond Chicken Strips.png',
      'Sun - Slow-Cooker Turkey & Vegetable Soup.png'
    ]);
    assert.deepEqual(posted.body.menus[0].details, {
      'B2 - Uncured Bacon & Hidden-Spinach Cheddar Plates.png': 'with avocado and berries',
      'L2 - Chicken Strip Salad Plates.png': 'with carrots and cucumber',
      'Mon - Garlic-Butter Sirloin Bites.png': 'with Cassava Fries & Cucumber Sticks',
      'Tue - Hidden-Spinach Turkey Meatloaf Muffins.png': '& Cucumber Sticks',
      'Wed - Uncured Apple Chicken Sausage Skillet.png': 'with Peppers & Onions over cauliflower rice',
      'Fri - Beef Chili Bowls.png': 'with Avocado & Cheese',
      'Sat - Crispy Almond Chicken Strips.png': 'with Carrot–Cucumber Dippers & yogurt ranch'
    });

    const explicit = await json('/api/menu', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week,
        meals: [{ slot: 'Sat', title: 'Crispy Almond Chicken Strips', detail: 'with yogurt ranch' }]
      })
    });
    assert.deepEqual(explicit.body.menus[0].files, ['Sat - Crispy Almond Chicken Strips.png']);
    assert.deepEqual(explicit.body.menus[0].details, {
      'Sat - Crispy Almond Chicken Strips.png': 'with yogurt ranch'
    });
  });
});

test('mcp posts a preview menu and lists it back', async () => {
  await withServer(async (json) => {
    const week = '2026-11-09 (Nov 9-15)';
    const init = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } }
      })
    });
    assert.equal(init.status, 200);
    assert.match(init.type, /text\/event-stream/);
    assert.equal(init.body.result.serverInfo.name, 'recipes-viewer');
    assert.equal(init.body.result.protocolVersion, '2025-03-26');

    const noted = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    });
    assert.equal(noted.status, 202);

    const listed = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    });
    const names = listed.body.result.tools.map((tool) => tool.name);
    assert.deepEqual(names, ['post_week_menu', 'clear_week_menu', 'list_preview_menus']);

    const posted = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'post',
        method: 'tools/call',
        params: {
          name: 'post_week_menu',
          arguments: {
            week,
            meals: [
              { slot: 'Mon', title: 'Turkey Tacos' },
              { slot: 'B1', title: 'Berry Yogurt Bowls' }
            ]
          }
        }
      })
    });
    assert.equal(posted.body.result.isError, false);
    assert.match(posted.body.result.content[0].text, /Mon - Turkey Tacos\.png/);

    const state = await json('/api/state');
    assert.deepEqual(state.body.menus[0].files, ['Mon - Turkey Tacos.png', 'B1 - Berry Yogurt Bowls.png']);

    const preview = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'list_preview_menus', arguments: {} } })
    });
    assert.match(preview.body.result.content[0].text, /Turkey Tacos/);

    const bad = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'post_week_menu', arguments: { week: 'nope', meals: [] } }
      })
    });
    assert.equal(bad.body.result.isError, true);
    assert.match(bad.body.result.content[0].text, /week is required/);

    const cleared = await json('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'clear_week_menu', arguments: { week } }
      })
    });
    assert.match(cleared.body.result.content[0].text, /Removed the preview menu/);
    const after = await json('/api/state');
    assert.deepEqual(after.body.menus, []);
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
