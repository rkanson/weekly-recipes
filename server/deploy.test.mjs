import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

test('compose keeps host values in the environment and chowns recursively', () => {
  const nas = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
  assert.match(nas, /ghcr\.io\/rkanson\/recipes-viewer:latest/);
  assert.match(nas, /ghcr\.io\/rkanson\/recipes-viewer:db/);
  assert.match(nas, /\$\{RECIPES_PATH:\?/);
  assert.match(nas, /\$\{PUBLIC_HOSTNAME:\?/);
  assert.match(nas, /\$\{TUNNEL_UPSTREAM:\?/);
  assert.match(nas, /chown -R 1000:1000 \/data/);
  assert.equal(nas.includes('192.0.2.10'), false);
  assert.equal(nas.includes('<github-owner>'), false);
  assert.equal(nas.includes('/path/to/Recipes'), false);
  const oracle = readFileSync(join(root, 'deploy/oracle/docker-compose.yml'), 'utf8');
  assert.match(oracle, /chown -R 1000:1000 \/data/);
  assert.match(oracle, /ghcr\.io\/rkanson\/recipes-viewer:db/);
});

function runCheck(script) {
  const result = spawnSync('sh', [join(root, script)], { encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || script + ' failed').trim());
  }
}

test('a root-owned database becomes writable by uid 1000', () => {
  runCheck('scripts/check-db-chown.sh');
});

test('nginx templates render and pass nginx -t', () => {
  runCheck('scripts/check-nginx-render.sh');
});
