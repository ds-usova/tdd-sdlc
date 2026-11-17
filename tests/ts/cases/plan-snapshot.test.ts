// plan.sh snapshot: a named tree under a module's paths, and what changed since. Each test builds its own
// repository, so none reads what another wrote.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync }
  from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';
import { both } from '../support/plan-design-findings.ts';
import { read, repo, twoRepos } from '../support/repo.ts';

const PLAN = 'docs/1-add-widget/plan.md';
const LOG = 'docs/1-add-widget/plan-log.md';

const git = (dir: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** A copy of the good plan repository, committed. */
function good(): string {
  const dir = fixture('plan/good');
  repo(dir);
  return dir;
}

const snapshot = (dir: string, ...args: string[]) => sdlc(dir, 'plan', 'snapshot', ...args);

/** A file the good plan repository tracks. */
const TRACKED = 'src/WidgetUtilsTest.java';

/** Adds a line to a file, so it differs from what a snapshot or a suite run hashed. */
const edit = (dir: string, file: string): void => appendFileSync(`${dir}/${file}`, '// moved\n');

/** The log's Snapshots entries. A Suite Runs entry names a tree and paths too, and is left out. */
const entries = (dir: string): string[] => read(`${dir}/${LOG}`).split('\n')
  .filter((l) => / · tree [0-9a-f]+ · paths: /.test(l) && !l.includes(' · total '));

test('snapshot take: records the entry, keeps the tree with a ref, makes no commit', () => {
  const dir = good();
  const r = snapshot(dir, 'take', 'start', 'src');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^taken: start · tree [0-9a-f]{12} · paths: src$/);
  const [entry = ''] = entries(dir);
  const hash = /tree ([0-9a-f]+)/.exec(entry)?.[1] ?? '';
  assert.match(entry, /^- start · tree [0-9a-f]{40,} · paths: src$/);
  assert.match(git(dir, 'for-each-ref', '--format=%(refname) %(objecttype)', 'refs/tdd-sdlc').trim(),
    new RegExp(`^refs/tdd-sdlc/docs-1-add-widget-[0-9a-f]{8}/${hash} tree$`));
  assert.equal(git(dir, 'rev-list', '--count', '--all').trim(), '1');
  assert.equal(git(dir, 'branch', '--list').trim().split('\n').length, 1);
});

test('snapshot take: a name already taken over the same paths is kept, not moved', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, TRACKED);
  const r = snapshot(dir, 'take', 'start', 'src');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^kept: start · tree [0-9a-f]{12} · paths: src$/);
  assert.equal(entries(dir).length, 1);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'modified src/WidgetUtilsTest.java');
});

test('snapshot changed: nothing changed', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  const r = snapshot(dir, 'changed', 'start', 'src');
  assert.equal(r.code, 0, both(r));
  assert.equal(r.out, 'nothing changed since start');
});

test('snapshot changed: an edit, an untracked file and a deletion are each named', () => {
  const dir = good();
  writeFileSync(`${dir}/src/Gone.java`, 'class Gone {}\n');
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, TRACKED);
  writeFileSync(`${dir}/src/Fresh.java`, 'class Fresh {}\n');
  rmSync(`${dir}/src/Gone.java`);
  const r = snapshot(dir, 'changed', 'start', 'src');
  assert.equal(r.code, 0, both(r));
  assert.deepEqual(r.out.split('\n').sort(),
    ['added src/Fresh.java', 'deleted src/Gone.java', 'modified src/WidgetUtilsTest.java']);
});

test('snapshot changed: an edit left uncommitted before the snapshot is not a change', () => {
  const dir = good();
  appendFileSync(`${dir}/src/WidgetUtilsTest.java`, '// the user was here\n');
  snapshot(dir, 'take', 'start', 'src');
  assert.equal(snapshot(dir, 'changed', 'start').out, 'nothing changed since start');
});

test('snapshot changed: a path narrows the answer', () => {
  const dir = good();
  mkdirSync(`${dir}/src/sub`);
  writeFileSync(`${dir}/src/sub/Inner.java`, 'class Inner {}\n');
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, 'src/sub/Inner.java');
  edit(dir, TRACKED);
  assert.equal(snapshot(dir, 'changed', 'start', 'src/sub').out, 'modified src/sub/Inner.java');
});

