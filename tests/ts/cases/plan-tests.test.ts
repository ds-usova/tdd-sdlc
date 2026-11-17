// plan.sh tests where the tree is not one plain repository, and where a step names more than its own class.
// Each test builds its own copy of the good plan, so none reads what another wrote.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';
import { both } from '../support/plan-design-findings.ts';
import { edit, repo, tempDir } from '../support/repo.ts';

const PLAN = 'docs/1-add-widget/plan.md';

/** A copy of the good plan, committed unless told otherwise. */
function good(committed = true): string {
  const dir = fixture('plan/good');
  if (committed) repo(dir);
  return dir;
}

const plan = (dir: string, ...args: string[]) => sdlc(dir, 'plan', ...args);

/** Ticks the items, then prints what `tests` says. */
function testsAfter(dir: string, ...ids: string[]): string {
  const ticked = plan(dir, 'tick', ...ids);
  assert.equal(ticked.code, 0, both(ticked));
  const r = plan(dir, 'tests');
  assert.equal(r.code, 0, both(r));
  return r.out;
}

/** A file holding one class, in a folder made for it. */
function classFile(path: string, cls: string, body = ''): void {
  mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  writeFileSync(path, `class ${cls} {${body}}\n`);
}

test('tests: a ticked red step that names no test class says so', () => {
  const dir = good();
  edit(`${dir}/${PLAN}`, (text) => text.replace('RU01 · `CreateWidgetUseCase` · test: `CreateWidgetUseCaseTest` ·',
    'RU01 · the use case, in prose ·'));
  assert.match(testsAfter(dir, 'RU01'), /^RU01 +\(names no test class\)$/m);
});

