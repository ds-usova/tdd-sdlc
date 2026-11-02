// The findings script on a small repository with two reproduction test classes, one tracked and one not.
// The tests run in order and share one findings file: each writer call adds to what the last one left.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';
import { both, sed, shim } from '../support/plan-design-findings.ts';
import { read, repo, tempDir } from '../support/repo.ts';

const WORK = tempDir();
const REPO = `${WORK}/repo`;
const TASK = `${REPO}/docs/12-add-widget`;
const FILE = `${TASK}/review/findings.md`;
mkdirSync(TASK, { recursive: true });
mkdirSync(`${REPO}/src/test`, { recursive: true });
writeFileSync(`${REPO}/src/test/CreateWidgetTest.java`, 'class CreateWidgetTest {}\n');
repo(REPO);
// This reproduction is deliberately untracked and named unlike its class. The writer uses the same
// tracked/untracked, basename-or-source lookup as plan acceptance.
writeFileSync(`${REPO}/src/test/contract_checks.py`, 'class SharedContractTest:\n    pass\n');

const findings = (...args: string[]) => sdlc(REPO, 'findings', ...args);

type Flags = Record<string, string | undefined>;

/** `--name value` pairs from `base` with `over` laid on top; an undefined value drops the flag. */
function flags(base: Flags, over: Flags): string[] {
  return Object.entries({ ...base, ...over }).flatMap(([k, v]) => (v === undefined ? [] : [`--${k}`, v]));
}

/** A bug with every flag filled in but --test. */
const bug = (over: Flags) => flags({ module: 'api', summary: 'symptom', given: 'state', when: 'action',
  then: 'result', actual: 'actual', fix: 'validate', target: 'src/CreateWidget.java' }, over);

/** A critical bug with every flag filled in but --test. */
const critical = (over: Flags) => flags({ module: 'shared', summary: 'two modules read a contract differently',
  kind: 'bug', measured: 'two readers, two meanings', 'grows-because': 'each consumer copies one meaning',
  'breaks-as': 'the second consumer rejects data', fix: 'share the decoder', target: 'src/Decoder.java' }, over);

/** The critical refactoring candidate "validation is copied"; `over` sets its kind and figures. */
const copied = (over: Flags) => critical({ summary: 'validation is copied', fix: 'share validation',
  target: 'src/Validation.java', ...over });

// -- init and the empty file

test('init creates the conventional file', () => {
  const r = shim(REPO, 'findings', 'init', TASK, '--title', 'Add a widget');
  assert.match(r.out, /created: .*docs\/12-add-widget\/review\/findings.md$/m);
});

