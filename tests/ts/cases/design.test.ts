// The design script: every subcommand on the task in tests/fixtures/design/good, in the shape
// design-task writes. Each refusal is a bad/<what-is-wrong> overlay; see the fixtures' README.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';
import { both, runIn, sed, shim } from '../support/plan-design-findings.ts';
import { repo, variant } from '../support/repo.ts';

const SIZE = /^2 requirements, 2 scenarios, 2 decisions, 1 design artifacts, 13 concerns, 2 findings, no problems$/m;

// The task directory of a copy of good with bad/<name> laid over it, as a repository.
const badTask = (name: string) => `${variant('design', name)}/docs/1-add-widget`;

// Every task is passed by its absolute path, so the command may run from the repository's top.
const design = (task: string, ...args: string[]) => sdlc(task.replace(/\/docs\/.*$/, ''), 'design', ...args, task);
const lineOf = (path: string, n: number): string => {
  const line = readFileSync(path, 'utf8').split('\n')[n - 1];
  assert.ok(line !== undefined, `${path} has no line ${n}`);
  return line;
};

// --- a settled task, every subcommand

const P = fixture('design/good');
repo(P);
const T = `${P}/docs/1-add-widget`;

test('validate: settled task exits 0', () => {
  const r = shim(P, 'design', 'validate', T);
  assert.equal(r.code, 0, r.err);
});

test('validate: prints the size line', () => {
  assert.match(both(design(T, 'validate')), SIZE);
});

test('validate: addressed by the log', () => {
  const r = design(`${T}/design-log.md`, 'validate');
  assert.equal(r.code, 0, r.err);
});

test('validate: addressed by a design artifact', () => {
  const r = design(`${T}/api-update.md`, 'validate');
  assert.equal(r.code, 0, r.err);
});

test('validate: a task may need no design artifacts', () => {
  const none = fixture('design/good');
  const task = `${none}/docs/1-add-widget`;
  sed(`${task}/spec.md`, /^- \[API update\].*/, 'None.');
  rmSync(`${task}/api-update.md`);
  repo(none);
  const r = design(task, 'validate');
  assert.equal(r.code, 0, r.err);
});

test('validate: a Caveats section in the design log still validates', () => {
  appendFileSync(`${T}/design-log.md`, '\n## Caveats\n\n- **CV01:** design.sh absent at the grill. Findings checked by hand.\n');
  const r = design(T, 'validate');
  assert.equal(r.code, 0, r.err);
});

test('validate: and the size line is unchanged', () => {
  assert.match(both(design(T, 'validate')), SIZE);
});

test('validate: the single task in flight is found from the repo', () => {
  const r = runIn(P, 'design', 'validate');
  assert.equal(r.code, 0, r.err);
});

test('settled: no must-decide left', () => {
  const r = design(T, 'settled');
  assert.equal(r.code, 0, r.err);
});

test('status: counts per basis', () => {
  assert.equal(design(T, 'status').out, 'decided\t2\ntotal\t2');
});

test('show: question, Answer and Basis of one entry', () => {
  assert.equal(design(T, 'show', 'DN04').out, [
    '- **DN04:** What happens when the same widget is created twice concurrently?',
    '  - Answer: One request wins with 200; the other returns 409.',
    '  - Basis: decided (user, 2026-07-30)',
  ].join('\n'));
});

test('show: several IDs print in order, blank-line separated', () => {
  assert.equal(design(T, 'show', 'DN01', 'DN04').out, [
    "- **DN01:** Must a widget's name be unique, and what does a duplicate return?",
    '  - Answer: Unique per parent. A duplicate returns 409.',
    '  - Basis: decided (user, 2026-07-30)',
    '',
    '- **DN04:** What happens when the same widget is created twice concurrently?',
    '  - Answer: One request wins with 200; the other returns 409.',
    '  - Basis: decided (user, 2026-07-30)',
  ].join('\n'));
});

test('show: an unknown ID fails', () => {
  assert.notEqual(design(T, 'show', 'DN99').code, 0);
});

test('unknown command exits 2', () => {
  assert.equal(design(T, 'frobnicate').code, 2);
});

// --- approve / approved

test('approved: no Approved line yet', () => {
  assert.notEqual(design(T, 'approved').code, 0);
});

test('approve: writes who, date and hash', () => {
  assert.match(design(T, 'approve', 'the user').out,
    /^\*\*Approved:\*\* the user, [0-9]{4}-[0-9]{2}-[0-9]{2}, [0-9a-f]{12}$/m);
});

test('approve: the Format line stays on line 3', () => {
  assert.equal(lineOf(`${T}/spec.md`, 3), '**Format:** 2');
});

test('approve: the Approved line sits under it, on line 4', () => {
  assert.match(lineOf(`${T}/spec.md`, 4), /^\*\*Approved:\*\* the user, [0-9]{4}-[0-9]{2}-[0-9]{2}, [0-9a-f]{12}$/);
});

test('approved: passes once written', () => {
  const r = design(T, 'approved');
  assert.equal(r.code, 0, r.err);
});

test('approved: an edit below the headings makes it stale', () => {
  // The edit after approval is the behaviour under test: an edit below the headings.
  sed(`${T}/spec.md`, /^Allow API clients to create widgets\./, 'Allow API clients to create and list widgets.');
  assert.match(both(design(T, 'approved')), /predates an edit/m);
});

