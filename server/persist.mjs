import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { openDb, readState, setCooked, setShowCooked, unionCooked } from './db.mjs';
import { handleMcpMessage, writeMcp } from './mcp.mjs';
import { createPush, publishMenu, pushDiagLine } from './push.mjs';

function send(res, status, body) {
  const payload = body == null ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function pollInterval(raw) {
  const value = Number(raw == null ? process.env.MENU_POLL_MS || 60000 : raw);
  if (!Number.isFinite(value) || value < 1000) return 60000;
  return value;
}

export function createPersistServer(db, options = {}) {
  const push = options.push || createPush({ publicKey: '', privateKey: '', subject: '' });
  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    try {
      if (req.method === 'GET' && (path === '/api/health' || path === '/health')) {
        send(res, 200, { ok: true });
        return;
      }
      if (req.method === 'GET' && path === '/api/state') {
        send(res, 200, readState(db));
        return;
      }
      if (req.method === 'PUT' && path === '/api/cooked') {
        const body = await readJson(req);
        setCooked(db, body.week, body.files, body.cooked);
        send(res, 200, readState(db));
        return;
      }
      if (req.method === 'PUT' && path === '/api/prefs') {
        const body = await readJson(req);
        setShowCooked(db, body.showCooked);
        send(res, 200, readState(db));
        return;
      }
      if (path === '/api/mcp') {
        if (req.method !== 'POST') {
          send(res, 405, { error: 'method not allowed' });
          return;
        }
        const body = await readJson(req);
        writeMcp(res, req, await handleMcpMessage(db, body, push));
        return;
      }
      if (req.method === 'GET' && path === '/api/push/vapid') {
        if (!push.configured) {
          send(res, 404, { error: 'push is not configured' });
          return;
        }
        send(res, 200, { publicKey: push.publicKey });
        return;
      }
      if (req.method === 'POST' && path === '/api/push/diag') {
        const body = await readJson(req);
        console.log('push-diag ' + pushDiagLine(body, req.headers['user-agent'] || ''));
        send(res, 204, null);
        return;
      }
      if (req.method === 'POST' && path === '/api/push/subscribe') {
        const body = await readJson(req);
        push.addSubscription(db, body);
        send(res, 200, { ok: true });
        return;
      }
      if (req.method === 'POST' && path === '/api/push/unsubscribe') {
        const body = await readJson(req);
        push.removeSubscription(db, body && body.endpoint);
        send(res, 200, { ok: true });
        return;
      }
      if ((req.method === 'PUT' || req.method === 'POST') && path === '/api/menu') {
        const body = await readJson(req);
        send(res, 200, await publishMenu(db, body, push));
        return;
      }
      if (req.method === 'POST' && path === '/api/cooked/union') {
        const body = await readJson(req);
        send(res, 200, unionCooked(db, body));
        return;
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      const status = err && err.status ? err.status : 400;
      send(res, status, { error: err instanceof Error ? err.message : 'bad request' });
    }
  });
}

function isMain() {
  const entry = process.argv[1];
  return !!entry && import.meta.url === pathToFileURL(entry).href;
}

if (isMain()) {
  const path = process.env.DATA_PATH || '/data/recipes.sqlite';
  const port = Number(process.env.PORT || 8081);
  const host = process.env.HOST || '0.0.0.0';
  const recipesRoot = process.env.RECIPES_ROOT || '';
  const db = openDb(path);
  const push = createPush();
  if (push.configured) {
    push.baseline(db, recipesRoot);
    console.log('menu push enabled');
  } else {
    console.log('menu push disabled');
  }
  const server = createPersistServer(db, { push });
  let scanning = false;
  let timer = null;
  if (push.configured && recipesRoot) {
    const ms = pollInterval();
    const runScan = () => {
      if (scanning) return;
      scanning = true;
      push
        .scan(db, recipesRoot)
        .catch((err) => {
          console.error('menu scan failed: ' + (err instanceof Error ? err.message : 'error'));
        })
        .finally(() => {
          scanning = false;
        });
    };
    timer = setInterval(runScan, ms);
    console.log('watching recipe folders in ' + recipesRoot + ' every ' + ms + 'ms');
  }
  server.listen(port, host, () => {
    const bound = server.address();
    const shown = bound && typeof bound === 'object' ? bound.port : port;
    console.log('recipes db listening on ' + host + ':' + shown);
  });
  function shutdown() {
    if (timer) clearInterval(timer);
    server.close(() => {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      process.exit(0);
    });
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
