// The plan script on the fixture repository under tests/fixtures/plan/good. The tests run in order and
// share one repository: a tick, a block or an edit early on is what a later test reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, rmSync, symlinkSync, writeFileSync, cpSync } from 'node:fs';
import { fixture, sdlc, TESTS } from '../helpers.ts';
import { both, insertAfter, runIn, sed, shim } from '../support/plan-design-findings.ts';
import { edit, read, repo, tempDir, twoRepos, variant } from '../support/repo.ts';

const REPO = fixture('plan/good');
const TASK = `${REPO}/docs/1-add-widget`;
const PLAN = `${TASK}/plan.md`;
const LOG = `${TASK}/plan-log.md`;
repo(REPO);

// Every command runs from the repository's top: the plan is found from there.
const plan = (...args: string[]) => sdlc(REPO, 'plan', ...args);
const out = (...args: string[]) => plan(...args).out;

// A broken copy of the repository, for --file: good/ with one bad/ variant laid over it. It sits outside
// REPO, so its plan is never the plan in flight.
const badPlan = (name: string) => `${variant('plan', name)}/docs/1-add-widget/plan.md`;
const validateBad = (path: string) => both(plan('validate', '--file', path));

// -- validate, status, next on the template

test('validate: the example plan has no problems', () => {
  const r = shim(REPO, 'plan', 'validate');
  assert.equal(r.code, 0, r.err);
});

test('validate: counts 23 items and 2 run-log entries', () => {
  assert.match(out('validate'), /23 items, 2 run-log entries, no problems/m);
});

test('status: every item open', () => {
  assert.match(out('status'), /TOTAL +0\/23/m);
});

test('status: the first group lists its open ids', () => {
  assert.match(out('status'), /Stabilization +0\/10 +open: ST01, ST02/m);
});

test('next: the earliest group with open work', () => {
  assert.match(out('next'), /^group: Stabilization/m);
});

test('next: ST01 eligible', () => {
  assert.match(out('next'), /^ST01 /m);
});

test('next: a later group is not offered', () => {
  assert.doesNotMatch(out('next'), /^GU01/m);
});

test('next: an ambiguous --group is refused', () => {
  assert.notEqual(plan('next', '--group', 'phase').code, 0);
});

test('next: a --group nothing matches is refused', () => {
  assert.notEqual(plan('next', '--group', 'nowhere').code, 0);
});

// -- after:

test('next stabilization: independent items are eligible', () => {
  assert.match(out('next', '--group', 'stabilization', '--section', 'interface-first', '--all'), /^ST05 /m);
});

test('next stabilization: a stub that waits only on an eligible item of its section is a chain', () => {
  const lines = out('next', '--group', 'stabilization', '--section', 'interface-first');
  assert.match(lines, /^ {2}\(chain\) ST07 +after ST05 {2}Stub `CreateWidgetUseCase\.createWidget\(\)`/m);
});

test('next --all: a chain item is not listed as waiting too', () => {
  assert.doesNotMatch(out('next', '--group', 'stabilization', '--section', 'interface-first', '--all'),
    /\(waiting\) ST07/m);
});

test('next --group green: GU03 eligible', () => {
  assert.match(out('next', '--group', 'green', '--all'), /^GU03 /m);
});

test('next --group green: GI02 not eligible', () => {
  assert.doesNotMatch(out('next', '--group', 'green', '--all'), /^GI02/m);
});

test('next --all: GI02 waits on GU03', () => {
  assert.match(out('next', '--group', 'green', '--all'), /\(waiting\) GI02 +after GU03/m);
});

test('next: an item waiting on another section is no chain: another agent type implements it', () => {
  assert.doesNotMatch(out('next', '--group', 'green', '--all'), /\(chain\) GI02/m);
});

test('tick GU03 prints the ticked line', () => {
  assert.match(out('tick', 'GU03'), /^- \[x\] GU03/m);
});

test('next --group green: GI02 eligible once GU03 is ticked', () => {
  assert.match(out('next', '--group', 'green'), /^GI02 /m);
});

test("next --section: only the section's items", () => {
  assert.match(out('next', '--group', 'green', '--section', 'unit'), /^GU01/m);
});

test('next --section: other sections excluded', () => {
  assert.doesNotMatch(out('next', '--group', 'green', '--section', 'unit'), /^GI01/m);
});

// -- tick and status agree

test('status after tick: 2/10 and ST01 no longer open', () => {
  plan('tick', 'ST01', 'ST02');
  assert.match(out('status'), /Stabilization +2\/10 +open: ST03/m);
});

test('status after tick: total', () => {
  assert.match(out('status'), /TOTAL +3\/23/m);
});

test('tick again: reported, not rewritten', () => {
  assert.match(out('tick', 'ST01'), /^already ticked: ST01$/m);
});

test('tick: an unknown id in the batch fails', () => {
  assert.notEqual(plan('tick', 'ST03', 'ZZ99').code, 0);
});

test('tick: an unknown id ticks nothing', () => {
  assert.match(out('show', 'ST03'), /^- \[ \] ST03/m);
});

test('show: an unknown id fails', () => {
  assert.notEqual(plan('show', 'ZZ99').code, 0);
});

// -- show

