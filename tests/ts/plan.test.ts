// The plan format: the parser on its own, then the commands on a copy of tests/fixtures/plan/good.
// tests/ts/cases/plan.test.ts covers the same commands, suite and acceptance included.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fenceProblem, placeholderProblem, planProblems } from '../../plugin/scripts/src/formats/plan-checks.ts';
import { parsePlan } from '../../plugin/scripts/src/formats/plan-parse.ts';
import { nextLines } from '../../plugin/scripts/src/formats/plan-report.ts';
import { coverageNotes } from '../../plugin/scripts/src/formats/plan-scenarios.ts';
import { specProblems, updateProblems } from '../../plugin/scripts/src/formats/plan-tree-checks.ts';
import { fixture, sdlc } from './helpers.ts';
import { edit, repo } from './support/repo.ts';

const PLAN = 'docs/1-add-widget/plan.md';
const LOG = 'docs/1-add-widget/plan-log.md';

function parse(text: string) {
  return parsePlan({ name: 'plan.md', lines: text.split('\n') }, null);
}

function problems(text: string): string[] {
  return planProblems(parse(text));
}

/** A step map holding the given lines under one group heading each. */
function stepMap(groups: Record<string, string[]>): string {
  const body = Object.entries(groups).flatMap(([g, lines]) => [`### ${g}`, '', ...lines, '']);
  return ['## Step-by-Step Implementation Map (To-Do List)', '', ...body].join('\n');
}

test('an item runs to its last non-blank line before the next item or heading, prose included', () => {
  const p = parse([
    '- [ ] ST01 · Add the path',
    '  - writes: `api.yaml`',
    '',
    'A note under the item.',
    '',
    '- [x] ST02 · Add the schema',
    '### Next',
  ].join('\n'));
  assert.deepEqual([p.byId.get('ST01')!.start, p.byId.get('ST01')!.end], [1, 4]);
  assert.equal(p.byId.get('ST02')!.done, true);
  assert.equal(p.byId.get('ST02')!.end, 6);
});

test('a wrapped header is joined, and only the header is read for after:', () => {
  const p = parse([
    '- [ ] GI02 · `WidgetController` · test: `WidgetControllerTest` ·',
    '  after: GU03',
    '    - given: GU09 is mentioned here',
  ].join('\n'));
  const item = p.byId.get('GI02')!;
  assert.equal(item.header, '`WidgetController` · test: `WidgetControllerTest` · after: GU03');
  assert.deepEqual(item.deps, ['GU03']);
});

test('a fenced block indented under an item belongs to it; its bullets are not items', () => {
  const p = parse(['- [ ] ST01 · a', '  ```', '- [ ] ST09 · inside', '  ```', '```', '- [ ] ST08 · outside', '```'].join('\n'));
  assert.deepEqual(p.items.map((i) => i.id), ['ST01']);
  assert.equal(p.byId.get('ST01')!.end, 4);
});

test('a fence that never closes is reported', () => {
  assert.deepEqual(parse('- [ ] ST01 · a\n````\n- [ ] ST02 · b\n```').unclosed.map(fenceProblem),
    ['plan.md:2: a fenced block opened here never closes']);
});

test('a CRLF plan, once cleaned, reads like an LF one', () => {
  const lines = '- [ ] RU01 · x\r\n    - then: —\r\n'.split('\n').map((l) => l.replace(/\r$/, ''));
  assert.deepEqual(parsePlan({ name: 'plan.md', lines }, null).placeholders.map(placeholderProblem),
    ['RU01 leaves "then:" empty at line 2']);
});

test('a red step pairs with a green step on its layer, target and test class', () => {
  const text = stepMap({
    'Red Phase': ['#### TDD Unit Red Phase', '- [ ] RU01 · `A` · test: `ATest` · covers: `a()`'],
    'Green Phase': ['#### TDD Unit Green Phase', '- [ ] GU01 · `B` · test: `ATest`'],
  });
  const found = problems(text);
  assert.ok(found.includes('RU01 has no green step with the same target and test class'));
  assert.ok(found.includes('GU01 has no red step with the same target and test class'));
  const paired = problems(text.replace('`B`', '`A`'));
  assert.ok(!paired.some((l) => l.includes('has no')), paired.join('\n'));
});

test('a green step waits only on green steps', () => {
  const found = problems(stepMap({ 'Green Phase': ['#### TDD Unit Green Phase', '- [ ] GU01 · `A` · after: RU01'] }));
  assert.ok(found.includes("GU01's after: names RU01 - a green step waits only on green steps"));
});