test('init writes the review title', () => {
  assert.match(read(FILE), /^# Review: Add a widget$/m);
});

test('init writes the clean opening', () => {
  assert.match(read(FILE), /^\*\*Nothing open\.\*\*$/m);
});

test('check accepts the empty file', () => {
  const r = findings('check', TASK);
  assert.equal(r.code, 0, r.err);
});

test('init refuses to replace an existing file', () => {
  assert.notEqual(findings('init', TASK, '--title', 'Replacement').code, 0);
});

// -- bugs require a tracked disabled reproduction

test('bugs require a tracked disabled reproduction', async (t) => {
  const before = read(FILE);
  await t.test('add-bug refuses a missing test argument', () => {
    assert.notEqual(findings('add-bug', TASK, ...bug({ summary: 'an empty name is accepted' })).code, 0);
  });
  await t.test('a rejected add changes no bytes', () => {
    assert.equal(read(FILE), before);
  });
  await t.test('add-bug refuses Test none', () => {
    assert.notEqual(findings('add-bug', TASK, ...bug({ test: 'none' })).code, 0);
  });
  await t.test('add-bug refuses an untracked test class', () => {
    assert.notEqual(findings('add-bug', TASK, ...bug({ test: 'MissingTest#reproduces' })).code, 0);
  });
  await t.test('all rejected bugs leave the file unchanged', () => {
    assert.equal(read(FILE), before);
  });
  await t.test('a module cannot inject a broken code span', () => {
    const r = findings('add-bug', TASK, ...bug({ module: 'bad`module', test: 'CreateWidgetTest#reproduces' }));
    assert.notEqual(r.code, 0);
  });
  await t.test('a summary cannot close its Markdown heading', () => {
    const r = findings('add-bug', TASK, ...bug({ summary: 'bad ** heading', test: 'CreateWidgetTest#reproduces' }));
    assert.notEqual(r.code, 0);
  });
  await t.test('injected Markdown leaves the file unchanged', () => {
    assert.equal(read(FILE), before);
  });
});

test('add-bug records its test reference', () => {
  const r = findings('add-bug', TASK, '--module', 'api', '--summary', 'an empty name is accepted',
    '--given', 'a create request with an empty name', '--when', 'the request is submitted',
    '--then', 'validation rejects it', '--actual', 'a widget is created',
    '--test', 'CreateWidgetTest#rejectsEmptyName', '--fix', 'validate the command', '--target', 'src/CreateWidget.java');
  assert.match(r.out, /^added bug: CreateWidgetTest#rejectsEmptyName$/m);
});

test('the writer supplies the disabled marker', () => {
  assert.match(read(FILE), /^- \*\*Test\*\* `CreateWidgetTest#rejectsEmptyName`, disabled$/m);
});

test('the opening count follows the new bug', () => {
  assert.match(read(FILE), /^\*\*1 bug open\.\*\*$/m);
});

test('the bug file validates', () => {
  const r = findings('check', TASK);
  assert.equal(r.code, 0, r.err);
});

test('a duplicate bug', async (t) => {
  const oneBug = read(FILE);
  await t.test('the writer refuses a duplicate defect test key', () => {
    const r = findings('add-bug', TASK, ...bug({ summary: 'the same reproduction is filed twice',
      test: 'CreateWidgetTest#rejectsEmptyName', fix: 'deduplicate' }));
    assert.notEqual(r.code, 0);
  });
  await t.test('a duplicate defect key changes no bytes', () => {
    assert.equal(read(FILE), oneBug);
  });
  await t.test('a rejected mutation leaves no temporary files', () => {
    const files = readdirSync(`${TASK}/review`, { recursive: true }).map(String);
    assert.deepEqual(files.filter((f) => f.includes('.findings-')), []);
  });
});

// -- critical findings have their own schema

test('a critical bug also requires a test', () => {
  assert.notEqual(findings('add-critical', TASK, ...critical({})).code, 0);
});

test('a non-bug critical rejects a test', () => {
  const r = findings('add-critical', TASK, ...copied({ kind: 'refactoring-candidate', measured: 'four copies',
    'grows-because': 'each command adds one', 'breaks-as': 'a command accepts invalid data',
    test: 'SharedContractTest#reproduces' }));
  assert.notEqual(r.code, 0);
});

test('a critical refactoring candidate is added', () => {
  const r = findings('add-critical', TASK, ...copied({ kind: 'refactoring-candidate', measured: 'four commands repeat it',
    'grows-because': 'each command adds another copy', 'breaks-as': 'one command accepts invalid data' }));
  assert.match(r.out, /^added critical finding$/m);
});

test('critical uses Measured rather than bug observations', () => {
  assert.match(read(FILE), /^- \*\*Measured\*\* four commands repeat it$/m);
});

test('a non-bug critical carries no disabled test', () => {
  assert.doesNotMatch(read(FILE), /SharedContractTest#reproduces/m);
});

test('a duplicate critical', async (t) => {
  const oneCritical = read(FILE);
  await t.test('the writer refuses a duplicate Critical heading key', () => {
    const r = findings('add-critical', TASK, ...copied({ kind: 'deferred-change', measured: 'four commands',
      'grows-because': 'each command adds another copy', 'breaks-as': 'one command rejects valid data' }));
    assert.notEqual(r.code, 0);
  });
  await t.test('a duplicate Critical key changes no bytes', () => {
    assert.equal(read(FILE), oneCritical);
  });
});

test('a critical bug finds an untracked class from source text', () => {
  const r = findings('add-critical', TASK, ...critical({ test: 'SharedContractTest#readsTheSameContract' }));
  assert.equal(r.code, 0, r.err);
});

test('critical bug renders its test', () => {
  assert.match(read(FILE), /^- \*\*Test\*\* `SharedContractTest#readsTheSameContract`, disabled$/m);
});

// -- table commands assign IDs, escape pipes, and restore section order

test('performance starts at PX01', () => {
  const r = findings('add-performance', TASK, '--module', 'api', '--test', 'WidgetLoadTest#loads',
    '--threshold', 'p95 | 100 ms', '--figure', 'p95 | 140 ms');
  assert.match(r.out, /^added: PX01$/m);
});

test('deferred starts at DX01', () => {
  const r = findings('add-deferred', TASK, '--module', 'api', '--what', 'return validation details',
    '--why', 'all 8 invalid requests return one generic error');
  assert.match(r.out, /^added: DX01$/m);
});

test('refactoring starts at RX01', () => {
  const r = findings('add-refactoring', TASK, '--module', 'api', '--what', 'share validation',
    '--why', 'all 4 commands repeat the same checks');
  assert.match(r.out, /^added: RX01$/m);
});

test('the next refactoring gets RX02', () => {
  const r = findings('add-refactoring', TASK, '--module', 'ui', '--what', 'name the formatter',
    '--why', 'both pages repeat the same measured branch');
  assert.match(r.out, /^added: RX02$/m);
});

test('sections are in fixed order despite reverse additions', () => {
  const headings = read(FILE).split('\n').filter((l) => l.startsWith('## '));
  assert.deepEqual(headings, ['## Critical', '## Bug', '## Refactoring candidate', '## Deferred change', '## Performance']);
});

test('table pipes are escaped', () => {
  assert.match(read(FILE), /p95 \\\| 100 ms.*p95 \\\| 140 ms/m);
});

test('the opening line counts every open kind', () => {
  assert.match(read(FILE),
    /^\*\*2 critical findings, 1 bug, 2 refactoring candidates, 1 deferred change, 1 performance finding open\.\*\*$/m);
});

test('the complete writer output validates', () => {
  const r = findings('check', TASK);
  assert.equal(r.code, 0, r.err);
});

// -- closing entries recomputes counts

test('close records a numbered status', () => {
  const r = findings('close', TASK, 'RX01', '--status', 'done', '--reason', 'task 14 | directly');
  assert.match(r.out, /^closed: RX01$/m);
});

test('the row carries the rendered and escaped status', () => {
  assert.match(read(FILE), /^\| RX01 \| done · task 14 \\\| directly \|/m);
});

test('an already closed row is refused', () => {
  assert.notEqual(findings('close', TASK, 'RX01', '--status', 'done', '--reason', 'directly').code, 0);
});

test('close-bug identifies a block by its reproduction', () => {
  const r = findings('close-bug', TASK, '--test', 'CreateWidgetTest#rejectsEmptyName', '--status', 'done',
    '--reason', 'fix 4');
  assert.match(r.out, /^closed bug: CreateWidgetTest#rejectsEmptyName$/m);
});

test('the block status follows Fix', () => {
  assert.match(read(FILE), /^- \*\*Status\*\* done · fix 4$/m);
});

test('an already closed bug is refused', () => {
  const r = findings('close-bug', TASK, '--test', 'CreateWidgetTest#rejectsEmptyName', '--status', 'withdrawn',
    '--reason', 'disproved');
  assert.notEqual(r.code, 0);
});

test('a non-bug critical closes by its stable heading', () => {
  const r = findings('close-critical', TASK, '--module', 'shared', '--summary', 'validation is copied',
    '--status', 'done', '--reason', 'rework 3');
  assert.match(r.out, /^closed critical: shared — validation is copied$/m);
});

test('an already closed critical is refused', () => {
  const r = findings('close-critical', TASK, '--module', 'shared', '--summary', 'validation is copied',
    '--status', 'withdrawn', '--reason', 'disproved');
  assert.notEqual(r.code, 0);
});

test('closed blocks and rows leave the opening count', () => {
  assert.match(read(FILE),
    /^\*\*1 critical finding, 1 refactoring candidate, 1 deferred change, 1 performance finding open\.\*\*$/m);
});

test('the closed file validates', () => {
  const r = findings('check', TASK);
  assert.equal(r.code, 0, r.err);
});

// -- check covers the manual fallback: a hand-edited copy of the file, checked by path

/** Checks a copy of the findings file with one sed edit, and returns what it printed. */
function checkEdited(name: string, re: RegExp, by: string): string {
  const copy = `${WORK}/${name}.md`;
  sed(FILE, re, by, copy);
  return both(findings('check', copy));
}

test('check reports a duplicate manual defect key', () => {
  assert.match(checkEdited('duplicate-test', /SharedContractTest#readsTheSameContract/, 'CreateWidgetTest#rejectsEmptyName'),
    /Test reference 'CreateWidgetTest#rejectsEmptyName' is already used/m);
});

test('check reports a duplicate manual Critical key', () => {
  assert.match(checkEdited('duplicate-critical', /two modules read a contract differently/, 'validation is copied'),
    /Critical heading is already used/m);
});

test('a closed bug stays valid after its old test class is removed', () => {
  execFileSync('git', ['-C', REPO, 'rm', '-q', 'src/test/CreateWidgetTest.java']);
  const r = findings('check', TASK);
  assert.equal(r.code, 0, r.err);
});

test('check reports Test none in a hand-written file', () => {
  assert.match(checkEdited('bad-test', /`SharedContractTest#readsTheSameContract`, disabled/, 'none'),
    /expected `TestClass#method`, disabled/m);
});

test('check reports a bad table status', () => {
  assert.match(checkEdited('bad-status', /\| RX02 \| open \|/, '| RX02 | finished |'),
    /RX02 has invalid Status 'finished'/m);
});

test('check reports a stale manual count', () => {
  assert.match(checkEdited('stale', /^\*\*.*/, '**Nothing open.**'), /opening count is stale/m);
});

test('check reports an empty manual table cell', () => {
  assert.match(checkEdited('empty-cell', /\| RX02 \| open \| `ui` \|/, '| RX02 | open |  |'),
    /Refactoring candidate row has an empty cell/m);
});

test('check requires a backticked table module', () => {
  assert.match(checkEdited('bare-module', /\| RX02 \| open \| `ui` \|/, '| RX02 | open | ui |'), /expected `module`/m);
});

test('check resolves manual test references against the non-ignored tree', () => {
  assert.match(checkEdited('missing-class', /SharedContractTest#readsTheSameContract/, 'MissingTest#readsTheSameContract'),
    /no non-ignored MissingTest class exists outside docs\//m);
});

// -- a path written with backslashes, as PowerShell and Copilot on Windows write one

test('init takes a task directory written with backslashes and names it with slashes', () => {
  const dir = fixture('findings');
  repo(dir);
  const r = sdlc(dir, 'findings', 'init', String.raw`docs\13-other`, '--title', 'Other');
  assert.equal(r.out, 'created: docs/13-other/review/findings.md', r.err);
  assert.match(read(`${dir}/docs/13-other/review/findings.md`), /^# Review: Other$/m);
});

test('init into a task that is a file names the directory it could not create and why', () => {
  const dir = fixture('findings');
  writeFileSync(`${dir}/docs/14-blocked`, 'not a directory\n');
  const r = sdlc(dir, 'findings', 'init', 'docs/14-blocked', '--title', 'Blocked');
  assert.equal(r.code, 1);
  assert.match(r.err, /^could not create docs\/14-blocked\/review: \S/);
});

test('check takes a findings file written with backslashes', () => {
  const dir = fixture('findings');
  repo(dir);
  const r = sdlc(dir, 'findings', 'check', String.raw`docs\12-add-widget\review\findings.md`);
  assert.equal(r.code, 0, both(r));
});

// -- a file name outside ASCII, which git lists quoted unless asked not to

test('add-bug finds a test class in a file named outside ASCII', () => {
  const dir = fixture('findings');
  repo(dir);
  writeFileSync(`${dir}/src/test/проверка_виджета.py`, 'class WidgetNameTest:\n    pass\n');
  const r = sdlc(dir, 'findings', 'add-bug', 'docs/12-add-widget', ...bug({ test: 'WidgetNameTest#rejectsEmpty' }));
  assert.equal(r.code, 0, r.err);
});

// -- a byte order mark, which some Windows editors put first in a file

test('check accepts a findings file that starts with a byte order mark', () => {
  const dir = fixture('findings');
  repo(dir);
  const file = `${dir}/docs/12-add-widget/review/findings.md`;
  writeFileSync(file, `\uFEFF${read(file)}`);
  const r = sdlc(dir, 'findings', 'check', 'docs/12-add-widget');
  assert.equal(r.code, 0, both(r));
});

// -- a reason is written as given

for (const sequence of ['$$', '$&', '$`', "$'", '$1']) {
  test(`close writes a reason holding ${sequence} as it is`, () => {
    const dir = fixture('findings');
    repo(dir);
    const r = sdlc(dir, 'findings', 'close', 'docs/12-add-widget', 'RX01', '--status', 'done', '--reason', `costs ${sequence} x`);
    assert.equal(r.code, 0, r.err);
    const row = read(`${dir}/docs/12-add-widget/review/findings.md`).split('\n').find((l) => l.startsWith('| RX01 '));
    assert.equal(row, `| RX01 | done · costs ${sequence} x | \`api\` | share validation | all 4 commands repeat the same checks |`);
  });
}