test('show: the fenced block indented under ST01 belongs to it', () => {
  assert.match(out('show', 'ST01'), /operationId: createWidget/m);
});

test('show: the next item is not printed', () => {
  assert.doesNotMatch(out('show', 'ST01'), /ST02/m);
});

test('show: several ids come blank-line separated', () => {
  const blank = out('show', 'RU02', 'RU03').split('\n').filter((l) => l === '');
  assert.equal(blank.length, 1);
});

test('show: a bare plan path is accepted', () => {
  assert.match(out('show', 'GU03', 'docs/1-add-widget/plan.md'), /^- \[x\] GU03/m);
});

// -- block

test("block: numbered after the log's last entry", () => {
  assert.match(out('block', 'RI01', 'database is down, see docs/notes.md'), /recorded as RL03/m);
});

test('block: the entry is appended to the Run Log', () => {
  assert.match(read(LOG), /^- \*\*RL03 \(RI01\):\*\* database is down, see docs\/notes.md$/m);
});

test('block: an empty Resolved line under it', () => {
  assert.match(read(LOG), /^ {2}- Resolved:$/m);
});

test('block: leaves the item open', () => {
  assert.match(out('show', 'RI01'), /^- \[ \] RI01/m);
});

test('block: the log still validates', () => {
  assert.equal(plan('validate').code, 0);
});

test('caveats: a Caveats section in the log still validates', () => {
  appendFileSync(LOG, '\n## Caveats\n\n- **CV01:** plan.sh refused from RU01 on. Ticks and validation by hand.\n');
  assert.equal(plan('validate').code, 0);
});

test('caveats: the counts are unchanged', () => {
  assert.match(out('validate'), /23 items, 3 run-log entries, no problems/m);
});

test('block: an unknown id is refused', () => {
  assert.notEqual(plan('block', 'ZZ99', 'note').code, 0);
});

test('block: needs a note', () => {
  assert.notEqual(plan('block', 'RI01').code, 0);
});

// -- validate guards

test('validate: no Format line fails', () => {
  assert.notEqual(plan('validate', '--file', badPlan('no-format-line')).code, 0);
});

test('validate: no Format line is named', () => {
  assert.match(validateBad(badPlan('no-format-line')), /no \*\*Format:\*\* line/m);
});

test('validate: an older format is named', () => {
  assert.match(validateBad(badPlan('format-1')), /\*\*Format:\*\* 1, and this plugin reads format 2/m);
});

test('validate: duplicate id', () => {
  assert.match(validateBad(badPlan('duplicate-st01')), /^duplicate ID: ST01/m);
});

test('validate: after: naming nothing', () => {
  assert.match(validateBad(badPlan('after-names-nothing')), /^GI02 depends on GU99, which no item defines/m);
});

test('validate: a placeholder then:', () => {
  assert.match(validateBad(badPlan('then-placeholder')), /^RU01 leaves "then:" empty at line/m);
});