test('a cycle is drawn as the plan reads it', () => {
  const found = problems(stepMap({ Stabilization: ['- [ ] ST01 · a · after: ST02', '- [ ] ST02 · b · after: ST01'] }));
  assert.ok(found.includes('circular dependencies:\n  ST01 after ST02 after ST01'), found.join('\n'));
});

test('next offers the earliest group with open work, longest remaining chain first', () => {
  const p = parse(stepMap({
    Stabilization: ['- [ ] ST01 · leaf', '- [ ] ST02 · head', '- [ ] ST03 · middle · after: ST02', '- [ ] ST04 · tail · after: ST03'],
    'Red Phase': ['- [ ] RU01 · later'],
  }));
  assert.deepEqual(nextLines(p, { group: '', sections: [] }, true), [
    'group: Stabilization',
    'ST02   head',
    'ST01   leaf',
    '  (chain) ST03   after ST02  middle · after: ST02',
    '  (chain) ST04   after ST03  tail · after: ST03',
  ]);
});

test('next chains an item only through its own section', () => {
  const p = parse(stepMap({
    'Green Phase': [
      '#### TDD Unit Green Phase', '- [ ] GU01 · a', '- [ ] GU02 · b · after: GU01',
      '#### TDD Integration Green Phase', '- [ ] GI01 · c · after: GU01', '- [ ] GI02 · d · after: GI01',
      '- [ ] GI03 · e', '- [ ] GI04 · f · after: GI03, GU01',
    ],
  }));
  assert.deepEqual(nextLines(p, { group: 'green', sections: [] }, true), [
    'group: Green Phase',
    'GU01   a',
    'GI03   e',
    '  (chain) GU02   after GU01  b · after: GU01',
    '  (waiting) GI01   after GU01',
    '  (waiting) GI02   after GI01',
    '  (waiting) GI04   after GI03, GU01',
  ]);
});

test('next scoped to a group or section offers only that part', () => {
  const p = parse(stepMap({
    Stabilization: ['- [ ] ST01 · s'],
    'Green Phase': ['#### TDD Unit Green Phase', '- [ ] GU01 · u', '#### TDD System Test Green Phase', '- [ ] GS01 · s'],
  }));
  assert.deepEqual(nextLines(p, { group: 'green', sections: [] }, false), ['group: Green Phase', 'GU01   u', 'GS01   s']);
  assert.deepEqual(nextLines(p, { group: 'green', sections: ['unit'] }, false), ['group: Green Phase', 'GU01   u']);
});

// A plan whose open items sit under no group used to answer "every item in scope is ticked": the completion signal.
test('next on open items outside any group offers them', () => {
  assert.deepEqual(nextLines(parse('- [ ] ST01 · a'), { group: '', sections: [] }, false),
    ['group: (ungrouped)', 'ST01   a']);
});

test('an ambiguous or unmatched --group is refused with exit 2', () => {
  const dir = fixture('plan/good');
  assert.equal(sdlc(dir, 'plan', 'next', '--group', 'phase').code, 2);
  assert.match(sdlc(dir, 'plan', 'next', '--group', 'phase').err, /'phase' matches 2 groups - narrow it: Red Phase, Green Phase/);
  assert.match(sdlc(dir, 'plan', 'next', '--group', 'nowhere').err, /no group matching 'nowhere' in this plan/);
});

// A flag with no value used to loop forever: bash's `shift 2` fails without shifting.
test('a flag with no value is refused', () => {
  const r = sdlc(fixture('plan/good'), 'plan', 'status', '--file');
  assert.equal(r.code, 2);
  assert.match(r.err, /--file needs a value/);
});

test('the example plan validates', () => {
  const r = sdlc(fixture('plan/good'), 'plan', 'validate');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /23 items, 2 run-log entries, no problems$/);
});

test('validate reports an update: bullet naming a method nowhere in the tree, but not a ticked one', () => {
  const dir = fixture('plan/good');
  const plan = readFileSync(`${dir}/${PLAN}`, 'utf8').replace('whenGadgetIsMapped_thenResponseCarriesItsFields', 'nowhere');
  writeFileSync(`${dir}/${PLAN}`, plan);
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, /RU03 names 'nowhere\(\)' in an update: bullet, which exists nowhere in the repository/);
  sdlc(dir, 'plan', 'tick', 'RU03');
  assert.equal(sdlc(dir, 'plan', 'validate').code, 0);
});

