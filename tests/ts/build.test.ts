// The shipped plugin/scripts/dist/sdlc.mjs is the build of plugin/scripts/src as it stands, and the shims find it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { BASH, ROOT } from './helpers.ts';

test('the committed build matches the source', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/build.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('a shim run from its own directory, without a slash in its path, finds the build', () => {
  const r = spawnSync(BASH, ['rework.sh', '--help'], { cwd: join(ROOT, 'plugin/scripts/rework'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /rework/);
});
