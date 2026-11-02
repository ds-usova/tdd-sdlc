// The upgrade format: the parser on its own, then the commands on a copy of tests/fixtures/upgrade/good.
// tests/ts/cases/upgrade.test.ts covers the same commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseChecklist } from '../../plugin/scripts/src/core/checklist.ts';
import { upgrade } from '../../plugin/scripts/src/formats/upgrade.ts';
import { fixture, sdlc } from './helpers.ts';

const DIR = 'docs/3-bump-libs';

const BUMP = ['- [ ] UP01 · bump · `a` 1 -> 2', '  - files:', '    - `package.json`', '  - guide: none found'];

function problems(work: string[], log: string[] = ['## Run Log']): string[] {
  return parseChecklist(upgrade.spec, { name: 'u.md', lines: work }, { name: 'u-log.md', lines: log }).problems;
}

test('a migrate owes its change, and a change names its place', () => {
  const migrate = ['- [ ] UP02 · migrate · `b` 1 -> 2', '  - files:', '    - `a.yml`', '  - guide: https://x'];
  assert.match(problems(migrate).join('\n'), /UP02 is a migrate step and owes "change:"/);
  assert.match(problems([...migrate, '  - change: rename the key']).join('\n'), /UP02's "change:" names no place/);
  assert.deepEqual(problems([...migrate, '  - change: rename the key · a.yml']), []);
});

test('a bump cannot carry a change', () => {
  assert.match(problems([...BUMP, '  - change: x · y']).join('\n'), /UP01 is a bump step and cannot carry "change:"/);
});

test('an attempt owes its four lines and fenced evidence, filed under a step', () => {
  const log = [
    '## Attempts', '',
    '- **AT01** · UP09 · tried it',
    '  - why: it looked right',
    '  - evidence:',
    '  - ruled-out: that',
  ];
  const found = problems(BUMP, log).join('\n');
  assert.match(found, /u-log\.md:3: AT01 owes "result:"/);
  assert.match(found, /AT01's "evidence:" has no fenced output under it/);
  assert.match(found, /AT01 is filed under UP09, which no step defines/);
  const good = [...log.slice(0, 2), '- **AT01** · UP01 · tried it', '  - why: w', '  - result: r', '  - evidence:',
    '    ```', '    boom', '    ```', '  - ruled-out: x'];
  assert.deepEqual(problems(BUMP, good), []);
});

test('an attempt outside Attempts is reported, not read', () => {
  const parsed = parseChecklist(upgrade.spec, { name: 'u.md', lines: BUMP },
    { name: 'u-log.md', lines: ['## Run Log', '- **AT01** · UP01 · x'] });
  assert.match(parsed.problems.join('\n'), /AT01 is written outside an "Attempts" section/);
  assert.equal(parsed.attempts.length, 0);
});

test('a kept-back entry owes what kept it and what would unblock it', () => {
  const log = ['## Run Log', '', '- **RL01 (UP01):** kept back — the builder', '  - Kept because: AT01'];
  assert.match(problems(BUMP, log).join('\n'), /u-log\.md:3: RL01 is kept back and owes "Would unblock:"/);
  assert.deepEqual(problems(BUMP, [...log, '  - Would unblock: a fixed release']), []);
  assert.match(problems(BUMP, ['## Run Log', '- **RL01 (UP01):** x', '  - Because: y']).join('\n'),
    /RL01 carries an unknown line "Because:"/);
});

test('a Kept back section in the steps file is reported', () => {
  assert.match(problems([...BUMP, '', '## Kept back']).join('\n'), /'## Kept back' sits in the u\.md/);
});

test('a note after the last step ends it', () => {
  const parsed = parseChecklist(upgrade.spec, { name: 'u.md', lines: [...BUMP, 'A note.', '  indented prose'] }, null);
  assert.equal(parsed.byId.get('UP01')!.end, 4);
});

test('status, show, tick and block on the good fixture', () => {
  const dir = fixture('upgrade/good');
  const status = sdlc(dir, 'upgrade', 'status');
  assert.match(status.out, /^ {2}1\/4\n {2}open: UP01 UP03\n {2}abandoned: UP04$/m);
  assert.match(sdlc(dir, 'upgrade', 'show', 'UP03').out, /change: .* · application\.yml$/m);
  assert.equal(sdlc(dir, 'upgrade', 'tick', 'UP01', 'UP99').code, 1);
  assert.equal(sdlc(dir, 'upgrade', 'tick', 'UP01').out, 'ticked: UP01');
  assert.equal(sdlc(dir, 'upgrade', 'block', 'UP03', 'waiting').out,
    `UP03 left open; recorded as RL02 in ${DIR}/upgrade-log.md`);
  assert.match(readFileSync(`${dir}/${DIR}/upgrade-log.md`, 'utf8'), /- \*\*RL02 \(UP03\):\*\* waiting\n {2}- Resolved:\n$/);
});

test('validate of the directory counts steps, attempts and entries', () => {
  const dir = fixture('upgrade/good');
  const r = sdlc(dir, 'upgrade', 'validate', DIR);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /upgrade\.md: 4 steps, 1 attempt, 1 run-log entry, no problems/);
  assert.match(r.out, /module-a\/steps\.md: 1 step, 0 attempts, 0 run-log entries, no problems/);
});

test('block without a log names the skill that writes it', () => {
  const dir = fixture('upgrade/good');
  const r = sdlc(dir, 'upgrade', 'block', 'UP01', 'note', '--log', `${DIR}/none.md`);
  assert.equal(r.code, 2);
  assert.equal(r.err, `no upgrade log at ${DIR}/none.md - upgrade-deps writes it beside the file`);
});

test('validate, tick and block on a CRLF upgrade read it as LF and keep every line CRLF', () => {
  const dir = fixture('upgrade/good');
  const files = [`${DIR}/upgrade.md`, `${DIR}/upgrade-log.md`];
  for (const f of files) writeFileSync(`${dir}/${f}`, readFileSync(`${dir}/${f}`, 'utf8').replace(/\n/g, '\r\n'));
  assert.match(sdlc(dir, 'upgrade', 'validate', DIR).out, /upgrade\.md: 4 steps, 1 attempt, 1 run-log entry, no problems/);
  assert.equal(sdlc(dir, 'upgrade', 'tick', 'UP01').out, 'ticked: UP01');
  assert.equal(sdlc(dir, 'upgrade', 'block', 'UP03', 'waiting').code, 0);
  for (const f of files) {
    const text = readFileSync(`${dir}/${f}`, 'utf8');
    assert.ok(text.includes('\r\n'), `${f} holds CRLF lines`);
    assert.equal(text.split('\r\n').some((line) => line.includes('\n')), false, f);
  }
  assert.match(readFileSync(`${dir}/${DIR}/upgrade.md`, 'utf8'), /^- \[x\] UP01 [^\n]*\r$/m);
});

test('tick takes a --file written with backslashes', () => {
  const dir = fixture('upgrade/good');
  const r = sdlc(dir, 'upgrade', 'tick', 'UP05', '--file', String.raw`docs\3-bump-libs\module-a\steps.md`);
  assert.equal(r.out, 'ticked: UP05', r.err);
});

test('needs: a step in another file is no reference here, and an ID inside a word still is', () => {
  assert.deepEqual(problems([...BUMP, '  - needs: shared/steps.md · UP09']), []);
  assert.deepEqual(problems([...BUMP, '  - needs: UP09b']), ['u.md:5: UP01 names UP09, which no step defines']);
});