test('validate names the open decision of a spec that is not settled', () => {
  const dir = fixture('plan/good');
  const spec = `${dir}/docs/1-add-widget/spec.md`;
  writeFileSync(spec, readFileSync(spec, 'utf8').replace('Basis: decided', 'Basis: must-decide'));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, /the spec is not settled - plan only a task whose decisions all have a basis:\n {2}DN01\t/);
});

const AC06_NOTE = 'AC06 is a measurement; the conventions say performance is not measured.';

const MISSING = (ac: string) => `${ac} is named by no step and held by no coverage note in the task's plans`;

test('validate reports a spec scenario no step names and no coverage note holds', () => {
  const dir = fixture('plan/good');
  edit(`${dir}/${PLAN}`, (text) => text.replace(AC06_NOTE, ''));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, new RegExp(`^${MISSING('AC06')}$`, 'm'));
});

test('validate reports a step naming a scenario the spec does not carry', () => {
  const dir = fixture('plan/good');
  edit(`${dir}/${PLAN}`, (text) => text.replace(/scenarios: AC01, AC03$/m, 'scenarios: AC01, AC03, AC99'));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, /^RS01 names AC99, which the spec does not carry$/m);
});

test('validate reports a coverage note naming a scenario the spec does not carry', () => {
  const dir = fixture('plan/good');
  edit(`${dir}/${PLAN}`, (text) => text.replace(AC06_NOTE, 'AC06 and AC77 are held by `ListWidgetsPerfTest`.'));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, /^a coverage note names AC77, which the spec does not carry$/m);
  assert.doesNotMatch(r.out, /AC06 is named by no step/);
});

test('validate counts a scenario another plan of the task names or holds', async (t) => {
  const dir = fixture('plan/good');
  const task = `${dir}/docs/1-add-widget`;
  mkdirSync(`${task}/module-a`);
  for (const f of ['plan.md', 'plan-log.md']) renameSync(`${task}/${f}`, `${task}/module-a/${f}`);
  const modulePlan = 'docs/1-add-widget/module-a/plan.md';
  edit(`${dir}/${modulePlan}`, (text) => text
    .replace('](spec.md)', '](../spec.md)')
    .replace(AC06_NOTE, '')
    .replace(/ · scenarios: AC01, AC02$/m, '')
    .replace(/scenarios: AC02, AC03$/m, 'scenarios: AC03'));
  await t.test('alone, the module plan leaves them missing', () => {
    const out = sdlc(dir, 'plan', 'validate', '--file', modulePlan).out;
    assert.match(out, new RegExp(`^${MISSING('AC02')}$`, 'm'));
    assert.match(out, new RegExp(`^${MISSING('AC06')}$`, 'm'));
  });
  await t.test('with the shared plan naming and holding them, it passes', () => {
    mkdirSync(`${task}/shared`);
    writeFileSync(`${task}/shared/plan.md`, [
      '# Plan: the seam', '', '### Red Phase', '',
      'AC06 is held by ST01 of this plan.', '',
      '- [ ] RU01 · `Seam` · test: `SeamTest` · covers: `cross()` · scenarios: AC01, AC02', '',
    ].join('\n'));
    const r = sdlc(dir, 'plan', 'validate', '--file', modulePlan);
    assert.equal(r.code, 0, r.out);
  });
});

test('validate counts the plan it checks, however deep it sits', () => {
  const dir = fixture('plan/good');
  const task = `${dir}/docs/1-add-widget`;
  mkdirSync(`${task}/a/b`, { recursive: true });
  for (const f of ['plan.md', 'plan-log.md']) renameSync(`${task}/${f}`, `${task}/a/b/${f}`);
  const deep = 'docs/1-add-widget/a/b/plan.md';
  edit(`${dir}/${deep}`, (text) => text.replace('](spec.md)', '](../../spec.md)'));
  const r = sdlc(dir, 'plan', 'validate', '--file', deep);
  assert.equal(r.code, 0, r.out);
});

test('validate reads the scenarios under a heading with spaces after it', () => {
  const dir = fixture('plan/good');
  edit(`${dir}/docs/1-add-widget/spec.md`, (text) => text.replace('## Acceptance Scenarios', '## Acceptance Scenarios  '));
  edit(`${dir}/${PLAN}`, (text) => text.replace(AC06_NOTE, ''));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 1);
  assert.match(r.out, new RegExp(`^${MISSING('AC06')}$`, 'm'));
});

test('validate checks no scenario where the spec numbers none', () => {
  const dir = fixture('plan/good');
  edit(`${dir}/docs/1-add-widget/spec.md`, (text) => text.replace('## Acceptance Scenarios', '## Examples'));
  edit(`${dir}/${PLAN}`, (text) => text.replace(AC06_NOTE, ''));
  const r = sdlc(dir, 'plan', 'validate');
  assert.equal(r.code, 0, r.out);
});

