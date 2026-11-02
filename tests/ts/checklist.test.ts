// The checklist reader where its grammars meet: steps, the log's records, open questions, and the two files.
// Each test pins what the reader does today at one such edge.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChecklist } from '../../plugin/scripts/src/core/checklist.ts';
import { rework } from '../../plugin/scripts/src/formats/rework.ts';
import { upgrade } from '../../plugin/scripts/src/formats/upgrade.ts';

function steps(work: string[], log: string[] | null = null) {
  return parseChecklist(rework.spec, { name: 's.md', lines: work }, log && { name: 's-log.md', lines: log });
}

function upgradeLog(log: string[]) {
  return parseChecklist(upgrade.spec, { name: 'u.md', lines: [] }, { name: 'u-log.md', lines: log });
}

test('an indented answer under a step is read as its field and answers nothing', () => {
  const { problems } = steps(['## Open Questions', '- **OQ01:** which?', '- [ ] WK01 · inline · x', '  - A: yes']);
  assert.ok(problems.includes('s.md:4: WK01 carries an unknown line "A:"'));
  assert.ok(problems.includes('s.md:2: OQ01 has no answer'));
});

test('an indented answer under a run-log entry is read as its label and answers nothing', () => {
  const { problems } = upgradeLog(['## Open Questions', '- **OQ01:** which?', '- **RL01 (UP01):** x', '  - A: yes']);
  assert.ok(problems.includes('u-log.md:4: RL01 carries an unknown line "A:"'));
  assert.ok(problems.includes('u-log.md:2: OQ01 has no answer'));
});

test('an indented question under a step is part of the step, not a question', () => {
  const parsed = steps(['## Open Questions', '- [ ] WK01 · inline · x', '  - **OQ01:** which?']);
  assert.equal(parsed.byId.get('WK01')?.end, 3);
  assert.ok(!parsed.problems.some((p) => p.includes('OQ01')));
});

test('a question outlives a heading: only a later Open Questions section can answer it', () => {
  const asked = ['## Open Questions', '- **OQ01:** which?', '## Notes', '- A: yes'];
  assert.ok(steps(asked).problems.includes('s.md:2: OQ01 has no answer'));
  assert.ok(!steps([...asked, '## Open Questions', '- A: yes']).problems.some((p) => p.includes('OQ01')));
});

test('a question in the work file is not answered in the log, and is reported after an unclosed fence', () => {
  const { problems } = steps(['## Open Questions', '- **OQ01:** which?', '```'], ['## Open Questions', '- A: yes']);
  assert.deepEqual(problems.slice(0, 2), [
    's.md:3: a fenced block opened here never closes',
    's.md:2: OQ01 has no answer',
  ]);
});

test('in the log a checkbox or a plain line does not end an attempt or an entry', () => {
  const parsed = upgradeLog([
    '## Attempts', '- **AT01** · UP01 · tried', '- [ ] UP01 · bump · x', 'a note', '  - why: w',
    '## Run Log', '- **RL01 (UP01):** kept', 'a note', '  - Kept because: AT01',
  ]);
  assert.deepEqual(parsed.attempts[0]?.labels, ['why']);
  assert.deepEqual(parsed.entries[0]?.labels, ['Kept because']);
});

test('a rejected attempt header ends the record above it, and nothing reads the lines under it', () => {
  const outside = upgradeLog(['## Run Log', '- **RL01 (UP01):** x', '- **AT01** · UP01 · y', '  - Kept because: z']);
  assert.deepEqual(outside.entries[0]?.labels, []);
  assert.ok(outside.problems.includes(
    'u-log.md:3: AT01 is written outside an "Attempts" section, where nothing reads it',
  ));
  const duplicate = upgradeLog(['## Attempts', '- **AT01** · UP01 · a', '- **AT01** · UP01 · b', '  - why: w']);
  assert.deepEqual(duplicate.attempts.map((a) => a.labels), [[]]);
  const noAttempts = steps([], ['## Run Log', '- **RL01 (WK01):** x', '- **AT01** · WK01 · y']);
  assert.equal(noAttempts.attempts.length, 0);
});

test('an attempt in the work file ends the step above it, indented or not', () => {
  const parsed = steps(['- [ ] WK01 · inline · x', '  - **AT01** · WK01 · y', '  - files: `a`']);
  assert.equal(parsed.byId.get('WK01')?.end, 1);
  assert.deepEqual(parsed.byId.get('WK01')?.fields, []);
  assert.ok(parsed.problems.includes('s.md:2: AT01 sits in the s.md - the log beside it owns the attempts'));
});

test('an unindented fence does not end the step: a field after it is still the step\'s', () => {
  const parsed = steps(['- [ ] WK01 · inline · x', '  - files: `a`', '```', 'x', '```', '  - runs: `T`']);
  assert.deepEqual(parsed.byId.get('WK01')?.fields.map((f) => f.name), ['files', 'runs']);
  assert.equal(steps(['- [ ] WK01 · inline · x', '```', 'x', '```']).byId.get('WK01')?.end, 1);
});

test('a heading between "evidence:" and its fence ends the wait; blank lines do not', () => {
  const attempt = ['## Attempts', '- **AT01** · UP01 · a', '  - evidence:', ''];
  assert.equal(upgradeLog([...attempt, '```', 'out', '```']).attempts[0]?.evidence, true);
  assert.equal(upgradeLog([...attempt, '## Attempts', '```', 'out', '```']).attempts[0]?.evidence, false);
});

test('a list label still waiting is reported before the next step\'s own problems', () => {
  const { problems } = steps(['- [ ] WK01 · inline · x', '  - files:', '- [ ] WK01 · inline · again']);
  assert.deepEqual(problems.slice(0, 2), [
    's.md:2: WK01\'s "files:" lists nothing',
    's.md:3: duplicate ID WK01 (first at line 1)',
  ]);
});

test('a labelled bullet under a list label is a field of its own, so the list lists nothing', () => {
  const { problems } = steps(['- [ ] WK01 · inline · x', '  - files:', '    - a: b']);
  assert.deepEqual(problems.slice(0, 2), [
    's.md:2: WK01\'s "files:" lists nothing',
    's.md:3: WK01 carries an unknown line "a:"',
  ]);
});

test('nothing open at the end of the work file carries into the log', () => {
  const work = ['- [ ] WK01 · inline · x', '  - files:', '```'];
  const parsed = steps(work, ['    - `a`', '## Run Log', '- **RL01 (WK01):** done']);
  assert.deepEqual(parsed.byId.get('WK01')?.fields[0]?.items, []);
  assert.ok(parsed.problems.includes('s.md:2: WK01\'s "files:" lists nothing'));
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.unclosedFence, 's.md:3');
});
