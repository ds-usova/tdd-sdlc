// Shared by every test file: temporary directories, fixture copies made git repositories, and reading and
// editing the files in them. Every directory made here is removed when the test file ends.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const FIXTURES = fileURLToPath(new URL('../../fixtures/', import.meta.url));

// A temporary directory that lies inside someone's repository must still read as outside every repository.
process.env.GIT_CEILING_DIRECTORIES = tmpdir();

const temps: string[] = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

/** A fresh empty directory, with forward slashes in its path. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sdlc-')).replace(/\\/g, '/');
  temps.push(dir);
  return dir;
}

/** A fresh copy of tests/fixtures/<name>, with forward slashes in its path. */
export function fixture(name: string): string {
  const dir = tempDir();
  cpSync(join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

/**
 * Makes `dir` a git repository with one commit holding everything in it. Line ends, hooks and the author are
 * pinned, so the user's own git configuration changes nothing.
 */
export function repo(dir: string): void {
  const git = (...args: string[]): void => { execFileSync('git', args, { cwd: dir, stdio: 'ignore' }); };
  git('init', '-q', '--template=');
  git('-c', 'core.autocrlf=false', 'add', '-A');
  git('-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
    '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'fixture', '--allow-empty');
}

/** A repository copied from fixtures/<name>/good, with fixtures/<name>/bad/<bad> laid over it when that exists. */
export function variant(name: string, bad: string): string {
  const dir = fixture(`${name}/good`);
  const over = join(FIXTURES, name, 'bad', bad);
  if (existsSync(over)) cpSync(over, dir, { recursive: true });
  repo(dir);
  return dir;
}

/**
 * A folder that is no repository, holding the good plan's docs/ and two modules, a/ and b/, that are each a
 * repository with one file, src/One.java.
 */
export function twoRepos(): string {
  const root = tempDir();
  cpSync(join(FIXTURES, 'plan/good/docs'), join(root, 'docs'), { recursive: true });
  for (const module of ['a', 'b']) {
    mkdirSync(`${root}/${module}/src`, { recursive: true });
    writeFileSync(`${root}/${module}/src/One.java`, `class One${module} {}\n`);
    repo(`${root}/${module}`);
  }
  return root;
}

export function read(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Rewrites a file through `change`, as a sed or awk pass over it would. Fails when nothing changed. */
export function edit(path: string, change: (text: string) => string): void {
  const before = read(path);
  const changed = change(before);
  assert.notEqual(changed, before, `the edit of ${path} matched nothing`);
  writeFileSync(path, changed);
}
