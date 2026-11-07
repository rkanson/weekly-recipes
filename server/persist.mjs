import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { openDb, readState, setCooked, setMenu, setShowCooked, unionCooked } from './db.mjs';
import { handleMcpMessage, writeMcp } from './mcp.mjs';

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

export function createPersistServer(db) {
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
        writeMcp(res, req, handleMcpMessage(db, body));
        return;
      }
      if ((req.method === 'PUT' || req.method === 'POST') && path === '/api/menu') {
        const body = await readJson(req);
        send(res, 200, setMenu(db, body));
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
  const db = openDb(path);
  const server = createPersistServer(db);
  server.listen(port, host, () => {
    console.log('recipes db listening on ' + host + ':' + port);
  });
  function shutdown() {
    server.close(() => {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      process.exit(0);
    });
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