/** The plan fixture as a command sees it: its lines, its parse, and an Io rooted at the copy. */
function planInTree(dir: string) {
  const io = { cwd: dir, repoRoot: dir, out: () => {}, err: () => {} };
  const lines = readFileSync(`${dir}/${PLAN}`, 'utf8').split('\n');
  return { io, lines, plan: parsePlan({ name: `${dir}/${PLAN}`, lines }, null) };
}

test('specProblems: a settled spec, a missing one, an unsettled one', () => {
  const dir = fixture('plan/good');
  const { io, lines } = planInTree(dir);
  assert.deepEqual(specProblems(io, `${dir}/${PLAN}`, lines), []);
  const spec = `${dir}/docs/1-add-widget/spec.md`;
  writeFileSync(spec, readFileSync(spec, 'utf8').replace('Basis: decided', 'Basis: must-decide'));
  const open = specProblems(io, `${dir}/${PLAN}`, lines);
  assert.equal(open[0], 'the spec is not settled - plan only a task whose decisions all have a basis:');
  assert.match(open[1] ?? '', /^ {2}DN01\t/);
  const elsewhere = lines.map((l) => l.replace(/^(\*\*Spec:\*\*.*)\(spec\.md\)/, '$1(gone.md)'));
  assert.deepEqual(specProblems(io, `${dir}/${PLAN}`, elsewhere),
    ['**Spec:** links gone.md, which does not exist beside the plan']);
});

test('updateProblems: an open update: bullet naming a method nowhere in the tree', () => {
  const dir = fixture('plan/good');
  const before = planInTree(dir);
  assert.deepEqual(updateProblems(before.io, before.plan), []);
  const plan = readFileSync(`${dir}/${PLAN}`, 'utf8').replace('whenGadgetIsMapped_thenResponseCarriesItsFields', 'nowhere');
  writeFileSync(`${dir}/${PLAN}`, plan);
  const { io, plan: parsed } = planInTree(dir);
  assert.deepEqual(updateProblems(io, parsed),
    ["RU03 names 'nowhere()' in an update: bullet, which exists nowhere in the repository"]);
});

test('validate reports a run-log entry that names no item, and says how to write it', () => {
  const dir = fixture('plan/good');
  writeFileSync(`${dir}/${LOG}`, readFileSync(`${dir}/${LOG}`, 'utf8').replace('**RL02 (RU03):**', '**RL02:**'));
  assert.match(sdlc(dir, 'plan', 'validate').out, /RL02 names no item - write it as \*\*RL02 \(<item ID>\):\*\*/);
});

test('tick ticks a batch whole or not at all, and prints each ticked line', () => {
  const dir = fixture('plan/good');
  assert.equal(sdlc(dir, 'plan', 'tick', 'ST01', 'ZZ99').code, 1);
  assert.match(readFileSync(`${dir}/${PLAN}`, 'utf8'), /^- \[ \] ST01/m);
  const r = sdlc(dir, 'plan', 'tick', 'ST01', 'ST01');
  assert.equal(r.out.split('\n')[1], 'already ticked: ST01');
  assert.match(r.out, /^- \[x\] ST01 · Add `POST \/widgets`/);
});

test('tick keeps a CRLF plan CRLF', () => {
  const dir = fixture('plan/good');
  writeFileSync(`${dir}/${PLAN}`, readFileSync(`${dir}/${PLAN}`, 'utf8').replace(/\n/g, '\r\n'));
  const r = sdlc(dir, 'plan', 'tick', 'GU03');
  assert.equal(r.out, '- [x] GU03 · `WidgetUtils` · test: `WidgetUtilsTest`');
  assert.match(readFileSync(`${dir}/${PLAN}`, 'utf8'), /^- \[x\] GU03 [^\n]*\r$/m);
});

test('block on a CRLF log writes every line CRLF, the added ones too', () => {
  const dir = fixture('plan/good');
  writeFileSync(`${dir}/${LOG}`, readFileSync(`${dir}/${LOG}`, 'utf8').replace(/\n/g, '\r\n'));
  assert.equal(sdlc(dir, 'plan', 'block', 'RI01', 'see docs/notes.md').code, 0);
  const text = readFileSync(`${dir}/${LOG}`, 'utf8');
  assert.match(text, /RL03 \(RI01\)/);
  assert.ok(text.includes('\r\n'), 'the log holds CRLF lines');
  assert.equal(text.split('\r\n').some((line) => line.includes('\n')), false);
});

