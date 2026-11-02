// The fix format: the parser on its own, then the commands on a copy of tests/fixtures/fix/good.
// tests/ts/cases/fix.test.ts covers the same commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseChecklist } from '../../plugin/scripts/src/core/checklist.ts';
import { fix } from '../../plugin/scripts/src/formats/fix.ts';
import { fixture, sdlc } from './helpers.ts';

const BUG = 'docs/3-double-charge';

const RED = [
  '- [ ] FR01 · red · reproduce it',
  '  - test-files:',
  '    - `T.java`',
  '  - reproduces: two charges',
  '  - runs: `T`',
];
const GREEN = [
  '- [ ] FG01 · green · guard it',
  '  - files:',
  '    - `C.java`',
  '  - fixes: FR01',
  '  - runs: `T`',
];

function problems(work: string[], name = 'fix.md', log: string[] | null = null): string[] {
  return parseChecklist(fix.spec, { name, lines: work }, log && { name: 'fix-log.md', lines: log }).problems;
}

test('a red step needs a green step that fixes it', () => {
  assert.match(problems(RED).join('\n'), /FR01 reproduces the bug and no green step fixes it/);
  assert.deepEqual(problems([...RED, ...GREEN]), []);
  // An abandoned red step owes no green one.
  assert.deepEqual(problems([RED[0] + ' abandoned — not a bug', ...RED.slice(1)]), []);
});

test('a duplicate ID is all that is reported, not the pairing it took away', () => {
  const found = problems([...RED, ...GREEN.map((l) => l.replace('FG01', 'FR01'))]);
  assert.deepEqual(found, ['fix.md:6: duplicate ID FR01 (first at line 1)']);
});

