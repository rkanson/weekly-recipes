import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

test('compose keeps host values in the environment and chowns recursively', () => {
  const nas = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
  assert.match(nas, /ghcr\.io\/rkanson\/weekly-recipes:latest/);
  assert.match(nas, /ghcr\.io\/rkanson\/weekly-recipes:db/);
  assert.equal(nas.includes('ghcr.io/rkanson/recipes-viewer'), false);
  assert.match(nas, /\$\{RECIPES_PATH:\?/);
  assert.match(nas, /\$\{PUBLIC_HOSTNAME:\?/);
  assert.match(nas, /\$\{TUNNEL_UPSTREAM:\?/);
  assert.match(nas, /chown -R 1000:1000 \/data/);
  assert.equal(nas.includes('192.0.2.10'), false);
  assert.equal(nas.includes('<github-owner>'), false);
  assert.equal(nas.includes('/path/to/Recipes'), false);
  const oracle = readFileSync(join(root, 'deploy/oracle/docker-compose.yml'), 'utf8');
  assert.match(oracle, /chown -R 1000:1000 \/data/);
  assert.match(oracle, /ghcr\.io\/rkanson\/weekly-recipes:db/);
  assert.equal(oracle.includes('ghcr.io/rkanson/recipes-viewer'), false);
  const release = readFileSync(join(root, '.github/workflows/release.yml'), 'utf8');
  assert.match(release, /ghcr\.io\/rkanson\/weekly-recipes/);
  assert.equal(release.includes('ghcr.io/${{ github.repository }}'), false);
  assert.match(release, /packages: write/);
  assert.match(release, /target: persist/);
  assert.match(release, /target: viewer/);
  assert.match(release, /type=semver,pattern=\{\{version\}\},value=\$\{\{ inputs\.tag \|\| github\.ref_name \}\}/);
  assert.match(release, /type=semver,pattern=db-\{\{version\}\},value=\$\{\{ inputs\.tag \|\| github\.ref_name \}\}/);
  assert.match(release, /flavor:\s*\|\s*latest=false/);
  assert.match(release, /sh scripts\/drop-empty-license-label\.sh/);
  assert.match(release, /labels: \$\{\{ steps\.oci\.outputs\.db_labels \}\}/);
  assert.match(release, /labels: \$\{\{ steps\.oci\.outputs\.viewer_labels \}\}/);
  assert.equal(release.includes('labels: ${{ steps.meta.outputs.labels }}'), false);
  assert.equal(release.includes('labels: ${{ steps.meta_db.outputs.labels }}'), false);
  const filtered = spawnSync('sh', [join(root, 'scripts/drop-empty-license-label.sh')], {
    input: [
      'org.opencontainers.image.licenses=',
      'manifest:org.opencontainers.image.licenses=',
      'index:org.opencontainers.image.licenses=',
      'org.opencontainers.image.licenses=MIT',
      'org.opencontainers.image.source=https://github.com/rkanson/weekly-recipes',
      'manifest:org.opencontainers.image.description=Weekly Recipes viewer',
      ''
    ].join('\n'),
    encoding: 'utf8'
  });
  assert.equal(filtered.status, 0);
  assert.equal(
    filtered.stdout,
    [
      'org.opencontainers.image.licenses=MIT',
      'org.opencontainers.image.source=https://github.com/rkanson/weekly-recipes',
      'manifest:org.opencontainers.image.description=Weekly Recipes viewer',
      ''
    ].join('\n')
  );
  assert.match(release, /org\.opencontainers\.image\.source=https:\/\/github\.com\/rkanson\/weekly-recipes/);
  assert.match(release, /org\.opencontainers\.image\.description=Weekly Recipes viewer/);
  assert.match(release, /org\.opencontainers\.image\.description=Weekly Recipes SQLite database and web push/);
  const autotag = readFileSync(join(root, '.github/workflows/autotag.yml'), 'utf8');
  assert.match(autotag, /release:[\s\S]*?permissions:[\s\S]*?packages: write[\s\S]*?uses: \.\/\.github\/workflows\/release\.yml/);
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