test('tick and block on a CRLF fix write every line CRLF', () => {
  const dir = fixture('fix/good');
  const files = ['docs/3-double-charge/fix.md', 'docs/3-double-charge/fix-log.md'];
  for (const f of files) writeFileSync(`${dir}/${f}`, readFileSync(`${dir}/${f}`, 'utf8').replace(/\n/g, '\r\n'));
  const open = sdlc(dir, 'fix', 'status').out.split('\n').find((l) => /^ {2}open: /.test(l));
  const [first, second] = (open ?? '').replace(/^ {2}open: /, '').split(' ');
  assert.ok(first !== undefined && second !== undefined, 'status lists two open steps');
  assert.equal(sdlc(dir, 'fix', 'block', second, 'see docs/notes.md').code, 0);
  assert.equal(sdlc(dir, 'fix', 'tick', first).code, 0);
  for (const f of files) {
    const text = readFileSync(`${dir}/${f}`, 'utf8');
    assert.ok(text.includes('\r\n'), `${f} holds CRLF lines`);
    assert.equal(text.split('\r\n').some((line) => line.includes('\n')), false, f);
  }
});

test('block numbers its entry after the log\'s last one', () => {
  const dir = fixture('plan/good');
  const r = sdlc(dir, 'plan', 'block', 'RI01', 'see docs/notes.md');
  assert.equal(r.out, `RI01 left open; recorded as RL03 in ${LOG}`);
  assert.match(readFileSync(`${dir}/${LOG}`, 'utf8'), /^- \*\*RL03 \(RI01\):\*\* see docs\/notes.md\n {2}- Resolved:$/m);
});

/** The plan log with its Run Log heading replaced and its entries dropped. */
function logUnder(dir: string, heading: string): void {
  const text = readFileSync(`${dir}/${LOG}`, 'utf8');
  writeFileSync(`${dir}/${LOG}`, `${text.slice(0, text.indexOf('## Run Log'))}${heading}\n\nA note.\n`);
}

