import http from 'node:http';
import { readFileSync, existsSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const recipesRoot = join(root, 'tests/fixtures/recipes');
const appRoot = join(root, 'app.js');
const port = Number(process.env.TEST_PORT || 9876);

function jsonListing(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((e) => !e.name.startsWith('.'))
    .map((e) => {
      const st = statSync(join(dir, e.name));
      return {
        type: e.isDirectory() ? 'directory' : 'file',
        name: e.name,
        mtime: st.mtime.toISOString()
      };
    });
}

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'text/plain' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const path = decodeURIComponent(url.pathname);

  if (path === '/?list=1' || (path === '/' && url.searchParams.get('list') === '1')) {
    return send(res, 200, JSON.stringify(jsonListing(recipesRoot)), 'application/json');
  }

  if (path === '/test/touch-mtime') {
    const week = url.searchParams.get('week');
    const name = url.searchParams.get('name');
    if (!week || !name) return send(res, 400, 'week and name required');
    const file = join(recipesRoot, week, name);
    if (!existsSync(file)) return send(res, 404, 'missing');
    const t = new Date(Date.now() + 86400000);
    utimesSync(file, t, t);
    return send(res, 200, JSON.stringify({ mtime: t.toISOString() }), 'application/json');
  }

  if (path === '/sw.js' || path === '/app/sw.js') {
    const sw = join(root, 'sw.js');
    return send(res, 200, readFileSync(sw), 'application/javascript');
  }

  const trailed = path.match(/^\/app\/(today|menu|uncooked|\d{4}-\d{2}-\d{2})(\/[a-z0-9-]+)?\/$/);
  if (trailed) {
    res.writeHead(301, { Location: '/app/' + trailed[1] + (trailed[2] || '') });
    res.end();
    return;
  }

  if (path === '/app') {
    res.writeHead(301, { Location: '/app/' });
    res.end();
    return;
  }
  if (path === '/app/') {
    return send(res, 200, readFileSync(join(root, 'index.html')), 'text/html; charset=utf-8');
  }

  if (path.startsWith('/app/')) {
    const sub = path.slice('/app/'.length);
    if (/^(today|menu|uncooked|\d{4}-\d{2}-\d{2})(\/[a-z0-9-]+)?$/.test(sub)) {
      return send(res, 200, readFileSync(join(root, 'index.html')), 'text/html; charset=utf-8');
    }
    const file = join(root, sub.replace(/\//g, join.sep));
    if (existsSync(file) && !statSync(file).isDirectory()) {
      const ext = extname(file);
      const types = {
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.webmanifest': 'application/manifest+json',
        '.png': 'image/png'
      };
      return send(res, 200, readFileSync(file), types[ext] || 'application/octet-stream');
    }
  }

  const weekMatch = path.match(/^\/([^/]+)$/);
  if (weekMatch) {
    const dir = join(recipesRoot, weekMatch[1]);
    if (existsSync(dir) && statSync(dir).isDirectory()) {
      return send(res, 200, JSON.stringify(jsonListing(dir)), 'application/json');
    }
  }

  const fileMatch = path.match(/^\/([^/]+)\/([^/]+)$/);
  if (fileMatch) {
    const file = join(recipesRoot, fileMatch[1], fileMatch[2]);
    if (existsSync(file)) {
      const ext = extname(file).toLowerCase();
      if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
        const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
        return send(res, 200, readFileSync(file), types[ext]);
      }
    }
  }

  send(res, 404, 'Not found');
});

server.listen(port, () => {
  console.log('fixture server on', port);
});