test('snapshot changed --patch: prints the difference itself', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, TRACKED);
  const r = snapshot(dir, 'changed', 'start', '--patch');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^\+\/\/ moved$/m);
  assert.match(r.out, /^diff --git a\/src\/WidgetUtilsTest\.java b\/src\/WidgetUtilsTest\.java$/m);
});

test('snapshot changed --patch: more changed files than one command line holds are all printed', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  // 450 files of some 90 characters each: past the 32,000 characters Windows gives a command line.
  const folder = `src/${'a-folder-with-a-long-name/'.repeat(2)}`;
  mkdirSync(`${dir}/${folder}`, { recursive: true });
  const names = Array.from({ length: 450 }, (_, i) => `${folder}AClassWithAVeryLongNameIndeed${i}Test.java`);
  for (const name of names) writeFileSync(`${dir}/${name}`, 'class T {}\n');
  const r = snapshot(dir, 'changed', 'start', '--patch');
  assert.equal(r.code, 0, both(r));
  assert.equal(r.out.split('\n').filter((l) => l.startsWith('diff --git ')).length, 450);
});

test('snapshot changed: a name nothing took is exit 1', () => {
  const dir = good();
  const r = snapshot(dir, 'changed', 'seam');
  assert.equal(r.code, 1, both(r));
  assert.equal(r.err, `no snapshot named seam in ${LOG}`);
});

test('snapshot: the tree outlives a prune, and is gone once dropped', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, TRACKED);
  git(dir, 'gc', '-q', '--prune=now');
  assert.equal(snapshot(dir, 'changed', 'start').out, 'modified src/WidgetUtilsTest.java');
  assert.equal(snapshot(dir, 'drop').out, 'dropped: 1 snapshot');
  assert.equal(git(dir, 'for-each-ref', 'refs/tdd-sdlc').trim(), '');
  git(dir, 'gc', '-q', '--prune=now');
  const r = snapshot(dir, 'changed', 'start');
  assert.equal(r.code, 1, both(r));
  assert.match(r.err, /^snapshot start \(tree [0-9a-f]{12}\) is gone from .* - nothing to compare$/);
});

test('snapshot: modules that are repositories of their own, under a folder that is none', () => {
  const root = twoRepos();
  const taken = snapshot(root, 'take', 'start', 'a', 'b', '--file', PLAN);
  assert.equal(taken.code, 0, both(taken));
  assert.deepEqual(entries(root).map((l) => l.replace(/tree [0-9a-f]+/, 'tree x')),
    ['- start · tree x · paths: a', '- start · tree x · paths: b']);
  edit(root, 'b/src/One.java');
  writeFileSync(`${root}/a/src/Two.java`, 'class Two {}\n');
  assert.equal(snapshot(root, 'changed', 'start', 'b', '--file', PLAN).out, 'modified b/src/One.java');
  assert.deepEqual(snapshot(root, 'changed', 'start', '--file', PLAN).out.split('\n'),
    ['added a/src/Two.java', 'modified b/src/One.java']);
});

test('snapshot take: a path in no repository is left out, and none at all is exit 1', () => {
  const root = twoRepos();
  mkdirSync(`${root}/loose`);
  writeFileSync(`${root}/loose/x.txt`, 'x\n');
  const mixed = snapshot(root, 'take', 'start', 'a', 'loose', '--file', PLAN);
  assert.equal(mixed.code, 0, both(mixed));
  assert.equal(mixed.err, 'loose is in no git repository - left out of the snapshot');
  assert.equal(entries(root).length, 1);
  const none = snapshot(root, 'take', 'seam', 'loose', '--file', PLAN);
  assert.equal(none.code, 1, both(none));
  assert.equal(entries(root).length, 1);
});

test('snapshot take: the same name with other paths in the same repository is still kept', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  const r = snapshot(dir, 'take', 'start', 'src', 'docs');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^kept: start · tree [0-9a-f]{12} · paths: src$/);
  assert.equal(entries(dir).length, 1);
});