test('block on a log whose only heading is "## Run Log Notes" appends a real Run Log', () => {
  const dir = fixture('plan/good');
  logUnder(dir, '## Run Log Notes');
  assert.equal(sdlc(dir, 'plan', 'block', 'RI01', 'see docs/notes.md').code, 0);
  assert.match(readFileSync(`${dir}/${LOG}`, 'utf8'),
    /## Run Log Notes\n\nA note.\n\n## Run Log\n\n- \*\*RL01 \(RI01\):\*\* see docs\/notes.md\n {2}- Resolved:\n$/);
  const v = sdlc(dir, 'plan', 'validate', '--file', PLAN);
  assert.doesNotMatch(v.out, /RL01/);
});

for (const heading of ['## Run Log', '## Run Log  \t']) {
  test(`"${heading.replace('\t', '\\t')}" heads the run log of a plan`, () => {
    const dir = fixture('plan/good');
    logUnder(dir, heading);
    assert.equal(sdlc(dir, 'plan', 'block', 'RI01', 'see docs/notes.md').code, 0);
    const text = readFileSync(`${dir}/${LOG}`, 'utf8');
    assert.equal(text.match(/^## Run Log/gm)?.length, 1);
    assert.match(text, /A note.\n\n- \*\*RL01 \(RI01\):\*\* see docs\/notes.md\n {2}- Resolved:\n$/);
    assert.doesNotMatch(sdlc(dir, 'plan', 'validate', '--file', PLAN).out, /RL01/);
  });
}

test('stub records a file once, and tick refuses a green item while its stub keeps the marker', () => {
  const dir = fixture('plan/good');
  assert.equal(sdlc(dir, 'plan', 'stub', 'src/CreateWidgetUseCase.java').out, 'recorded: src/CreateWidgetUseCase.java');
  assert.match(sdlc(dir, 'plan', 'stub', 'src/CreateWidgetUseCase.java').out, /^already recorded:/);
  assert.match(readFileSync(`${dir}/${LOG}`, 'utf8'), /## Stubs\n\nMarker: `stub-intent:`\n\n- `src\/CreateWidgetUseCase.java`\n$/);
  assert.equal(sdlc(dir, 'plan', 'stubs').code, 1);
  const refused = sdlc(dir, 'plan', 'tick', 'GU02', 'GU01');
  assert.equal(refused.code, 1);
  assert.match(refused.err, /GU01: `CreateWidgetUseCase` still carries the stub marker:\n {2}src\/CreateWidgetUseCase.java:3:/);
  assert.match(readFileSync(`${dir}/${PLAN}`, 'utf8'), /^- \[ \] GU02/m);
  const source = `${dir}/src/CreateWidgetUseCase.java`;
  writeFileSync(source, readFileSync(source, 'utf8').replace(/.*stub-intent:.*\n/, ''));
  assert.equal(sdlc(dir, 'plan', 'stubs').code, 0);
  assert.equal(sdlc(dir, 'plan', 'tick', 'GU01').code, 0);
});

test('stub takes a plan path as the plan, not as a stub', () => {
  const dir = fixture('plan/good');
  const r = sdlc(dir, 'plan', 'stub', '--marker', 'stub-intent:', 'src/CreateWidgetUseCase.java', PLAN);
  assert.equal(r.out, 'recorded: src/CreateWidgetUseCase.java');
  assert.match(readFileSync(`${dir}/${LOG}`, 'utf8'), /## Stubs\n\nMarker: `stub-intent:`\n\n- `src\/CreateWidgetUseCase.java`\n$/);
});

test('task counts every plan of the task', () => {
  const r = sdlc(fixture('plan/good'), 'plan', 'task');
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.split('\n'), ['docs/1-add-widget', '  plan.md                              0/23   23 open', '1 of 1 plans still open']);
});

test('a coverage note holds only the scenarios its sentence starts with', () => {
  assert.deepEqual(coverageNotes(['Earlier text. AC06 and AC07 are held by', '`PerfTest`. The rule for AC03 is held by nothing.']), [
    { id: 'AC06', text: 'AC06 and AC07 are held by `PerfTest`' },
    { id: 'AC07', text: 'AC06 and AC07 are held by `PerfTest`' },
  ]);
});

test('a coverage note holds the last scenario after a comma before "and"', () => {
  const text = 'AC09, AC10, and AC22 are held by ST05.';
  assert.deepEqual(coverageNotes([text]), ['AC09', 'AC10', 'AC22'].map((id) => ({ id, text })));
});

test('a coverage note quoted in a tilde fence is an example, not a note', () => {
  assert.deepEqual(coverageNotes(['~~~', '', 'AC01 is held by `WidgetTest`.', '', '~~~']), []);
});

test('a coverage note in a four-backtick fence that holds a three-backtick one is an example', () => {
  assert.deepEqual(coverageNotes(['````', '```', '', 'AC01 is held by `WidgetTest`.', '', '```', '````']), []);
});

// A step header is read by several rules that differ at the edges. These pin each as it reads today.

test('covers: and mocks: end at the first "·", spaced or not, and keep a tab', () => {
  const found = problems(stepMap({
    'Red Phase': ['#### TDD Unit Red Phase',
      '- [ ] RU01 · `A` · test: `ATest` · covers: `a()`·prose · mocks: `M`·prose',
      '- [ ] RU02 · `B` · test: `BTest` · covers: `b()`\t · mocks: none\t'],
  })).filter((l) => /^RU0[12]'s/.test(l)).map((l) => l.slice(0, l.indexOf(' - ')));
  assert.deepEqual(found, ["RU02's covers: is not a list of backticked entries", "RU02's mocks: is not 'none' or a list of backticked names"]);
});

test('after: ends only at a spaced "·"', () => {
  assert.deepEqual(parse('- [ ] ST01 · a · after: ST02·ST03 · then ST04').byId.get('ST01')!.deps, ['ST02', 'ST03']);
});

test('a red and a green step pair on the first test: as written, spaces included', () => {
  const pair = (red: string, green: string) => problems(stepMap({
    'Red Phase': ['#### TDD Unit Red Phase', `- [ ] RU01 · ${red} · covers: \`a()\``],
    'Green Phase': ['#### TDD Unit Green Phase', `- [ ] GU01 · ${green}`],
  })).filter((l) => l.includes('has no'));
  assert.deepEqual(pair('`A` · test: `ATest` · test: `BTest`', '`A` · test: `ATest`'), []);
  assert.equal(pair('`A` · test:  `ATest`', '`A` · test: `ATest`').length, 2);
  assert.deepEqual(pair('a `A` thing · test: `ATest`', '`A` · test: `ATest`'), []);
});

test('a performance step\'s entry point, rerun and scenario are found anywhere in its header', () => {
  const found = problems(stepMap({
    'Post-Implementation Steps': ['#### Performance',
      '- [ ] PM01 · load · covers:`GET /x` · scenarios:AC01', '  - threshold: 300 ms',
      '- [ ] PM02 · covers: `GET /x` ·rerun',
      '- [ ] PM03 · covers: `GET /x` · scenarios: see AC01', '  - threshold: 300 ms'],
  })).filter((l) => l.startsWith('PM'));
  assert.deepEqual(found, ["PM03 names no spec scenario - write 'scenarios: AC<nn>' on the step line"]);
});

/** A git repository copied from the plan fixture, its plan gone through `change`. */
function planWith(change: (plan: string) => string): string {
  const dir = fixture('plan/good');
  const plan = `${dir}/${PLAN}`;
  const before = readFileSync(plan, 'utf8');
  const after = change(before);
  assert.notEqual(after, before, 'the plan changed');
  writeFileSync(plan, after);
  repo(dir);
  return dir;
}

const row = (out: string, ac: string) => out.split('\n').find((l) => l.startsWith(`| ${ac} `)) ?? '';

test('acceptance: a tab ends what a step header says about scenarios', () => {
  const dir = planWith((p) => p.replace('`POST /widgets` · scenarios: AC01, AC03', '`POST /widgets`\t· scenarios: AC01, AC03'));
  assert.equal(row(sdlc(dir, 'plan', 'acceptance').out, 'AC01'), '| AC01 | open    | RU01 open |');
});

test('acceptance: scenarios: ends only at a spaced "·", and takes every ID before it', () => {
  const dir = planWith((p) => p
    .replace('scenarios: AC01, AC02', 'scenarios: AC01·AC05')
    .replace('`assemble()`, `normalize()`\n', '`assemble()`, `normalize()` · scenarios: see AC06\n'));
  const out = sdlc(dir, 'plan', 'acceptance').out;
  assert.equal(row(out, 'AC05'), '| AC05 | open    | RU01 open · RI01 open |');
  assert.equal(row(out, 'AC06'), `| AC06 | open    | RU02 open · ${AC06_NOTE} |`);
});

test('acceptance: a coverage note naming a scenario the spec lacks is reported', () => {
  const dir = planWith((p) => p.replace(AC06_NOTE, 'AC06 and AC77 are held by `ListWidgetsPerfTest`.'));
  const r = sdlc(dir, 'plan', 'acceptance');
  assert.equal(r.code, 1);
  assert.match(r.out, /^plan\.md coverage note names AC77, which the spec does not carry$/m);
});

test('acceptance: the class is the last "test: `X`", else a backticked name the header starts with', () => {
  const dir = planWith((p) => p
    .replace('- [ ] RU01 · `CreateWidgetUseCase` · test: `CreateWidgetUseCaseTest`',
      '- [x] RU01 · `CreateWidgetUseCase` · test: `CreateWidgetUseCaseTest` · test: `OtherTest`')
    .replace('- [ ] RI02 · `WidgetController` · test: `WidgetControllerTest`',
      '- [x] RI02 · `CreateWidgetUseCase` · test:`WidgetControllerTest`')
    .replace('- [ ] RS01 · `CreateWidgetTest`', '- [x] RS01 · system `CreateWidgetTest`'));
  const out = sdlc(dir, 'plan', 'acceptance').out;
  assert.equal(row(out, 'AC01'), '| AC01 | absent  | RU01 `OtherTest` not in the tree · RS01 names no test class |');
  assert.equal(row(out, 'AC02'), '| AC02 | absent  | RU01 `OtherTest` not in the tree · RI02 `CreateWidgetUseCase` (src/CreateWidgetUseCase.java) |');
});

test('tick looks for a stub only behind exactly " · `" after the ID', () => {
  for (const header of ['GU01 ·`CreateWidgetUseCase`', 'GU01  · `CreateWidgetUseCase`']) {
    const dir = planWith((p) => p.replace('GU01 · `CreateWidgetUseCase`', header));
    sdlc(dir, 'plan', 'stub', 'src/CreateWidgetUseCase.java');
    assert.equal(sdlc(dir, 'plan', 'tick', 'GU01').code, 0, header);
  }
});

/** acceptance on a copy of the plan fixture whose spec went through `change`. */
function acceptanceWith(change: (spec: string) => string) {
  const dir = fixture('plan/good');
  const spec = `${dir}/docs/1-add-widget/spec.md`;
  const before = readFileSync(spec, 'utf8');
  const after = change(before);
  assert.notEqual(after, before, 'the spec changed');
  writeFileSync(spec, after);
  return sdlc(dir, 'plan', 'acceptance');
}

/** The spec with `lines` added at the end of its Acceptance Scenarios. */
const scenariosEndWith = (...lines: string[]) => (spec: string) =>
  spec.replace('## Decisions', `${lines.join('\n')}\n\n## Decisions`);

test('acceptance: an AC line inside a fenced example is not a scenario', () => {
  const r = acceptanceWith(scenariosEndWith('```', '- **AC07:** an example', '```'));
  assert.match(r.out, /spec\.md: 6 scenarios/);
  assert.doesNotMatch(r.out, /\| AC07/);
});

test('acceptance: a heading quoted in a fence does not end the scenarios', () => {
  const r = acceptanceWith(scenariosEndWith('```', '## Example', '```', '', '- **AC07:** after the example'));
  assert.match(r.out, /spec\.md: 7 scenarios/);
  assert.match(r.out, /^\| AC07 +\| missing /m);
});

test('acceptance: a scenarios heading with a space after it is the section', () => {
  const r = acceptanceWith((s) => s.replace('## Acceptance Scenarios\n', '## Acceptance Scenarios \n'));
  assert.match(r.out, /spec\.md: 6 scenarios/);
});

test('acceptance: a scenario written twice is listed twice, in spec order', () => {
  const r = acceptanceWith(scenariosEndWith('- **AC01:** again'));
  assert.match(r.out, /spec\.md: 7 scenarios/);
  assert.deepEqual(r.out.split('\n').filter((l) => /^\| AC/.test(l)).map((l) => l.slice(2, 6)),
    ['AC01', 'AC02', 'AC03', 'AC04', 'AC05', 'AC06', 'AC01']);
});

test('acceptance: an ID with a letter after its number, or under a ### heading, is read as before', () => {
  const r = acceptanceWith(scenariosEndWith('- **AC07a:** not an ID', '', '### More', '', '- **AC08:** under a sub-heading'));
  assert.match(r.out, /spec\.md: 7 scenarios/);
  assert.match(r.out, /^\| AC08 +\| missing /m);
  assert.doesNotMatch(r.out, /AC07/);
});

// Validate's order is part of what it prints. These pin the order where problems of several kinds meet.

function problemsWithLog(plan: string[], log: string[]): string[] {
  return planProblems(parsePlan({ name: 'plan.md', lines: plan }, { name: 'plan-log.md', lines: log }));
}

test('things out of place come in reading order across kinds; an unknown item an entry names comes after', () => {
  const found = problemsWithLog(
    ['- **RL01 (ST01):** x', '## Blockers', '- **RF01:** y', '```'],
    ['## Run Log', '- **RL02:** z', '- **RL01 (ZZ01):** w', '```'],
  );
  assert.deepEqual(found.filter((l) => /^plan(-log)?\.md:/.test(l)), [
    'plan.md:1: RL01 sits in the plan.md - the log beside it owns the run log',
    "plan.md:2: a Blockers heading sits in the plan.md - the section is '## Open Questions'; "
      + 'blockers go to the log beside it',
    'plan.md:3: RF01 sits in the plan.md - the log beside it owns the findings',
    'plan.md:4: a fenced block opened here never closes',
    'plan-log.md:2: RL02 names no item - write it as **RL02 (<item ID>):**',
    'plan-log.md:3: RL01 is not above the entry before it - append, never insert',
    'plan-log.md:4: a fenced block opened here never closes',
    'plan-log.md:3: RL01 names ZZ01, which no item defines',
  ]);
});

test('a misplaced Performance section is reported after the pairing problems and before its steps\' own', () => {
  const found = problems(stepMap({
    'Red Phase': ['#### TDD Unit Red Phase', '- [ ] RU01 · `A` · test: `ATest` · covers: `a()`',
      '#### Performance', '- [ ] PM01 · `E` · covers: `run()` · scenarios: AC01'],
  }));
  const at = (prefix: string) => found.findIndex((l) => l.startsWith(prefix));
  assert.ok(at('RU01 has no green step') >= 0 && at('RU01 has no green step') < at('the Performance section (line 7)'),
    found.join('\n'));
  assert.ok(at('the Performance section (line 7)') < at('PM01 has no \'threshold:\''), found.join('\n'));
});

test('a Performance section in the log is held to the plan\'s shape, its group counted across both files', () => {
  const found = problemsWithLog(
    ['## Step-by-Step Implementation Map (To-Do List)', '### Post-Implementation Steps', '#### Manual Request Files'],
    ['### Post-Implementation Steps', '#### Performance'],
  );
  assert.ok(found.includes('the Performance section (line 2) sits under \'Post-Implementation Steps\' as section 2 '
    + '- it is the first section of Post-Implementation Steps'), found.join('\n'));
});
