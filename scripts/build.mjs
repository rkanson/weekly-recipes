import * as esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

await esbuild.build({
  entryPoints: [join(root, 'src/main.ts')],
  bundle: true,
  format: 'esm',
  outfile: join(root, 'app.js'),
  sourcemap: true,
  target: ['es2020'],
  legalComments: 'none'
});

console.log('Built app.js');