test('snapshot changed: a snapshot path deleted since reads as deleted files', () => {
  const dir = good();
  mkdirSync(`${dir}/extra`);
  writeFileSync(`${dir}/extra/One.java`, 'class One {}\n');
  snapshot(dir, 'take', 'start', 'src', 'extra');
  rmSync(`${dir}/extra`, { recursive: true });
  const r = snapshot(dir, 'changed', 'start');
  assert.equal(r.code, 0, both(r));
  assert.equal(r.out, 'deleted extra/One.java');
  assert.equal(snapshot(dir, 'changed', 'start', 'src').out, 'nothing changed since start');
});

test('snapshot changed: a moved file is one rename', () => {
  const dir = good();
  writeFileSync(`${dir}/src/Old.java`, 'class Old {\n  int a;\n  int b;\n  int c;\n}\n');
  snapshot(dir, 'take', 'start', 'src');
  renameSync(`${dir}/src/Old.java`, `${dir}/src/New.java`);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'renamed src/Old.java -> src/New.java');
});

test('snapshot changed: a path above the snapshot takes it whole, one it does not hold is exit 1', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  edit(dir, TRACKED);
  assert.equal(snapshot(dir, 'changed', 'start', '.').out, 'modified src/WidgetUtilsTest.java');
  const r = snapshot(dir, 'changed', 'start', 'docs');
  assert.equal(r.code, 1, both(r));
  assert.equal(r.err, 'snapshot start holds none of: docs');
});

test('snapshot drop: two logs keeping the same tree each hold a ref', () => {
  const dir = good();
  cpSync(`${dir}/docs/1-add-widget`, `${dir}/docs/2-other`, { recursive: true });
  snapshot(dir, 'take', 'start', 'src', '--file', PLAN);
  snapshot(dir, 'take', 'start', 'src', '--file', 'docs/2-other/plan.md');
  assert.equal(git(dir, 'for-each-ref', 'refs/tdd-sdlc').trim().split('\n').length, 2);
  snapshot(dir, 'drop', '--file', PLAN);
  git(dir, 'gc', '-q', '--prune=now');
  assert.equal(snapshot(dir, 'changed', 'start', '--file', 'docs/2-other/plan.md').out, 'nothing changed since start');
});

test('snapshot changed --patch: a file is named as changed names it, the module folder first', () => {
  const root = twoRepos();
  snapshot(root, 'take', 'start', 'a', 'b', '--file', PLAN);
  appendFileSync(`${root}/b/src/One.java`, '// moved\n');
  const r = snapshot(root, 'changed', 'start', 'b', '--patch', '--file', PLAN);
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^diff --git a\/b\/src\/One\.java b\/b\/src\/One\.java$/m);
});

test('snapshot changed: every snapshot path deleted since reads as all its files deleted', () => {
  const dir = good();
  mkdirSync(`${dir}/extra`);
  writeFileSync(`${dir}/extra/One.java`, 'class One {}\n');
  snapshot(dir, 'take', 'start', 'extra');
  rmSync(`${dir}/extra`, { recursive: true });
  const r = snapshot(dir, 'changed', 'start');
  assert.equal(r.code, 0, both(r));
  assert.equal(r.out, 'deleted extra/One.java');
});

test('snapshot take: a path the repository ignores is refused, and nothing is taken', () => {
  const dir = good();
  writeFileSync(`${dir}/.gitignore`, 'build/\n');
  mkdirSync(`${dir}/build`);
  writeFileSync(`${dir}/build/out.txt`, 'x\n');
  const r = snapshot(dir, 'take', 'start', 'src', 'build');
  assert.equal(r.code, 2, both(r));
  assert.equal(r.err, 'git ignores build - its tree cannot be recorded');
  assert.equal(entries(dir).length, 0);
});

test('snapshot take: an ignored file under a path taken is left out, and stops nothing', () => {
  const dir = good();
  writeFileSync(`${dir}/.gitignore`, 'out/\n');
  mkdirSync(`${dir}/src/out`);
  writeFileSync(`${dir}/src/out/a.txt`, 'x\n');
  assert.equal(snapshot(dir, 'take', 'start', 'src').code, 0);
  writeFileSync(`${dir}/src/out/a.txt`, 'y\n');
  assert.equal(snapshot(dir, 'changed', 'start').out, 'nothing changed since start');
});