test('fixes: must name a red step in this file', () => {
  const self = GREEN.map((l) => l.replace('fixes: FR01', 'fixes: FG01'));
  assert.match(problems([...RED, ...self]).join('\n'), /FG01 names itself as the step it fixes/);
  const prose = GREEN.map((l) => l.replace('fixes: FR01', 'fixes: the double charge'));
  assert.match(problems([...RED, ...prose]).join('\n'), /FG01's "fixes:" names no step/);
});

test('a step ID inside a test name is no reference', () => {
  const stab = ['- [ ] FS01 · stabilize · s', '  - test-files:', '    - `T.java`', '  - disables: FS3UploadTest until FG01'];
  assert.deepEqual(problems([...stab, ...RED, ...GREEN]), []);
  const none = stab.map((l) => l.replace(' until FG01', ''));
  assert.match(problems([...none, ...RED, ...GREEN]).join('\n'), /FS01 disables a test and names no step that clears it/);
});

test('an ID prefix must match its kind, and a path list sits below its label', () => {
  assert.match(problems([...RED.map((l) => l.replace('FR01', 'FG07')), ...GREEN]).join('\n'),
    /FG07 is a red step, whose ID is FR and a number/);
  const inline = RED.map((l) => l.replace('test-files:', 'test-files: `A.java`'));
  assert.match(problems([...inline, ...GREEN]).join('\n'), /"test-files:" carries its value on the label line/);
});

test('"<symptom>" is a placeholder, "<T> wraps it" is not', () => {
  const red = (value: string) => [...RED.map((l) => l.replace('two charges', value)), ...GREEN];
  assert.match(problems(red('<symptom>')).join('\n'), /"reproduces:" is empty or still a placeholder/);
  assert.deepEqual(problems(red('<T> wraps it')), []);
});

test('an attempt is filed under diagnosis or a step', () => {
  const log = ['## Attempts', '', '- **AT01** · nowhere · x', '  - why: w', '  - result: r', '  - evidence:', '    ```',
    '    out', '    ```', '  - ruled-out: x'];
  assert.match(problems([...RED, ...GREEN], 'fix.md', log).join('\n'),
    /AT01 is filed under nowhere, which is neither "diagnosis" nor a step/);
  assert.deepEqual(problems([...RED, ...GREEN], 'fix.md', log.map((l) => l.replace('nowhere', 'diagnosis'))), []);
});

test('a run-log entry beside bug.md may name diagnosis; beside a fix it names a step', () => {
  const log = ['## Run Log', '- **RL01 (diagnosis):** stuck'];
  assert.deepEqual(problems([], 'bug.md', log), []);
  assert.match(problems([...RED, ...GREEN], 'fix.md', log).join('\n'), /RL01 names diagnosis, which no step defines/);
});

test('a fix file with no steps is reported; a bug.md is not', () => {
  assert.deepEqual(problems(['# Fix'], 'fix.md'), ['fix.md: no steps - is this a fix file?']);
  assert.deepEqual(problems(['# Bug'], 'bug.md'), []);
});

test('start writes the In flight line and tick empties it', () => {
  const dir = fixture('fix/good');
  const log = `${dir}/${BUG}/fix-log.md`;
  assert.equal(sdlc(dir, 'fix', 'start', 'FG01', 'guarding', 'on', 'the', 'id').out, 'in flight: FG01 · guarding on the id');
  assert.match(readFileSync(log, 'utf8'), /^\*\*In flight:\*\* FG01 · guarding on the id$/m);
  assert.equal(sdlc(dir, 'fix', 'tick', 'FS01').out, 'ticked: FS01');
  assert.match(readFileSync(log, 'utf8'), /^\*\*In flight:\*\*$/m);
});

test('start, tick and block refuse a file that is not a fix.md', () => {
  const dir = fixture('fix/good');
  writeFileSync(`${dir}/${BUG}/steps.md`, readFileSync(`${dir}/${BUG}/fix.md`, 'utf8'));
  writeFileSync(`${dir}/${BUG}/steps-log.md`, '**In flight:**\n');
  const r = sdlc(dir, 'fix', 'tick', 'FS01', '--file', `${BUG}/steps.md`);
  assert.equal(r.code, 1);
  assert.match(r.err, /is not a fix\.md - steps\.md belongs to another format/);
  assert.match(sdlc(dir, 'fix', 'status', '--file', `${BUG}/steps.md`).err, /neither fix\.md nor bug\.md/);
});

/** The fix log with one Run Log entry under the given heading. */
function logWithEntry(dir: string, heading: string): string {
  const log = `${dir}/${BUG}/fix-log.md`;
  writeFileSync(log, `${readFileSync(log, 'utf8')}\n${heading}\n\n- **RL01 (FG01):** stuck\n  - Resolved:\n`);
  return log;
}

test('an entry under "## Run Log (continued)" sits outside the run log; block appends a real one', () => {
  const dir = fixture('fix/good');
  const log = logWithEntry(dir, '## Run Log (continued)');
  const line = readFileSync(log, 'utf8').split('\n').indexOf('- **RL01 (FG01):** stuck') + 1;
  const v = sdlc(dir, 'fix', 'validate', '--file', `${BUG}/fix.md`);
  assert.equal(v.code, 1);
  assert.match(v.out, new RegExp(`fix-log\\.md:${line}: RL01 sits outside '## Run Log'`));
  assert.equal(sdlc(dir, 'fix', 'block', 'FG01', 'waiting').code, 0);
  assert.match(readFileSync(log, 'utf8'),
    /- Resolved:\n\n## Run Log\n\n- \*\*RL02 \(FG01\):\*\* waiting\n {2}- Resolved:\n$/);
});

for (const heading of ['## Run Log', '## Run Log  \t']) {
  test(`"${heading.replace('\t', '\\t')}" heads the run log of a fix`, () => {
    const dir = fixture('fix/good');
    const log = logWithEntry(dir, heading);
    assert.doesNotMatch(sdlc(dir, 'fix', 'validate', '--file', `${BUG}/fix.md`).out, /RL01/);
    assert.equal(sdlc(dir, 'fix', 'block', 'FG01', 'waiting').code, 0);
    const text = readFileSync(log, 'utf8');
    assert.equal(text.match(/^## Run Log/gm)?.length, 1);
    assert.match(text, /- Resolved:\n\n- \*\*RL02 \(FG01\):\*\* waiting\n {2}- Resolved:\n$/);
  });
}

test('task and attempts across a bug with two modules', () => {
  const dir = fixture('fix/good');
  mkdirSync(`${dir}/${BUG}/module-b`);
  writeFileSync(`${dir}/${BUG}/module-b/fix.md`, readFileSync(`${dir}/${BUG}/fix.md`, 'utf8').replace(/- \[ \]/g, '- [x]'));
  writeFileSync(`${dir}/${BUG}/module-b/fix-log.md`, '**In flight:**\n');
  const task = sdlc(dir, 'fix', 'task', BUG);
  assert.equal(task.code, 1);
  assert.equal(task.out, [
    BUG,
    `  fix.md${' '.repeat(28)}   0/3    open`,
    `  module-b/fix.md${' '.repeat(19)}   3/3    complete`,
    '1 of 2 still open',
  ].join('\n'));
  assert.equal(sdlc(dir, 'fix', 'attempts', `${BUG}/module-b/fix.md`).out,
    'bug-log.md · AT01, fix-log.md · AT01–AT02, module-b/fix-log.md · —');
});

test('task without a target finds the one bug in flight; a file outside docs/ is refused', () => {
  const dir = fixture('fix/good');
  assert.match(sdlc(dir, 'fix', 'task').out, /^docs\/3-double-charge\n/);
  writeFileSync(`${dir}/fix.md`, '');
  const r = sdlc(dir, 'fix', 'task', 'fix.md');
  assert.equal(r.code, 2);
  assert.equal(r.err, 'fix.md is not inside a bug directory under docs/');
});

// A step in another file is read by the same rule as core's, plus two of fix's own. These pin them.

const STAB = ['- [ ] FS01 · stabilize · s', '  - test-files:', '    - `T.java`'];

test('a "<path>.md ·" in needs: or disables: names a step even with no ID after it', () => {
  assert.deepEqual(problems([...STAB, '  - disables: until other/fix.md · later', ...RED, ...GREEN]), []);
});

test('a cross-file reference is cut at its ID, so a word after it names nothing here', () => {
  assert.deepEqual(problems([...STAB, '  - needs: other/fix.md · FS09extra', ...RED, ...GREEN]), []);
});

test('fixes: never crosses files: an ID behind a path is a step here', () => {
  assert.deepEqual(problems([...RED, ...GREEN.map((l) => l.replace('fixes: FR01', 'fixes: other/fix.md · FR01'))]), []);
});

test('several references in one field: each cross-file one is dropped, the rest must be here', () => {
  assert.deepEqual(problems([...STAB, '  - needs: a/fix.md · FS02, b/fix.md · FS03 and FS04', ...RED, ...GREEN]),
    ['fix.md:4: FS01 names FS04, which this file defines no step for - a step in another file is named with it']);
});
