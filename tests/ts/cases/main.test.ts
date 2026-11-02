// The entry point every script call goes through: which script runs, and what a crash inside one returns.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import type { Io } from '../../../plugin/scripts/src/core/io.ts';
import { captured, run } from '../../../plugin/scripts/src/main.ts';
import { ROOT, fixture } from '../helpers.ts';
import { repo, tempDir } from '../support/repo.ts';

const BUNDLE = `${ROOT}/plugin/scripts/dist/sdlc.mjs`;
const MAIN = `${ROOT}/plugin/scripts/src/main.ts`;

/** Runs `node <file> <args>` from an empty directory, the payload on stdin. */
function node(file: string, args: string[], input = '') {
  const r = spawnSync(process.execPath, [file, ...args], { cwd: tempDir(), input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A commit the commit-message hook refuses, as its payload. */
const COMMIT = JSON.stringify({ tool_input: { command: 'git commit -m "Implements ST01"' }, cwd: tmpdir() });

/** Checks that `file` runs as the entry point: a script prints its usage, and a hook decides. */
function runsAsMain(file: string): void {
  const help = node(file, ['plan', '--help']);
  assert.equal(help.code, 0, help.err);
  assert.match(help.out, /^Usage:/);
  const hook = node(file, ['hook', 'deny-plan-step-in-commit-message'], COMMIT);
  assert.equal(hook.code, 0, hook.err);
  assert.match(hook.out, /"permissionDecision":"deny"/);
}

test('the source run directly is the entry point', () => runsAsMain(MAIN));

test('the bundle copied under another name is still the entry point', () => {
  const copy = `${tempDir()}/copy.mjs`;
  copyFileSync(BUNDLE, copy);
  runsAsMain(copy);
});

test('the bundle reached through a link with another name is still the entry point', (t) => {
  const link = `${tempDir()}/linked.mjs`;
  try {
    symlinkSync(BUNDLE, link, 'file');
  } catch (e) {
    // Windows lets only an administrator, or developer mode, link a file.
    if ((e as { code?: string }).code === 'EPERM') { t.skip('this machine may not link a file'); return; }
    throw e;
  }
  runsAsMain(link);
});

test('a file that imports the entry point does not run it, whatever its name', () => {
  const importer = `${tempDir()}/importer-main.ts`;
  writeFileSync(importer, `import ${JSON.stringify(pathToFileURL(MAIN).href)};\n`);
  const r = node(importer, ['plan', '--help']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '');
});

/** An Io that keeps stderr and fails on every stdout write, as a closed pipe does. */
function brokenOut(err: string[]): Io {
  const dir = tmpdir();
  return { cwd: dir, repoRoot: dir, out: () => { throw new Error('stdout is closed'); }, err: (l) => err.push(l) };
}

test('a crash inside a script exits 70 with one line naming the script, the command and the error', () => {
  const err: string[] = [];
  assert.equal(run(['rework', '--help'], brokenOut(err)), 70);
  assert.deepEqual(err, ['sdlc: internal error in rework --help: stdout is closed']);
});

/** A script's work file in its fixture, and the commands that read it and write it. */
interface Work {
  script: string;
  fixture: string;
  file: string;
  reads: { argv: string[]; says: RegExp }[];
  /** A command that rewrites the work file. */
  writes: string[];
}

const WORKS: Work[] = [
  {
    script: 'plan', fixture: 'plan/good', file: 'docs/1-add-widget/plan.md',
    reads: [{ argv: ['validate'], says: /23 items, 2 run-log entries, no problems/ }, { argv: ['status'], says: /TOTAL +0\/23/ }],
    writes: ['tick', 'ST01'],
  },
  {
    script: 'design', fixture: 'design/good', file: 'docs/1-add-widget/spec.md',
    reads: [{ argv: ['validate', 'docs/1-add-widget'], says: /no problems/ }, { argv: ['status', 'docs/1-add-widget'], says: /^total\t2$/m }],
    writes: ['approve', 'the user', 'docs/1-add-widget'],
  },
  {
    script: 'fix', fixture: 'fix/good', file: 'docs/3-double-charge/fix.md',
    reads: [{ argv: ['validate', 'docs/3-double-charge'], says: /fix\.md: 3 steps, 2 attempts/ },
      { argv: ['status', 'docs/3-double-charge'], says: /^ {2}0\/3$/m }],
    writes: ['tick', 'FS01', '--file', 'docs/3-double-charge/fix.md'],
  },
  {
    script: 'rework', fixture: 'rework/good', file: 'docs/3-widget/mod/steps.md',
    reads: [{ argv: ['validate', 'docs/3-widget'], says: /steps\.md: 4 steps, 0 run-log entries, no problems/ },
      { argv: ['status', 'docs/3-widget/mod/steps.md'], says: /^ {2}1\/4$/m }],
    writes: ['tick', 'WK01', '--file', 'docs/3-widget/mod/steps.md'],
  },
  {
    script: 'upgrade', fixture: 'upgrade/good', file: 'docs/3-bump-libs/module-a/steps.md',
    reads: [{ argv: ['validate', 'docs/3-bump-libs'], says: /module-a\/steps\.md: 1 step, 0 attempts/ },
      { argv: ['status', 'docs/3-bump-libs/module-a/steps.md'], says: /^ {2}0\/1$/m }],
    writes: ['tick', 'UP05', '--file', 'docs/3-bump-libs/module-a/steps.md'],
  },
  {
    script: 'findings', fixture: 'findings', file: 'docs/12-add-widget/review/findings.md',
    reads: [{ argv: ['check', 'docs/12-add-widget'], says: /findings are valid/ }],
    writes: ['close', 'docs/12-add-widget', 'RX01', '--status', 'done', '--reason', 'r'],
  },
];

/** Runs every read of a work, then its write: what each printed, with its exit code. */
function runWork(dir: string, w: Work): void {
  for (const { argv, says } of [...w.reads, { argv: w.writes, says: /./ }]) {
    const r = captured([w.script, ...argv], dir);
    const all = [...r.out, ...r.err].join('\n');
    assert.equal(r.code, 0, `${argv.join(' ')}: ${all}`);
    assert.match(all, says, argv.join(' '));
  }
}

/** A fresh copy of a fixture, checked to be in no git repository. */
function outsideRepo(name: string): string {
  const dir = fixture(name);
  const status = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: dir }).status;
  assert.equal(status, 128, 'the directory is in no repository');
  return dir;
}

// Outside any git repository the top directory is the working directory. Test classes are listed by git alone,
// so a command that looks one up says it cannot; every other command works as inside one.
for (const w of WORKS) {
  test(`${w.script} reads and writes its work file outside any git repository`, () => {
    const dir = outsideRepo(w.fixture);
    if (w.script === 'findings') {
      // No open test: no class to look up.
      const file = `${dir}/${w.file}`;
      writeFileSync(file, readFileSync(file, 'utf8')
        .replace(/^\*\*1 bug, /m, '**').replace(/^## Bug\n[\s\S]*?(?=^## )/m, ''));
    }
    runWork(dir, w);
  });
}

const UNLISTED = 'not a git repository - test classes cannot be listed';

test('findings outside any git repository says test classes cannot be listed, exit 3, and changes nothing', () => {
  const dir = outsideRepo('findings');
  const file = `${dir}/docs/12-add-widget/review/findings.md`;
  const before = readFileSync(file, 'utf8');
  const bug = ['--module', 'api', '--summary', 's', '--given', 'g', '--when', 'w', '--then', 't', '--actual', 'a',
    '--test', 'CreateWidgetTest#other', '--fix', 'f', '--target', 'src/CreateWidget.java'];
  for (const argv of [
    ['check', 'docs/12-add-widget'],
    ['close', 'docs/12-add-widget', 'RX01', '--status', 'done', '--reason', 'r'],
    ['add-bug', 'docs/12-add-widget', ...bug],
  ]) {
    const r = captured(['findings', ...argv], dir);
    assert.equal(r.code, 3, `${argv[0]}: ${[...r.out, ...r.err].join('\n')}`);
    assert.deepEqual(r.err, [UNLISTED], argv[0]);
  }
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('findings check outside any git repository still prints what the file itself holds', () => {
  const r = captured(['findings', 'check', 'docs/12-add-widget'], outsideRepo('findings'));
  assert.deepEqual(r.out, ['docs/12-add-widget/review/findings.md: findings are valid']);
});

test('plan acceptance outside any git repository says test classes cannot be listed, exit 3', () => {
  const dir = outsideRepo('plan/good');
  assert.equal(captured(['plan', 'tick', 'RI02'], dir).code, 0);
  const r = captured(['plan', 'acceptance'], dir);
  assert.equal(r.code, 3, [...r.out, ...r.err].join('\n'));
  assert.deepEqual(r.err, [UNLISTED]);
  assert.deepEqual(r.out, []);
});

test('plan acceptance outside any git repository reports a task whose steps name no class to look up', () => {
  // Every step open: no class is looked for, so the report is the one a repository gives.
  const r = captured(['plan', 'acceptance'], outsideRepo('plan/good'));
  assert.equal(r.code, 1, r.err.join('\n'));
  assert.match(r.out.join('\n'), /^\| AC01 +\| open +\| RU01 open · RS01 open \|$/m);
});

test('plan stubs outside any git repository reads the recorded files', () => {
  const dir = outsideRepo('plan/good');
  assert.equal(captured(['plan', 'stub', 'src/CreateWidgetUseCase.java'], dir).code, 0);
  const r = captured(['plan', 'stubs'], dir);
  assert.equal(r.code, 1, r.err.join('\n'));
  assert.match(r.out.join('\n'), /^ {2}src\/CreateWidgetUseCase\.java:3:/m);
});

for (const w of WORKS) {
  test(`${w.script} reads a work file with no trailing newline and writes it back with one`, () => {
    const dir = fixture(w.fixture);
    repo(dir);
    const path = `${dir}/${w.file}`;
    const before = readFileSync(path, 'utf8');
    writeFileSync(path, before.replace(/\n+$/, ''));
    runWork(dir, w);
    const after = readFileSync(path, 'utf8');
    assert.ok(after.endsWith('\n') && !after.endsWith('\n\n'), JSON.stringify(after.slice(-20)));
  });
}

for (const name of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
  test(`a script named ${name} is an unknown script`, () => {
    const err: string[] = [];
    const dir = tmpdir();
    assert.equal(run([name, 'status'], { cwd: dir, repoRoot: dir, out: () => {}, err: (l) => err.push(l) }), 2);
    assert.match(err.join('\n'), new RegExp(`^unknown script '${name}' - one of `));
  });
}