test('snapshot take: a path holding a comma is refused, and nothing is taken', () => {
  const dir = good();
  mkdirSync(`${dir}/a,b`);
  writeFileSync(`${dir}/a,b/x.txt`, 'x\n');
  const r = snapshot(dir, 'take', 'start', 'a,b');
  assert.equal(r.code, 2, both(r));
  assert.equal(r.err, 'a path holding a comma cannot be recorded: a,b');
  assert.equal(entries(dir).length, 0);
});

/** A snapshot of src/ holding OldTest.java, then that file renamed to NewTest.java with one test dropped. */
function renamedTest(): string {
  const dir = good();
  const body = ['class OldTest {', ...['first', 'second', 'third', 'fourth'].map((m) => `  void ${m}() {}`), '}'];
  writeFileSync(`${dir}/src/OldTest.java`, `${body.join('\n')}\n`);
  snapshot(dir, 'take', 'start', 'src');
  rmSync(`${dir}/src/OldTest.java`);
  writeFileSync(`${dir}/src/NewTest.java`, `${body.filter((l) => !l.includes('second')).join('\n')}\n`);
  return dir;
}

for (const [side, path] of [['new', 'src/NewTest.java'], ['old', 'src/OldTest.java']] as const) {
  test(`snapshot changed: narrowed to a renamed file's ${side} path, it is still one rename`, () => {
    assert.equal(snapshot(renamedTest(), 'changed', 'start', path).out, 'renamed src/OldTest.java -> src/NewTest.java');
  });

  test(`snapshot changed --patch: narrowed to a renamed file's ${side} path, the line it lost is printed`, () => {
    const out = snapshot(renamedTest(), 'changed', 'start', path, '--patch').out;
    assert.match(out, /^rename from src\/OldTest\.java$/m);
    assert.match(out, /^rename to src\/NewTest\.java$/m);
    assert.match(out, /^- {2}void second\(\) \{\}$/m);
    assert.doesNotMatch(out, /^\+ {2}void first/m);
  });
}

test('snapshot changed: narrowed to one file, a file renamed beside it is not printed', () => {
  const dir = renamedTest();
  edit(dir, TRACKED);
  assert.equal(snapshot(dir, 'changed', 'start', TRACKED).out, 'modified src/WidgetUtilsTest.java');
  assert.doesNotMatch(snapshot(dir, 'changed', 'start', TRACKED, '--patch').out, /OldTest|NewTest/);
});

test('snapshot changed --patch: a file whose name holds pattern characters is compared as named', () => {
  const dir = good();
  writeFileSync(`${dir}/src/[a]+.txt`, 'one\n');
  snapshot(dir, 'take', 'start', 'src');
  appendFileSync(`${dir}/src/[a]+.txt`, 'two\n');
  assert.match(snapshot(dir, 'changed', 'start', '--patch').out, /^\+two$/m);
});

test('snapshot of the whole repository: the entry it writes and the plan it ticks are no change', () => {
  const dir = good();
  const r = snapshot(dir, 'take', 'start', '.');
  assert.equal(r.code, 0, both(r));
  assert.equal(snapshot(dir, 'changed', 'start').out, 'nothing changed since start');
  assert.equal(sdlc(dir, 'plan', 'tick', 'ST01').code, 0);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'nothing changed since start');
  edit(dir, TRACKED);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'modified src/WidgetUtilsTest.java');
});

test("snapshot of the whole repository: another task's directory is still compared", () => {
  const dir = good();
  mkdirSync(`${dir}/docs/2-other`);
  writeFileSync(`${dir}/docs/2-other/spec.md`, '# other\n');
  snapshot(dir, 'take', 'start', '.');
  appendFileSync(`${dir}/docs/2-other/spec.md`, 'more\n');
  assert.equal(snapshot(dir, 'changed', 'start').out, 'modified docs/2-other/spec.md');
});

test('snapshot changed: a path in a repository nested below a snapshot path is not that snapshot to answer', () => {
  const dir = good();
  mkdirSync(`${dir}/mod/src`, { recursive: true });
  writeFileSync(`${dir}/mod/src/One.java`, 'class One {}\n');
  repo(`${dir}/mod`);
  snapshot(dir, 'take', 'start', '.');
  edit(dir, TRACKED);
  const r = snapshot(dir, 'changed', 'start', 'mod/src');
  assert.equal(r.code, 1, both(r));
  assert.equal(r.out, '');
  assert.equal(r.err, 'snapshot start holds none of: mod/src');
});

