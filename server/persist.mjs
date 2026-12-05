import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { authorized, publicError, sameOrigin } from './auth.mjs';
import { openDb, readState, setCooked, setShowCooked, unionCooked } from './db.mjs';
import { clientAddress, createLimiter } from './limit.mjs';
import { handleMcpMessage, writeMcp } from './mcp.mjs';
import { createPush, publishMenu, pushDiagLine } from './push.mjs';

const BODY = {
  '/api/cooked/union': 1_000_000,
  '/api/push/subscribe': 8_192,
  '/api/push/unsubscribe': 8_192,
  '/api/push/diag': 8_192,
  '/api/menu': 65_536,
  '/api/mcp': 65_536,
  '/api/cooked': 65_536,
  '/api/prefs': 4_096
};

function send(res, status, body, extra) {
  const payload = body == null ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(extra || {})
  });
  res.end(payload);
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    const fail = (status, message) => {
      if (failed) return;
      failed = true;
      reject(Object.assign(new Error(message), { status }));
    };
    const declared = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      fail(413, 'body too large');
      return;
    }
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        fail(413, 'body too large');
        return;
      }
      if (!failed) chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        fail(400, 'invalid JSON');
      }
    });
    req.on('error', (err) => {
      if (!failed) reject(err);
    });
  });
}

export function pollInterval(raw) {
  const value = Number(raw == null ? process.env.MENU_POLL_MS || 60000 : raw);
  if (!Number.isFinite(value) || value < 1000) return 60000;
  return value;
}

export function createPersistServer(db, options = {}) {
  const push = options.push || createPush({ publicKey: '', privateKey: '', subject: '' });
  const apiToken = options.apiToken !== undefined ? options.apiToken : process.env.API_TOKEN || '';
  const pushDiag = options.pushDiag !== undefined ? options.pushDiag : process.env.PUSH_DIAG === '1';
  const publicOrigin = options.publicOrigin !== undefined ? options.publicOrigin : process.env.PUBLIC_ORIGIN || '';
  const trustProxyHeader =
    options.trustProxyHeader !== undefined ? options.trustProxyHeader : process.env.TRUST_PROXY_HEADER || 'none';
  const limiter =
    options.limiter ||
    createLimiter({
      windowMs: 60_000,
      readLimit: 240,
      writeLimit: 60,
      ...(options.rateLimit || {})
    });
  const subscribeLimiter =
    options.subscribeLimiter ||
    createLimiter({
      windowMs: options.subscribeWindowMs ?? 10 * 60 * 1000,
      readLimit: options.subscribeLimit ?? 20,
      writeLimit: options.subscribeLimit ?? 20
    });

  function tooMany(res, result) {
    send(res, 429, { error: 'too many requests' }, { 'Retry-After': String(result.retryAfter) });
  }

  function requireAdmin(req, res) {
    if (authorized(req, apiToken)) return true;
    send(res, 401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer realm="recipes"' });
    return false;
  }

  function requireHousehold(req, res) {
    if (authorized(req, apiToken) || sameOrigin(req, publicOrigin)) return true;
    send(res, 403, { error: 'forbidden' });
    return false;
  }

  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    const method = req.method || 'GET';
    try {
      const kind = method === 'GET' || method === 'HEAD' ? 'read' : 'write';
      const quota = limiter(clientAddress(req, trustProxyHeader), kind);
      if (!quota.ok) {
        tooMany(res, quota);
        return;
      }
      if (method === 'GET' && (path === '/api/health' || path === '/health')) {
        send(res, 200, { ok: true });
        return;
      }
      if (method === 'GET' && path === '/api/state') {
        send(res, 200, readState(db));
        return;
      }
      if (method === 'GET' && path === '/api/push/vapid') {
        if (!push.configured) {
          send(res, 404, { error: 'push is not configured' });
          return;
        }
        send(res, 200, { publicKey: push.publicKey });
        return;
      }
      if (path === '/api/push/diag') {
        if (!pushDiag) {
          send(res, 404, { error: 'not found' });
          return;
        }
        if (!requireAdmin(req, res)) return;
        if (method !== 'POST') {
          send(res, 405, { error: 'method not allowed' });
          return;
        }
        const body = await readJson(req, BODY[path]);
        console.log('push-diag ' + pushDiagLine(body, req.headers['user-agent'] || ''));
        send(res, 204, null);
        return;
      }
      if (path === '/api/menu') {
        if (!requireAdmin(req, res)) return;
        if (method !== 'PUT' && method !== 'POST') {
          send(res, 405, { error: 'method not allowed' });
          return;
        }
        const body = await readJson(req, BODY[path]);
        send(res, 200, await publishMenu(db, body, push));
        return;
      }
      if (path === '/api/mcp') {
        if (!requireAdmin(req, res)) return;
        if (method !== 'POST') {
          send(res, 405, { error: 'method not allowed' });
          return;
        }
        const body = await readJson(req, BODY[path]);
        writeMcp(res, req, await handleMcpMessage(db, body, push));
        return;
      }
      if (method === 'PUT' && path === '/api/cooked') {
        if (!requireHousehold(req, res)) return;
        const body = await readJson(req, BODY[path]);
        setCooked(db, body.week, body.files, body.cooked);
        send(res, 200, readState(db));
        return;
      }
      if (method === 'PUT' && path === '/api/prefs') {
        if (!requireHousehold(req, res)) return;
        const body = await readJson(req, BODY[path]);
        setShowCooked(db, body.showCooked);
        send(res, 200, readState(db));
        return;
      }
      if (method === 'POST' && path === '/api/push/subscribe') {
        if (!requireHousehold(req, res)) return;
        const burst = subscribeLimiter(clientAddress(req, trustProxyHeader), 'write');
        if (!burst.ok) {
          tooMany(res, burst);
          return;
        }
        const body = await readJson(req, BODY[path]);
        push.addSubscription(db, body);
        send(res, 200, { ok: true });
        return;
      }
      if (method === 'POST' && path === '/api/push/unsubscribe') {
        if (!requireHousehold(req, res)) return;
        const body = await readJson(req, BODY[path]);
        push.removeSubscription(db, body && body.endpoint);
        send(res, 200, { ok: true });
        return;
      }
      if (method === 'POST' && path === '/api/cooked/union') {
        if (!requireHousehold(req, res)) return;
        const body = await readJson(req, BODY[path]);
        send(res, 200, unionCooked(db, body));
        return;
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      const pub = publicError(err);
      const extra = pub.status === 429 ? { 'Retry-After': '60' } : undefined;
      send(res, pub.status, { error: pub.message }, extra);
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
  if ((process.env.API_TOKEN || '').length < 16) {
    console.error('API_TOKEN is unset or shorter than 16 characters; /api/menu, /api/mcp, and /api/push/diag are rejected');
  }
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
