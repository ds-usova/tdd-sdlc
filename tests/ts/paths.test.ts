// Paths in one spelling: canonical, and below, which compares by it but answers in the path's own spelling.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { below, canonical } from '../../plugin/scripts/src/core/paths.ts';
import { tempDir } from './support/repo.ts';

const ON_WINDOWS = process.platform === 'win32';

/** A directory holding src/, and a link to it: a junction on Windows, a symbolic link elsewhere. */
function linked(): { dir: string; link: string } {
  const dir = `${tempDir()}/repo`;
  mkdirSync(`${dir}/src`, { recursive: true });
  const link = `${tempDir()}/link`;
  symlinkSync(dir, link, 'junction');
  return { dir, link };
}

test('canonical spells a directory reached through a link as the directory itself', () => {
  const { dir, link } = linked();
  assert.equal(canonical(`${link}/src`), canonical(`${dir}/src`));
});

test('canonical keeps a part that does not exist yet after its parent', () => {
  const { dir, link } = linked();
  assert.equal(canonical(`${link}/src/New.java`), `${canonical(`${dir}/src`)}/${ON_WINDOWS ? 'new.java' : 'New.java'}`);
});

test('canonical takes backslashes', () => {
  const { dir } = linked();
  assert.equal(canonical(`${dir}\\src`), canonical(`${dir}/src`));
});

test('canonical folds case on windows', { skip: !ON_WINDOWS }, () => {
  const { dir } = linked();
  assert.equal(canonical(dir.toUpperCase()), canonical(dir.slice(0, 1).toLowerCase() + dir.slice(1)));
});

test('below gives the part under a directory in the spelling the path uses', () => {
  const { dir, link } = linked();
  assert.equal(below(dir, `${link}/src/New.java`), 'src/New.java');
});

test('below gives an empty part for the directory itself', () => {
  const { dir, link } = linked();
  assert.equal(below(dir, link), '');
});

test('below is null for a path outside the directory', () => {
  const { dir } = linked();
  assert.equal(below(`${dir}/src`, `${dir}/docs/a.md`), null);
});

test('below does not take a sibling sharing a prefix for the directory', () => {
  const { dir } = linked();
  assert.equal(below(`${dir}/src`, `${dir}/src-old/a.md`), null);
});

test('below reads a relative path as it is, never against the working directory', () => {
  const { dir } = linked();
  assert.equal(below(dir, 'src/a.md'), null);
});

test('below on windows takes a drive letter in either case', { skip: !ON_WINDOWS }, () => {
  const { dir } = linked();
  assert.equal(below(dir, `${dir.slice(0, 1).toLowerCase()}${dir.slice(1)}/src/A.java`), 'src/A.java');
});