test('snapshot: a repository inherited from a git hook is not the one used', () => {
  const dir = good();
  const other = good();
  process.env.GIT_DIR = `${other}/.git`;
  process.env.GIT_WORK_TREE = other;
  try {
    assert.equal(snapshot(dir, 'take', 'start', 'src').code, 0);
  } finally {
    delete process.env.GIT_DIR;
    delete process.env.GIT_WORK_TREE;
  }
  assert.equal(git(other, 'for-each-ref', 'refs/tdd-sdlc').trim(), '');
  assert.notEqual(git(dir, 'for-each-ref', 'refs/tdd-sdlc').trim(), '');
});

test('snapshot: with safecrlf on, a file whose line ends git converts is still hashed', () => {
  const dir = good();
  git(dir, 'config', 'core.autocrlf', 'true');
  git(dir, 'config', 'core.safecrlf', 'true');
  writeFileSync(`${dir}/src/Unix.java`, 'class Unix {}\n');
  const r = snapshot(dir, 'take', 'start', 'src');
  assert.equal(r.code, 0, both(r));
});

// Only a disk that ignores case opens "SRC" as "src": elsewhere the path does not exist and take refuses it.
const caseBlind = existsSync(import.meta.filename.toUpperCase()) && existsSync(import.meta.filename.toLowerCase());

test('snapshot: a path typed in another case is the same path', { skip: !caseBlind }, () => {
  const dir = good();
  const taken = snapshot(dir, 'take', 'start', 'SRC');
  assert.equal(taken.code, 0, both(taken));
  assert.match(taken.out, / · paths: src$/);
  appendFileSync(`${dir}/src/WidgetUtilsTest.java`, '// moved\n');
  assert.equal(snapshot(dir, 'changed', 'start', 'Src').out, 'modified src/WidgetUtilsTest.java');
  assert.equal(snapshot(dir, 'drop', '--file', PLAN.replace('docs', 'DOCS')).out, 'dropped: 1 snapshot');
  assert.equal(git(dir, 'for-each-ref', 'refs/tdd-sdlc').trim(), '');
});

test('snapshot: a module folder that is a link into another repository is found there', (t) => {
  const root = twoRepos();
  try {
    symlinkSync(`${root}/b`, `${root}/linked`, 'junction');
  } catch {
    t.skip('this account may not make a link');
    return;
  }
  const r = snapshot(root, 'take', 'start', 'linked', '--file', PLAN);
  assert.equal(r.code, 0, both(r));
  appendFileSync(`${root}/b/src/One.java`, '// moved\n');
  // A file is named where its repository holds it, not through the link.
  assert.equal(snapshot(root, 'changed', 'start', '--file', PLAN).out, 'modified b/src/One.java');
});

test('snapshot take: a name whose tree git no longer holds is taken again, in its entry', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  snapshot(dir, 'drop');
  git(dir, 'gc', '--prune=now', '--quiet');
  edit(dir, TRACKED);
  const r = snapshot(dir, 'take', 'start', 'src');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^taken: start · tree [0-9a-f]{12} · paths: src$/);
  assert.equal(entries(dir).length, 1);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'nothing changed since start');
});

test('snapshot take: a name kept after a drop holds its tree again', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  snapshot(dir, 'drop');
  assert.match(snapshot(dir, 'take', 'start', 'src').out, /^kept: start /);
  git(dir, 'gc', '--prune=now', '--quiet');
  edit(dir, TRACKED);
  assert.equal(snapshot(dir, 'changed', 'start').out, 'modified src/WidgetUtilsTest.java');
});

test('snapshot take: an entry goes under the last one, an empty line before the next heading', () => {
  const dir = good();
  snapshot(dir, 'take', 'start', 'src');
  const recorded = sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', 'src');
  assert.equal(recorded.code, 0, both(recorded));
  snapshot(dir, 'take', 'seam', 'src');
  const lines = read(`${dir}/${LOG}`).split('\n');
  const at = lines.indexOf('## Snapshots');
  assert.equal(lines[at + 1], '');
  assert.match(lines[at + 2] ?? '', /^- start /);
  assert.match(lines[at + 3] ?? '', /^- seam /);
  assert.equal(lines[at + 4], '');
  assert.equal(lines[at + 5], '## Suite Runs');
});