test('validate guards: covers-prose', async (t) => {
  const v = validateBad(badPlan('covers-prose'));
  await t.test('validate: a covers: written as prose', () => {
    assert.match(v, /^RU02's covers: is not a list of backticked entries/m);
  });
  await t.test('validate: a mocks: written as prose', () => {
    assert.match(v, /^RI02's mocks: is not 'none' or a list of backticked names/m);
  });
  await t.test('validate: a component entry point is code', () => {
    assert.doesNotMatch(v, /^RI02's covers:/m);
  });
  await t.test('validate: a red step without covers:', () => {
    assert.match(v, /^RS01 has no 'covers:'/m);
  });
  await t.test('validate: a backticked covers: is not reported', () => {
    assert.doesNotMatch(v, /^RU01/m);
  });
});

test('validate guards: plan-shape', async (t) => {
  const v = validateBad(badPlan('plan-shape'));
  await t.test('validate: a section the plan does not have', () => {
    assert.match(v, /^'## Components' \(line [0-9]+\) is not a plan section/m);
  });
  await t.test('validate: a missing Spec line', () => {
    assert.match(v, /^no \*\*Spec:\*\* line/m);
  });
  await t.test('validate: a section out of order', () => {
    assert.match(v, /^'#### TDD Unit Red Phase' \(line [0-9]+\) is out of order under Red Phase/m);
  });
  await t.test("validate: a step under another type's section", () => {
    assert.match(v, /^RS01 sits under 'Red Phase \/ TDD Unit Red Phase'/m);
  });
  await t.test('validate: a green step waiting on a red one', () => {
    assert.match(v, /^GI02's after: names RU03/m);
  });
  await t.test('validate: a red step with no green pair', () => {
    assert.match(v, /^RU03 has no green step/m);
  });
  await t.test('validate: a green step with no red pair', () => {
    assert.match(v, /^GU03 has no red step/m);
  });
  await t.test('validate: a paired step is not reported', () => {
    assert.doesNotMatch(v, /^RU01 has no green/m);
  });
});

test('validate: a Spec link to nothing', () => {
  assert.match(validateBad(badPlan('spec-missing')), /^\*\*Spec:\*\* links nowhere.md, which does not exist/m);
});

test('validate guards: spec-open', async (t) => {
  const v = validateBad(badPlan('spec-open'));
  await t.test('validate: a spec still open', () => {
    assert.match(v, /^the spec is not settled/m);
  });
  await t.test('validate: names the open decision', () => {
    assert.match(v, /DN02/m);
  });
});

test('validate: update: naming a method not in the tree', () => {
  assert.match(validateBad(badPlan('update-names-missing-method')),
    /RU03 names 'whenNothing_thenNothing\(\)' in an update: bullet/m);
});

test('validate: a missing log', () => {
  // missing-log holds the plan alone, so it is used as is rather than laid over good/.
  const path = `${fixture('plan/bad/missing-log')}/docs/1-add-widget/plan.md`;
  assert.match(validateBad(path), /^no plan log at/m);
});

test('status: refuses a plan whose fence never closes', () => {
  assert.notEqual(plan('status', '--file', badPlan('unclosed-fence')).code, 0);
});

// -- validate: the Performance section

test('validate: the Performance section, pm-good', async (t) => {
  const p = badPlan('pm-good');
  await t.test('validate: a PM item under Post-Implementation Steps / Performance passes', () => {
    const r = plan('validate', '--file', p);
    assert.equal(r.code, 0, r.err);
  });
  await t.test("show: a PM item's threshold line is part of it", () => {
    assert.match(out('show', 'PM01', '--file', p), /^ {2}- threshold: 300 ms/m);
  });
  await t.test('show: a rerun item needs no threshold', () => {
    assert.match(out('show', 'PM02', '--file', p), /· rerun$/m);
  });
});

test('validate: the Performance section, pm-two-sections', async (t) => {
  const v = validateBad(badPlan('pm-two-sections'));
  await t.test('validate: a second Performance section under Red Phase', () => {
    assert.match(v, /^the Performance section \(line [0-9]+\) sits under 'Red Phase'/m);
  });
  await t.test('validate: a non-PM item under Performance', () => {
    assert.match(v, /^RS09 sits under Performance/m);
  });
  await t.test('validate: the correct Performance section is not reported', () => {
    assert.doesNotMatch(v, /sits under 'Post-Implementation/m);
  });
  await t.test('validate: exactly one Performance section is reported', () => {
    assert.equal(v.split('\n').filter((l) => l.startsWith('the Performance section')).length, 1);
  });
});

test('validate: the Performance section, pm-bare', async (t) => {
  const v = validateBad(badPlan('pm-bare'));
  await t.test('validate: a PM item without covers:', () => {
    assert.match(v, /^PM01 names no entry point/m);
  });
  await t.test('validate: a PM item without scenarios:', () => {
    assert.match(v, /^PM01 names no spec scenario/m);
  });
});

test('validate: a rerun carrying a threshold', () => {
  assert.match(validateBad(badPlan('pm-rerun-with-threshold')), /^PM02 is a rerun and carries a 'threshold:' line/m);
});

test('validate: Performance after another section', () => {
  assert.match(validateBad(badPlan('pm-not-first')),
    /^the Performance section \(line [0-9]+\) sits under .Post-Implementation Steps. as section 2/m);
});

test('validate: the Performance section, pm-misplaced', async (t) => {
  const v = validateBad(badPlan('pm-misplaced'));
  await t.test('validate: a PM item in the red phase', () => {
    assert.match(v, /^PM01 sits under 'Red Phase \/ TDD System Test Red Phase'/m);
  });
  await t.test('validate: a PM item without a threshold', () => {
    assert.match(v, /^PM01 has no 'threshold:' line/m);
  });
});

test('validate: a placeholder threshold', () => {
  assert.match(validateBad(badPlan('pm-threshold-placeholder')), /^PM01 leaves "threshold:" empty at line/m);
});

// -- stub, stubs, tick refusing a stubbed class

test('stub: records the file relative to the root', () => {
  assert.match(out('stub', 'src/CreateWidgetUseCase.java'), /^recorded: src\/CreateWidgetUseCase.java$/m);
});

test('stub: the log gains a Stubs section with the marker', () => {
  assert.match(read(LOG), /^Marker: `stub-intent:`$/m);
});

test('stub: a path already recorded is reported', () => {
  assert.match(out('stub', 'src/CreateWidgetUseCase.java'), /^already recorded:/m);
});

test('stubs: exit 1 while the marker remains', () => {
  assert.equal(plan('stubs').code, 1);
});

test('stubs: names file:line', () => {
  assert.match(out('stubs'), /src\/CreateWidgetUseCase.java:3:/m);
});

test('tick: a green item whose class still carries the marker is refused', () => {
  assert.notEqual(plan('tick', 'GU01').code, 0);
});

test('tick: the refused item stays open', () => {
  assert.match(out('show', 'GU01'), /^- \[ \] GU01/m);
});

test('stubs: exit 0 once the marker is gone', () => {
  // The implementer removes the marker: the behaviour under test.
  edit(`${REPO}/src/CreateWidgetUseCase.java`,
    (text) => text.split('\n').filter((l) => !l.includes('stub-intent:')).join('\n'));
  const r = plan('stubs');
  assert.equal(r.code, 0, r.out);
});

test('tick: GU01 ticks once implemented', () => {
  const r = plan('tick', 'GU01');
  assert.equal(r.code, 0, r.err);
});

// -- suite

test('suite record: appends the run', () => {
  assert.match(out('suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1', '--verdict', 'green', 'src'),
    /^recorded: baseline · tree [0-9a-f]{12} · total 10 · skipped 1 · green$/m);
});

test('suite check: unchanged tree prints the figures', () => {
  assert.match(out('suite', 'check'), /^unchanged since baseline: total 10, skipped 1, green$/m);
});

test('suite check: exit 1 once the tree moved', () => {
  // A source edit after the record: the tree hash must move.
  appendFileSync(`${REPO}/src/WidgetUtilsTest.java`, '// moved\n');
  assert.equal(plan('suite', 'check').code, 1);
});

test('suite record: a verdict other than green/red is refused', () => {
  const r = plan('suite', 'record', '--stage', 'x', '--total', '1', '--skipped', '0', '--verdict', 'maybe', 'src');
  assert.notEqual(r.code, 0);
});

for (const [flag, value] of [
  ['--total', 'abc'], ['--total', '-1'], ['--total', '1.5'],
  ['--skipped', 'abc'], ['--skipped', '-1'], ['--skipped', '0.5'],
] as const) {
  test(`suite record: ${flag} ${value} is a usage error and records nothing`, () => {
    const figures = { '--total': '1', '--skipped': '0', [flag]: value };
    const before = read(LOG);
    const r = plan('suite', 'record', '--stage', 'x', '--total', figures['--total'], '--skipped', figures['--skipped'],
      '--verdict', 'green', 'src');
    assert.equal(r.code, 2, both(r));
    assert.equal(r.err, `${flag} takes a whole number`);
    assert.equal(read(LOG), before);
  });
}

// A copy of good/ whose log ends in a Suite Runs section holding `entry`, and the entry's line in the log.
function suiteLog(entry: string): { dir: string; line: number } {
  const dir = fixture('plan/good');
  const log = `${dir}/docs/1-add-widget/plan-log.md`;
  appendFileSync(log, `\n## Suite Runs\n\n${entry}\n`);
  repo(dir);
  return { dir, line: read(log).split('\n').indexOf(entry) + 1 };
}
const GOOD_RUN = '- baseline · tree 0123abcd · total 10 · skipped 1 · green · paths: src';

test('validate: a well-formed Suite Runs entry is no problem', () => {
  const { dir } = suiteLog(GOOD_RUN);
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /no problems$/m);
});

for (const [what, from, to, problem] of [
  ['a total that is no whole number', 'total 10', 'total abc',
    "the Suite Runs entry's total 'abc' is not a whole number"],
  ['a skipped that is no whole number', 'skipped 1', 'skipped -1',
    "the Suite Runs entry's skipped '-1' is not a whole number"],
  ['a verdict other than green or red', '· green ·', '· maybe ·',
    "the Suite Runs entry's verdict 'maybe' is neither green nor red"],
] as const) {
  test(`validate: a Suite Runs entry with ${what} is named with file and line`, () => {
    const { dir, line } = suiteLog(GOOD_RUN.replace(from, to));
    const r = sdlc(dir, 'plan', 'validate');
    assert.equal(r.code, 1, both(r));
    assert.match(r.out, new RegExp(`^docs/1-add-widget/plan-log\\.md:${line}: ${problem}$`, 'm'));
  });

  test(`suite check: a last entry with ${what} is named, exit 1, no total`, () => {
    // A real record on an unchanged tree, then the edit: only the bad figure stands between it and a match.
    const dir = fixture('plan/good');
    repo(dir);
    sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1', '--verdict', 'green',
      'src');
    const log = `${dir}/docs/1-add-widget/plan-log.md`;
    edit(log, (text) => text.replace(/^(- baseline · .*)$/m, (l) => l.replace(from, to)));
    const line = read(log).split('\n').findIndex((l) => l.startsWith('- baseline · ')) + 1;
    const r = sdlc(dir, 'plan', 'suite', 'check');
    assert.equal(r.code, 1, both(r));
    assert.equal(r.out, '');
    assert.equal(r.err, `docs/1-add-widget/plan-log.md:${line}: ${problem}`);
  });
}

test('validate: a Suite Runs entry in no known shape is named with file and line', () => {
  const { dir, line } = suiteLog('- baseline went fine');
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1, both(r));
  assert.match(r.out, new RegExp(`^docs/1-add-widget/plan-log\\.md:${line}: '- baseline went fine' is not a Suite `
    + 'Runs entry - suite record writes them', 'm'));
});

test('suite record and check: a module that is a repository of its own, under a folder that is none', () => {
  const root = twoRepos();
  const file = ['--file', 'docs/1-add-widget/plan.md'];
  const check = () => sdlc(root, 'plan', 'suite', 'check', ...file).code;
  const r = sdlc(root, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', 'a', ...file);
  assert.equal(r.code, 0, both(r));
  assert.equal(check(), 0);
  appendFileSync(`${root}/b/src/One.java`, '// a sibling module moved\n');
  assert.equal(check(), 0);
  appendFileSync(`${root}/a/src/One.java`, '// moved\n');
  assert.equal(check(), 1);
});

test('suite check: two modules on one log, each answered by its own last entry', async (t) => {
  const root = twoRepos();
  const file = ['--file', 'docs/1-add-widget/plan.md'];
  const record = (stage: string, total: string, path: string) => sdlc(root, 'plan', 'suite', 'record', '--stage', stage,
    '--total', total, '--skipped', '0', '--verdict', 'green', path, ...file);
  const check = () => sdlc(root, 'plan', 'suite', 'check', ...file);
  record('baseline', '10', 'a');
  record('baseline', '20', 'b');

  await t.test('both unchanged: exit 0, one line per path list, in the order recorded', () => {
    const r = check();
    assert.equal(r.code, 0, both(r));
    assert.deepEqual(r.out.split('\n'), [
      'unchanged since baseline: total 10, skipped 0, green · paths: a',
      'unchanged since baseline: total 20, skipped 0, green · paths: b',
    ]);
  });
  await t.test('the first module moved: exit 1, and the second is still answered', () => {
    appendFileSync(`${root}/a/src/One.java`, '// moved\n');
    const r = check();
    assert.equal(r.code, 1, both(r));
    assert.deepEqual(r.out.split('\n'), [
      'moved since baseline - run the suite · paths: a',
      'unchanged since baseline: total 20, skipped 0, green · paths: b',
    ]);
  });
  await t.test('recorded again, the first module is answered by its newer entry', () => {
    record('whole-plan', '11', 'a');
    const r = check();
    assert.equal(r.code, 0, both(r));
    assert.deepEqual(r.out.split('\n'), [
      'unchanged since baseline: total 20, skipped 0, green · paths: b',
      'unchanged since whole-plan: total 11, skipped 0, green · paths: a',
    ]);
  });
  await t.test('the second module moved: exit 1', () => {
    appendFileSync(`${root}/b/src/One.java`, '// moved\n');
    const r = check();
    assert.equal(r.code, 1, both(r));
    assert.match(r.out, /^moved since baseline - run the suite · paths: b$/m);
  });
});

test('suite check: a later run that shares a path stands for the earlier one', async (t) => {
  const record = (dir: string, stage: string, ...paths: string[]) => sdlc(dir, 'plan', 'suite', 'record',
    '--stage', stage, '--total', '10', '--skipped', '1', '--verdict', 'green', ...paths);

  await t.test('the same paths in another order', () => {
    const dir = fixture('plan/good');
    mkdirSync(`${dir}/test`);
    writeFileSync(`${dir}/test/One.java`, 'class One {}\n');
    repo(dir);
    record(dir, 'baseline', 'src', 'test');
    record(dir, 'whole-plan', 'test', 'src');
    const r = sdlc(dir, 'plan', 'suite', 'check');
    assert.equal(r.code, 0, both(r));
    assert.equal(r.out, 'unchanged since whole-plan: total 10, skipped 1, green');
  });
  await t.test('a path that holds the earlier one', () => {
    const dir = fixture('plan/good');
    repo(dir);
    record(dir, 'baseline', 'src');
    appendFileSync(`${dir}/src/WidgetUtilsTest.java`, '// moved\n');
    record(dir, 'whole-plan', '.');
    const r = sdlc(dir, 'plan', 'suite', 'check');
    assert.equal(r.code, 0, both(r));
    assert.equal(r.out, 'unchanged since whole-plan: total 10, skipped 1, green');
  });
});

test('suite check: an entry that does not read is passed over once every path list has a later one', () => {
  const dir = fixture('plan/good');
  repo(dir);
  const log = `${dir}/docs/1-add-widget/plan-log.md`;
  const record = () => sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', 'src');
  record();
  appendFileSync(log, '- baseline went fine\n');
  assert.equal(sdlc(dir, 'plan', 'suite', 'check').code, 1);
  record();
  const r = sdlc(dir, 'plan', 'suite', 'check');
  assert.equal(r.code, 0, both(r));
  assert.equal(r.out, 'unchanged since baseline: total 10, skipped 1, green');
});

test('suite record of the whole repository: the entry it writes and a tick are no move', () => {
  const dir = fixture('plan/good');
  repo(dir);
  const check = () => sdlc(dir, 'plan', 'suite', 'check').code;
  const r = sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', '.');
  assert.equal(r.code, 0, both(r));
  assert.equal(check(), 0);
  assert.equal(sdlc(dir, 'plan', 'tick', 'ST01').code, 0);
  assert.equal(check(), 0);
  appendFileSync(`${dir}/src/WidgetUtilsTest.java`, '// moved\n');
  assert.equal(check(), 1);
});

test('suite record: a path the repository ignores is refused, and nothing is recorded', () => {
  const dir = fixture('plan/good');
  writeFileSync(`${dir}/.gitignore`, 'build/\n');
  mkdirSync(`${dir}/build`);
  writeFileSync(`${dir}/build/out.txt`, 'x\n');
  repo(dir);
  const before = read(`${dir}/docs/1-add-widget/plan-log.md`);
  const r = sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', 'build');
  assert.equal(r.code, 2, both(r));
  assert.equal(r.err, 'git ignores build - its tree cannot be recorded');
  assert.equal(read(`${dir}/docs/1-add-widget/plan-log.md`), before);
});

test('suite record: a path holding a comma is refused, and nothing is recorded', () => {
  const dir = fixture('plan/good');
  mkdirSync(`${dir}/a,b`);
  writeFileSync(`${dir}/a,b/x.txt`, 'x\n');
  repo(dir);
  const before = read(`${dir}/docs/1-add-widget/plan-log.md`);
  const r = sdlc(dir, 'plan', 'suite', 'record', '--stage', 'baseline', '--total', '10', '--skipped', '1',
    '--verdict', 'green', 'a,b');
  assert.equal(r.code, 2, both(r));
  assert.equal(r.err, 'a path holding a comma cannot be recorded: a,b');
  assert.equal(read(`${dir}/docs/1-add-widget/plan-log.md`), before);
});

// -- task

test('task: open plans exit 1', () => {
  assert.equal(plan('task').code, 1);
});

test('task: names the directory and the count', () => {
  assert.match(out('task'), /plan.md +4\/23 +19 open/m);
});

test('task: a plan path reaches the same directory', () => {
  assert.equal(out('task', 'docs/1-add-widget/plan.md').split('\n')[0], 'docs/1-add-widget');
});

// -- acceptance

test('acceptance: an open red step exits 1', () => {
  assert.equal(plan('acceptance').code, 1);
});

test('acceptance: the open steps are named', () => {
  assert.match(out('acceptance'), /^\| AC01 +\| open +\| RU01 open · RS01 open \|$/m);
});

test('acceptance: a scenario no step names is missing', () => {
  // The fixture holds AC06 by a measurement note; the tests below take it away and write their own.
  edit(PLAN, (text) => text.replace('AC06 is a measurement; the conventions say performance is not measured.\n\n', ''));
  assert.match(out('acceptance'), /^\| AC06 +\| missing +\| no step names it/m);
});

test('acceptance: a ticked step whose class is not in the tree is absent', () => {
  plan('tick', 'RU01', 'RI01', 'RI02', 'RS01');
  assert.match(out('acceptance'), /^\| AC04 +\| absent +\| RI01 `WidgetRepositoryAdapterTest` not in the tree \|$/m);
});

test('acceptance: test classes in the tree', async (t) => {
  for (const c of ['CreateWidgetUseCaseTest', 'WidgetControllerTest', 'CreateWidgetTest']) {
    writeFileSync(`${REPO}/src/${c}.java`, `class ${c} {}\n`);
  }
  // A class whose file is named otherwise, as pytest and Go name theirs: found by its text.
  writeFileSync(`${REPO}/src/test_widget_repository_adapter.py`, 'class WidgetRepositoryAdapterTest:\n');
  const table = out('acceptance');
  await t.test('acceptance: a class in the tree is covered, with its file', () => {
    assert.match(table, /^\| AC01 +\| covered +\| RU01 `CreateWidgetUseCaseTest` \(src\/CreateWidgetUseCaseTest.java\)/m);
  });
  await t.test('acceptance: a class in a file named otherwise is found by its text', () => {
    assert.match(table,
      /^\| AC04 +\| covered +\| RI01 `WidgetRepositoryAdapterTest` \(src\/test_widget_repository_adapter.py\) \|$/m);
  });
  await t.test('acceptance: the table carries a header and a separator', () => {
    assert.match(table, /^\| ID +\| Verdict \| Evidence \|$/m);
  });
});

test('acceptance: a path-qualified class is found at that path', () => {
  mkdirSync(`${REPO}/src/test/java/integration/http`, { recursive: true });
  writeFileSync(`${REPO}/src/test/java/integration/http/WidgetControllerTest.java`, 'class WidgetControllerTest {}\n');
  sed(PLAN, /test: `WidgetControllerTest`/, 'test: `integration/http/WidgetControllerTest`');
  assert.match(out('acceptance'),
    /RI02 `integration\/http\/WidgetControllerTest` \(src\/test\/java\/integration\/http\/WidgetControllerTest.java\)/m);
});

test('acceptance: an ignored file is not a hit', () => {
  writeFileSync(`${REPO}/.gitignore`, 'build/\n');
  mkdirSync(`${REPO}/build`);
  writeFileSync(`${REPO}/build/WidgetRepositoryAdapterTest.java`, 'class WidgetRepositoryAdapterTest {}\n');
  assert.match(out('acceptance'), /src\/test_widget_repository_adapter.py/m);
});

// -- tests

test('tests: a ticked red step prints its class and file', () => {
  assert.match(out('tests'), /^RU01 +CreateWidgetUseCaseTest {3}src\/CreateWidgetUseCaseTest.java$/m);
});

test('tests: a system step names its class by the first backticked name', () => {
  assert.match(out('tests'), /^RS01 +CreateWidgetTest {3}src\/CreateWidgetTest.java$/m);
});

test('tests: an open red step is listed as open, without its class', () => {
  const text = out('tests');
  assert.match(text, /^ {2}\(open\) RU02$/m);
  assert.doesNotMatch(text, /WidgetAssemblerTest/);
});

test('tests: no green step is listed', () => {
  assert.doesNotMatch(out('tests'), /^G/m);
});

test('tests: --section narrows it', () => {
  const text = out('tests', '--section', 'system');
  assert.match(text, /^RS01 /m);
  assert.doesNotMatch(text, /RU01|RI01/);
});

test('tests: a class with no file says so', () => {
  rmSync(`${REPO}/src/CreateWidgetTest.java`);
  assert.match(out('tests'), /^RS01 +CreateWidgetTest {3}\(not in the tree\)$/m);
  writeFileSync(`${REPO}/src/CreateWidgetTest.java`, 'class CreateWidgetTest {}\n');
});

test('tests: --group is refused', () => {
  const r = plan('tests', '--group', 'green');
  assert.equal(r.code, 2);
  assert.match(r.err, /narrow it with --section/);
});

test('tests: a section holding no red step says so', () => {
  assert.equal(out('tests', '--section', 'nothing-is-named-so').trim(), 'no red step is in scope');
});

test('acceptance: one missing scenario still exits 1', () => {
  assert.equal(plan('acceptance').code, 1);
});

test('acceptance: coverage notes', async (t) => {
  edit(PLAN, (text) => insertAfter(text, /^### Red Phase/, [
    '',
    'An earlier coverage note ends here. AC06 is the existing performance rule, held by',
    '`WidgetPerformanceTest`, whose result is recorded outside the suite.',
    '',
    'AC03 is a measurement; the conventions say performance is',
    'not measured.',
  ]));
  await t.test('acceptance: a wrapped coverage sentence holds a scenario', () => {
    assert.match(out('acceptance'),
      /^\| AC06 +\| held +\| AC06 is the existing performance rule, held by `WidgetPerformanceTest`/m);
  });
  await t.test('acceptance: a wrapped measurement note is evidence for its subject', () => {
    assert.match(out('acceptance'),
      /^\| AC03 +\| covered +\| .*AC03 is a measurement; the conventions say performance is not measured/m);
  });
  await t.test('acceptance: every scenario covered or held exits 0', () => {
    const r = plan('acceptance');
    assert.equal(r.code, 0, r.out);
  });
  await t.test('acceptance: successful closing message describes covered or held scenarios', () => {
    assert.equal(out('acceptance').trimEnd().split('\n').at(-1), 'every scenario is covered or held');
  });
});

test('acceptance: a note on its subject', async (t) => {
  edit(PLAN, (text) => insertAfter(text, /^### Red Phase/,
    ['', '> AC03 is held by the tests written for AC05 in WidgetUtilsTest']));
  const table = out('acceptance');
  await t.test('acceptance: a note holds its subject', () => {
    assert.match(table, /^\| AC03 +\| covered +\| RI02 .* · AC03 is held by/m);
  });
  await t.test('acceptance: a note does not hold a scenario it merely mentions', () => {
    assert.doesNotMatch(table, /^\| AC05 .*AC03 is held by/m);
  });
});

test('acceptance: a step naming a scenario the spec lacks is reported', () => {
  sed(PLAN, /scenarios: AC01, AC03$/, 'scenarios: AC01, AC03, AC99');
  assert.match(out('acceptance'), /RS01 names AC99, which the spec does not carry/m);
});

test('acceptance: an unknown scenario exits 1', () => {
  assert.equal(plan('acceptance').code, 1);
});

test('acceptance: no spec is refused', () => {
  rmSync(`${TASK}/spec.md`);
  assert.match(both(plan('acceptance')), /no spec.md in docs\/1-add-widget/m);
});

// -- usage

test('an unknown command exits 2', () => {
  assert.equal(plan('frobnicate').code, 2);
});

test('two plans in flight: status without --file is refused', () => {
  cpSync(`${TESTS}/fixtures/plan/bad/two-plans-in-flight`, REPO, { recursive: true });
  assert.notEqual(plan('status').code, 0);
});

test('two plans in flight: both are listed', () => {
  assert.match(both(plan('status')), /docs\/2-other\/plan.md/m);
});

// -- paths written with backslashes, as PowerShell and Copilot on Windows write them

/** The plan script run on a fresh copy of good, made a repository. */
function freshPlan(...args: string[]) {
  const dir = fixture('plan/good');
  repo(dir);
  return sdlc(dir, 'plan', ...args);
}

test('acceptance: a package-qualified class is looked for by its simple name, not by its package', () => {
  const dir = fixture('plan/good');
  mkdirSync(`${dir}/src/test/java/com/acme`, { recursive: true });
  writeFileSync(`${dir}/src/Other.java`, 'package com.acme;\nclass Other {}\n');
  sed(`${dir}/docs/1-add-widget/plan.md`, /test: `WidgetControllerTest`/, 'test: `com.acme.WidgetControllerTest`');
  repo(dir);
  sdlc(dir, 'plan', 'tick', 'RI02');
  assert.match(sdlc(dir, 'plan', 'acceptance').out, /RI02 `com\.acme\.WidgetControllerTest` not in the tree/);
  writeFileSync(`${dir}/src/test/java/com/acme/WidgetControllerTest.java`, 'package com.acme;\nclass WidgetControllerTest {}\n');
  assert.match(sdlc(dir, 'plan', 'acceptance').out,
    /RI02 `com\.acme\.WidgetControllerTest` \(src\/test\/java\/com\/acme\/WidgetControllerTest\.java\)/);
});

test('acceptance: a class in a file whose path is not ASCII is found', () => {
  const dir = fixture('plan/good');
  mkdirSync(`${dir}/src/größe`, { recursive: true });
  writeFileSync(`${dir}/src/größe/WidgetControllerTest.java`, 'class WidgetControllerTest {}\n');
  repo(dir);
  sdlc(dir, 'plan', 'tick', 'RI02');
  assert.match(sdlc(dir, 'plan', 'acceptance').out, /RI02 `WidgetControllerTest` \(src\/größe\/WidgetControllerTest\.java\)/);
});

test('validate takes a --file written with backslashes', () => {
  const r = freshPlan('validate', '--file', String.raw`docs\1-add-widget\plan.md`);
  assert.equal(r.code, 0, both(r));
});

test('validate takes a bare plan path written with backslashes', () => {
  const r = freshPlan('validate', String.raw`docs\1-add-widget\plan.md`);
  assert.equal(r.code, 0, both(r));
});

test('snapshot take: a bare plan path written with backslashes is the plan, not a path to hash', () => {
  const r = freshPlan('snapshot', 'take', 'start', 'src', String.raw`docs\1-add-widget\plan.md`);
  assert.equal(r.code, 0, both(r));
  assert.match(r.out, /^taken: start · tree [0-9a-f]{12} · paths: src$/);
});

// -- a repository reached under another spelling than the one git prints

/** A fresh copy of good, made a repository, and a link to it: a junction on Windows, a symbolic link elsewhere. */
function linkedPlan(): { dir: string; link: string } {
  const dir = fixture('plan/good');
  repo(dir);
  const link = `${tempDir()}/link`;
  symlinkSync(dir, link, 'junction');
  return { dir, link };
}

test('stub records a file when the command runs in a link to the repository', () => {
  const r = runIn(linkedPlan().link, 'plan', 'stub', 'src/CreateWidgetUseCase.java');
  assert.equal(r.out, 'recorded: src/CreateWidgetUseCase.java', both(r));
});

test('task finds the task of a plan when the command runs in a link to the repository', () => {
  const r = runIn(linkedPlan().link, 'plan', 'task', 'docs/1-add-widget/plan.md');
  assert.match(r.out, /^docs\/1-add-widget$/m, both(r));
});

test('stub records a file when the working directory spells the drive in lower case', {
  skip: process.platform !== 'win32',
}, () => {
  const { dir } = linkedPlan();
  const r = runIn(dir.slice(0, 1).toLowerCase() + dir.slice(1),'plan', 'stub', 'src/CreateWidgetUseCase.java');
  assert.equal(r.out, 'recorded: src/CreateWidgetUseCase.java', both(r));
});

test('validate takes a --log written with backslashes', () => {
  const r = freshPlan('validate', '--log', String.raw`docs\1-add-widget\plan-log.md`);
  assert.equal(r.code, 0, both(r));
});

// -- tick: a batch's reports, one per ID given, in the order given

test('tick: an ID given twice is ticked once, then reported as already ticked', () => {
  const dir = fixture('plan/good');
  repo(dir);
  const r = sdlc(dir, 'plan', 'tick', 'ST03', 'ST03', 'GU03');
  assert.equal(r.code, 0, both(r));
  assert.deepEqual(r.out.split('\n').map((l) => l.slice(0, 12)), ['- [x] ST03 ·', 'already tick', '- [x] GU03 ·']);
  assert.equal(r.out.split('\n')[1], 'already ticked: ST03');
});

test('tick: ticked and open IDs mixed are each reported in the order given', () => {
  const dir = fixture('plan/good');
  repo(dir);
  sdlc(dir, 'plan', 'tick', 'ST03');
  const r = sdlc(dir, 'plan', 'tick', 'ST03', 'ST04', 'ST03');
  assert.equal(r.code, 0, both(r));
  assert.deepEqual(r.out.split('\n').map((l) => l.slice(0, 20)),
    ['already ticked: ST03', '- [x] ST04 · Add mig', 'already ticked: ST03']);
});

test('tick: an unknown ID among known ones fails on it and ticks none', () => {
  const dir = fixture('plan/good');
  repo(dir);
  const r = sdlc(dir, 'plan', 'tick', 'ST05', 'ZZ99', 'ST06');
  assert.equal(r.code, 1, both(r));
  assert.equal(r.all, 'no item ZZ99 in docs/1-add-widget/plan.md');
  assert.match(sdlc(dir, 'plan', 'show', 'ST05', 'ST06').out, /^- \[ \] ST05[^]*^- \[ \] ST06/m);
});

test('tick: a stubbed green target refuses the whole batch, open items included', () => {
  const dir = fixture('plan/good');
  repo(dir);
  sdlc(dir, 'plan', 'stub', 'src/CreateWidgetUseCase.java');
  const r = sdlc(dir, 'plan', 'tick', 'ST06', 'GU01', 'GU02');
  assert.equal(r.code, 1, both(r));
  assert.equal(r.out, '');
  assert.deepEqual(r.err.split('\n'), [
    'GU01: `CreateWidgetUseCase` still carries the stub marker:',
    '  src/CreateWidgetUseCase.java:3:        // stub-intent: validates, assembles and persists a widget',
    'nothing ticked - implement the stub or remove its marker first',
  ]);
  assert.match(sdlc(dir, 'plan', 'show', 'ST06').out, /^- \[ \] ST06/m);
});