// --- settled fails on an open decision

test('open-dn07', async (t) => {
  const task = badTask('open-dn07');
  await t.test('validate: a must-decide is not a problem', () => {
    const r = design(task, 'validate');
    assert.equal(r.code, 0, r.err);
  });
  const settled = design(task, 'settled');
  await t.test('settled: exits 1 with a must-decide', () => {
    assert.equal(settled.code, 1);
  });
  await t.test('settled: names the open entry', () => {
    assert.match(both(settled), /^ {2}DN07\tWho may create/m);
  });
  await t.test('status: counts the must-decide', () => {
    assert.match(design(task, 'status').out, /^must-decide\t1$/m);
  });
});

test('validate: a must-decide carrying an Answer', () => {
  assert.match(design(badTask('must-decide-with-answer'), 'validate').out, /DN07 is must-decide but carries an Answer/m);
});

// --- validate: the format line

test('no-format-line', async (t) => {
  const r = design(badTask('no-format-line'), 'validate');
  await t.test('validate: no Format line exits 1', () => {
    assert.equal(r.code, 1);
  });
  await t.test('validate: names the missing Format line', () => {
    assert.match(both(r), /spec.md: no \*\*Format:\*\* line - written before format 2/m);
  });
});

test('validate: a foreign format number', () => {
  assert.match(both(design(badTask('format-1'), 'validate')), /spec.md: \*\*Format:\*\* 1, and this plugin reads format 2/m);
});

// --- validate: duplicate ids and placeholders

test('duplicate-ids', async (t) => {
  const v = both(design(badTask('duplicate-ids'), 'validate'));
  await t.test('validate: duplicate RQ', () => {
    assert.match(v, /^spec: RQ01 is defined twice$/m);
  });
  await t.test('validate: duplicate AC', () => {
    assert.match(v, /^spec: AC01 is defined twice$/m);
  });
  await t.test('validate: duplicate DN', () => {
    assert.match(v, /^spec: DN01 is defined twice$/m);
  });
});

test('placeholders', async (t) => {
  const r = design(badTask('placeholders'), 'validate');
  const v = both(r);
  await t.test('validate: placeholders exit 1', () => {
    assert.equal(r.code, 1);
  });
  await t.test('validate: a TBD requirement', () => {
    assert.match(v, /^spec: RQ02 states nothing$/m);
  });
  await t.test('validate: a decided with nothing after it', () => {
    assert.match(v, /^spec: DN01 is 'decided' with nothing after it/m);
  });
  await t.test('validate: a findings row with an empty cell', () => {
    assert.match(v, /^design log: DF02 leaves a cell empty/m);
  });
  await t.test('validate: a concern with no why', () => {
    assert.match(v, /^design log: concern 'recovery' has a verdict with no why$/m);
  });
});

// --- validate: the design artifacts and the log

test('design-gaps', async (t) => {
  const task = badTask('design-gaps');
  const v = both(design(task, 'validate'));
  await t.test('validate: a source file in an artifact', () => {
    assert.match(v, /design artifact: names a source file, `widget.cpp`/m);
  });
  await t.test('validate: a grill-design concern with no row', () => {
    assert.match(v, /^design log: grill-design ran but Concerns has no 'concurrency' row$/m);
  });
  await t.test('validate: a decided entry with no Decision Bases line', () => {
    assert.match(v, /^design log: DN04 is decided but Decision Bases has no entry/m);
  });
  await t.test('validate: linked artifact is missing', () => {
    rmSync(`${task}/api-update.md`); // an overlay cannot remove a file
    assert.match(both(design(task, 'validate')), /^spec: design artifact 'api-update.md' does not exist beside the spec$/m);
  });
});

// --- two tasks in flight

test('second-task-in-flight', async (t) => {
  const r = runIn(variant('design', 'second-task-in-flight'), 'design', 'settled');
  await t.test('no task given with two in flight exits 2', () => {
    assert.equal(r.code, 2);
  });
  await t.test('and lists the first task', () => {
    assert.match(both(r), /^ {2}.*\/docs\/1-add-widget$/m);
  });
  await t.test('and lists the second task', () => {
    assert.match(both(r), /^ {2}.*\/docs\/9-second$/m);
  });
});

// --- paths written with backslashes, as PowerShell and Copilot on Windows write them

/** The design script run on a fresh copy of good, made a repository. */
function freshDesign(...args: string[]) {
  const dir = fixture('design/good');
  repo(dir);
  return sdlc(dir, 'design', ...args);
}

test('validate takes a --file written with backslashes', () => {
  assert.match(both(freshDesign('validate', '--file', String.raw`docs\1-add-widget\spec.md`)), SIZE);
});

test('validate takes a task directory written with backslashes', () => {
  assert.match(both(freshDesign('validate', String.raw`docs\1-add-widget`)), SIZE);
});

test('validate takes a --spec and a --log written with backslashes', () => {
  const r = freshDesign('validate', '--spec', String.raw`docs\1-add-widget\spec.md`,
    '--log', String.raw`docs\1-add-widget\design-log.md`);
  assert.match(both(r), SIZE);
});
