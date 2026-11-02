// The one piece of work in flight under docs/, found when a command is not told which.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Io } from '../../plugin/scripts/src/core/io.ts';
import { findJsonl } from '../../plugin/scripts/src/cost/cost.ts';
import { TESTS, sdlc } from './helpers.ts';
import { tempDir } from './support/repo.ts';

/** A copy of a fixture inside a directory named "implemented", as a repository checked out there would be. */
function underImplemented(name: string): string {
  const dir = `${tempDir()}/implemented/repo`;
  cpSync(join(TESTS, 'fixtures', name), dir, { recursive: true });
  return dir;
}

test('a repository under a directory named implemented still finds its fix in flight', () => {
  const dir = underImplemented('fix/good');
  const r = sdlc(dir, 'fix', 'status');
  assert.equal(r.err, '');
  assert.equal(r.out.split('\n')[0], `${dir}/docs/3-double-charge/fix.md`);
});

test('a repository under a directory named implemented still finds its cost lines', () => {
  const dir = underImplemented('fix/good');
  mkdirSync(`${dir}/docs/3-double-charge/review`, { recursive: true });
  writeFileSync(`${dir}/docs/3-double-charge/review/cost.jsonl`, '');
  const io: Io = { cwd: dir, repoRoot: dir, out: () => {}, err: () => {} };
  assert.equal(findJsonl(io, ''), `${dir}/docs/3-double-charge/review/cost.jsonl`);
});

test('a task archived under docs/implemented/ is not in flight', () => {
  const dir = underImplemented('fix/good');
  cpSync(`${dir}/docs/3-double-charge`, `${dir}/docs/implemented/2-old`, { recursive: true });
  assert.equal(sdlc(dir, 'fix', 'status').out.split('\n')[0], `${dir}/docs/3-double-charge/fix.md`);
});