test('tests: outside a git repository the class is listed and no file is named', () => {
  const dir = good(false);
  classFile(`${dir}/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  const out = testsAfter(dir, 'RU01', 'RU03');
  assert.match(out, /^RU01 +CreateWidgetUseCaseTest$/m);
  assert.match(out, /^RU03 +WidgetUtilsTest$/m);
});

test('tests: a class in a repository nested in this one is found, from the outer top', () => {
  const dir = good();
  classFile(`${dir}/mod/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  classFile(`${dir}/mod/docs/CreateWidgetTest.java`, 'CreateWidgetTest');
  repo(`${dir}/mod`);
  const out = testsAfter(dir, 'RU01', 'RS01');
  assert.match(out, /^RU01 +CreateWidgetUseCaseTest {3}mod\/src\/CreateWidgetUseCaseTest.java$/m);
  // The nested repository's own docs/ is left out, as the outer one's is.
  assert.match(out, /^RS01 +CreateWidgetTest {3}\(not in the tree\)$/m);
});

test('tests: a file the nested repository ignores is not a hit', () => {
  const dir = good();
  classFile(`${dir}/mod/build/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  writeFileSync(`${dir}/mod/.gitignore`, 'build/\n');
  repo(`${dir}/mod`);
  assert.match(testsAfter(dir, 'RU01'), /^RU01 +CreateWidgetUseCaseTest {3}\(not in the tree\)$/m);
});

test('acceptance: a class in a nested repository is covered, with its file', () => {
  const dir = good();
  classFile(`${dir}/mod/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  repo(`${dir}/mod`);
  plan(dir, 'tick', 'RU01');
  assert.match(plan(dir, 'acceptance').out,
    /^\| AC01 +\| .* RU01 `CreateWidgetUseCaseTest` \(mod\/src\/CreateWidgetUseCaseTest.java\)/m);
});

test('tests: a class in a submodule is found', (t) => {
  const dir = good();
  const lib = tempDir();
  classFile(`${lib}/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  repo(lib);
  const git = ['-c', 'protocol.file.allow=always', '-c', 'core.autocrlf=false'];
  try {
    execFileSync('git', [...git, 'submodule', 'add', '-q', lib, 'lib'], { cwd: dir, stdio: 'ignore' });
  } catch {
    t.skip('this git adds no submodule from a local path');
    return;
  }
  assert.match(testsAfter(dir, 'RU01'), /^RU01 +CreateWidgetUseCaseTest {3}lib\/src\/CreateWidgetUseCaseTest.java$/m);
});

// RU03's update: bullet names whenGadgetIsMapped_thenResponseCarriesItsFields(), which its own class holds.
const UPDATED = ' void whenGadgetIsMapped_thenResponseCarriesItsFields() {} ';

test('tests: an update: bullet whose method is in the own class adds no line', () => {
  const out = testsAfter(good(), 'RU03');
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('RU03')),
    ['RU03   WidgetUtilsTest   src/WidgetUtilsTest.java']);
});

test('tests: an update: bullet whose method is in another class lists that class too', () => {
  const dir = good();
  classFile(`${dir}/src/GadgetMapperTest.java`, 'GadgetMapperTest', UPDATED);
  assert.deepEqual(testsAfter(dir, 'RU03').split('\n').filter((l) => l.startsWith('RU03')), [
    'RU03   WidgetUtilsTest   src/WidgetUtilsTest.java',
    'RU03   GadgetMapperTest   src/GadgetMapperTest.java',
  ]);
});

test('tests: a method an update: bullet names in its outcome lists no file', () => {
  const dir = good();
  edit(`${dir}/${PLAN}`, (text) => text.replace('the response record gained `value`', '`toRest()` now maps `value`'));
  classFile(`${dir}/src/WidgetMapper.java`, 'WidgetMapper', ' Object toRest() { return null; } ');
  writeFileSync(`${dir}/NOTES.md`, 'toRest() is the mapper.\n');
  assert.deepEqual(testsAfter(dir, 'RU03').split('\n').filter((l) => l.startsWith('RU03')),
    ['RU03   WidgetUtilsTest   src/WidgetUtilsTest.java']);
});

test('tests: a class in a repository this one ignores is found', () => {
  const dir = good();
  writeFileSync(`${dir}/.gitignore`, 'mod/\nbuild/\n');
  classFile(`${dir}/mod/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  repo(`${dir}/mod`);
  // An ignored folder that is no repository stays out.
  classFile(`${dir}/build/CreateWidgetTest.java`, 'CreateWidgetTest');
  const out = testsAfter(dir, 'RU01', 'RS01');
  assert.match(out, /^RU01 +CreateWidgetUseCaseTest {3}mod\/src\/CreateWidgetUseCaseTest.java$/m);
  assert.match(out, /^RS01 +CreateWidgetTest {3}\(not in the tree\)$/m);
});

test('tests: a class in a repository recorded as a commit, with no .gitmodules, is found', () => {
  const dir = good();
  classFile(`${dir}/mod/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  repo(`${dir}/mod`);
  execFileSync('git', ['-c', 'advice.addEmbeddedRepo=false', 'add', 'mod'], { cwd: dir, stdio: 'ignore' });
  assert.match(testsAfter(dir, 'RU01'), /^RU01 +CreateWidgetUseCaseTest {3}mod\/src\/CreateWidgetUseCaseTest.java$/m);
});

test("tests: an open step's update: bullet lists nothing", () => {
  const dir = good();
  classFile(`${dir}/src/GadgetMapperTest.java`, 'GadgetMapperTest', UPDATED);
  const out = plan(dir, 'tests').out;
  assert.match(out, /^ {2}\(open\) RU03$/m);
  assert.doesNotMatch(out, /GadgetMapperTest/);
});

test('tests: a method named inside a longer name is no hit', () => {
  const dir = good();
  classFile(`${dir}/src/OtherTest.java`, 'OtherTest',
    ' void whenGadgetIsMapped_thenResponseCarriesItsFieldsTwice() {} ');
  assert.doesNotMatch(testsAfter(dir, 'RU03'), /OtherTest/);
});

test('tests: --section leaves out the update: classes of steps outside it', () => {
  const dir = good();
  classFile(`${dir}/src/GadgetMapperTest.java`, 'GadgetMapperTest', UPDATED);
  plan(dir, 'tick', 'RU03', 'RS01');
  assert.doesNotMatch(plan(dir, 'tests', '--section', 'system').out, /GadgetMapperTest|RU03/);
});

test('tests: a linked worktree of the repository is not searched as a module', () => {
  const dir = good();
  classFile(`${dir}/src/CreateWidgetUseCaseTest.java`, 'CreateWidgetUseCaseTest');
  execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'class'],
    { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['worktree', 'add', '-q', '.claude/worktrees/feat'], { cwd: dir, stdio: 'ignore' });
  const out = testsAfter(dir, 'RU01');
  assert.match(out, /^RU01 +CreateWidgetUseCaseTest {3}src\/CreateWidgetUseCaseTest.java$/m);
  assert.doesNotMatch(out, /worktrees/);
});
