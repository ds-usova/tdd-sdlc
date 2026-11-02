// Builds plugin/scripts/src/main.ts into the one file the plugin ships: plugin/scripts/dist/sdlc.mjs.
// `node tools/build.mjs --check` builds into memory and exits 1 when the committed file differs.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'plugin/scripts/dist/sdlc.mjs');
const check = process.argv.includes('--check');

const result = await build({
  entryPoints: [join(root, 'plugin/scripts/src/main.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile,
  write: !check,
  legalComments: 'none',
  banner: { js: '// Built from plugin/scripts/src by tools/build.mjs. Do not edit: edit the source and run npm run build.' },
});

if (check) {
  const built = result.outputFiles[0].text;
  let committed = '';
  try { committed = readFileSync(outfile, 'utf8'); } catch { /* missing counts as different */ }
  if (built !== committed) {
    console.error('plugin/scripts/dist/sdlc.mjs is out of date: run npm run build');
    process.exit(1);
  }
}
