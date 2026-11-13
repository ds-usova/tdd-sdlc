// The rework format: the parser on its own, then the commands on a copy of tests/fixtures/rework/good.
// tests/ts/cases/rework.test.ts covers the same commands, moved included.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseChecklist } from '../../plugin/scripts/src/core/checklist.ts';
import { rework } from '../../plugin/scripts/src/formats/rework.ts';
import { matchRange } from '../../plugin/scripts/src/formats/rework-moved.ts';
import { fixture, sdlc } from './helpers.ts';

const SF = 'docs/3-widget/mod/steps.md';

function problems(text: string): string[] {
  return parseChecklist(rework.spec, { name: 's.md', lines: text.split('\n') }, null).problems;
}

test('a step reads its kind, its fields and its listed files', () => {
  const parsed = parseChecklist(rework.spec, { name: 's.md', lines: [
    '- [ ] WK01 · extract · move the parser',
    '  - files:',
    '    - `src/A.java`',
    '  - frozen: `ATest`',
    '',
    'a note after the step',
  ] }, null);
  const step = parsed.byId.get('WK01')!;
  assert.equal(step.kind, 'extract');
  assert.deepEqual(step.fields.map((f) => f.name), ['files', 'frozen']);
  assert.deepEqual(step.fields[0]?.items, ['`src/A.java`']);
  assert.equal(step.end, 4);
});

test('a fenced block indented under a step belongs to it; its bullets are not steps', () => {
  const parsed = parseChecklist(rework.spec, { name: 's.md', lines: [
    '- [ ] WK01 · inline · fold it',
    '  - files: `a`',
    '  - runs: `ATest`',
    '  ```',
    '- [ ] WK09 · inline · inside the fence',
    '  ```',
  ] }, null);
  assert.deepEqual(parsed.steps.map((s) => s.id), ['WK01']);
  assert.equal(parsed.byId.get('WK01')!.end, 6);
});

test('a CRLF file reads like an LF one once its lines are cleaned', () => {
  const lines = '- [ ] WK01 · pin · p\r\n  - proves: x\r\n  - files: `a`\r\n'.split('\n').map((l) => l.replace(/\r$/, ''));
  assert.deepEqual(parseChecklist(rework.spec, { name: 's.md', lines }, null).problems, []);
});

test('a kind is held to the fields it takes and owes', () => {
  assert.match(problems('- [ ] WK01 · tests · t\n  - files: `a`\n  - test-files: `b`\n  - survives: x · y').join('\n'),
    /WK01 is a tests step and cannot carry "files:"/);
  assert.match(problems('- [ ] WK01 · switch · s\n  - files: `a`').join('\n'), /WK01 is a switch step and owes "frozen:"/);
  assert.match(problems('- [ ] WK01 · pin · p\n  - proves: x').join('\n'), /owes "files:" or "test-files:"/);
});

test('a placeholder and a list label with no bullet are reported', () => {
  assert.match(problems('- [ ] WK01 · inline · i\n  - files: `a`\n  - runs: TBD').join('\n'), /"runs:" is empty or still a placeholder/);
  assert.match(problems('- [ ] WK01 · inline · i\n  - files:\n  - runs: `T`').join('\n'), /"files:" lists nothing/);
});

test('a copy is checked against the steps before it and its own files', () => {
  const head = [
    '- [ ] WK01 · inline · edits the source',
    '  - files: `src/E.java`',
    '  - runs: `ET`',
    '- [ ] WK02 · copy · c',
    '  - files:',
    '    - `src/N.java`',
    '  - test-files: `test/NT.java`',
    '  - from: `src/E.java` · 3-7',
    '  - cover: `NT` · given x',
    '  - needs: WK01',
  ];
  assert.match(problems(head.join('\n')).join('\n'), /WK01 edits src\/E.java, which WK02 copies from/);
  const self = head.slice(3).map((l) => l.replace('src/N.java', 'src/E.java')).join('\n').replace('needs: WK01', 'needs: WK02');
  assert.match(problems(self).join('\n'), /WK02 copies from src\/E.java into the same file/);
});

test('matchRange: lines found in order, lines missing, and a range past the end', () => {
  const source = ['class E {', '  int a;', '', '  int b;', '}'];
  const range = { path: 'src/E.java', first: 2, last: 4 };
  assert.deepEqual(matchRange(source, range, ['int a;', 'int b;']),
    { total: 2, missing: [], pastEnd: null, found: true });
  assert.deepEqual(matchRange(source, range, ['int b;', 'int a;']),
    { total: 2, missing: [{ n: 4, line: 'int b;' }], pastEnd: null, found: false });
  assert.deepEqual(matchRange(source, { ...range, last: 9 }, ['int a;', 'int b;', '}']),
    { total: 3, missing: [], pastEnd: 5, found: false });
});

test('a needs: may name only shared/steps.md across files', () => {
  const step = '- [ ] WK01 · inline · i\n  - files: `a`\n  - runs: `T`\n  - needs: ';
  assert.match(problems(step + 'other/steps.md · WK04').join('\n'), /names other\/steps.md - only shared\/steps.md/);
  assert.deepEqual(problems(step + 'shared/steps.md · WK04'), []);
});

test('status, show, tick and block on the good fixture', () => {
  const dir = fixture('rework/good');
  assert.match(sdlc(dir, 'rework', 'status', SF).out, /^ {2}1\/4$/m);
  assert.equal(sdlc(dir, 'rework', 'show', 'WK03', SF).out, [
    '- [ ] WK03 · pin · enforce the layering rule',
    '  - test-files:',
    '    - `test/ArchTest.java`',
    '  - needs: WK02',
    '  - proves: removing the rule fails ArchTest',
  ].join('\n'));
  assert.equal(sdlc(dir, 'rework', 'tick', 'WK01', 'WK99', SF).code, 1);
  assert.equal(sdlc(dir, 'rework', 'tick', 'WK01', SF).out, 'ticked: WK01');
  assert.match(readFileSync(`${dir}/${SF}`, 'utf8'), /^- \[x\] WK01/m);
  assert.equal(sdlc(dir, 'rework', 'block', 'WK03', 'waiting', SF).out,
    'WK03 left open; recorded as RL01 in docs/3-widget/mod/steps-log.md');
  assert.match(readFileSync(`${dir}/docs/3-widget/mod/steps-log.md`, 'utf8'), /## Run Log\n\n- \*\*RL01 \(WK03\):\*\* waiting\n {2}- Resolved:\n$/);
});

test('an entry under "## Run Logs" sits outside the run log; block appends a real one', () => {
  const dir = fixture('rework/good');
  const log = `${dir}/docs/3-widget/mod/steps-log.md`;
  writeFileSync(log, `${readFileSync(log, 'utf8')}\n## Run Logs\n\n- **RL01 (WK03):** stuck\n  - Resolved:\n`);
  const line = readFileSync(log, 'utf8').split('\n').indexOf('- **RL01 (WK03):** stuck') + 1;
  const v = sdlc(dir, 'rework', 'validate', SF);
  assert.equal(v.code, 1);
  assert.match(v.out, new RegExp(`steps-log\\.md:${line}: RL01 sits outside '## Run Log'`));
  assert.equal(sdlc(dir, 'rework', 'block', 'WK03', 'waiting', SF).code, 0);
  assert.match(readFileSync(log, 'utf8'),
    /- Resolved:\n\n## Run Log\n\n- \*\*RL02 \(WK03\):\*\* waiting\n {2}- Resolved:\n$/);
});

test('tick keeps a CRLF file CRLF', () => {
  const dir = fixture('rework/good');
  const path = `${dir}/${SF}`;
  writeFileSync(path, readFileSync(path, 'utf8').replace(/\n/g, '\r\n'));
  assert.equal(sdlc(dir, 'rework', 'tick', 'WK01', SF).code, 0);
  assert.match(readFileSync(path, 'utf8'), /^- \[x\] WK01 · extract · move the parser into Parser\r$/m);
});

test('validate of the directory counts each file', () => {
  const dir = fixture('rework/good');
  const r = sdlc(dir, 'rework', 'validate', 'docs/3-widget');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /steps\.md: 4 steps, 0 run-log entries, no problems/);
});

test('usage errors exit 2', () => {
  const dir = fixture('rework/good');
  assert.equal(sdlc(dir, 'rework', 'status', '--flie', SF).code, 2);
  assert.equal(sdlc(dir, 'rework', 'upcoming', SF).code, 2);
});

test('tick and validate take a --file written with backslashes', () => {
  const dir = fixture('rework/good');
  const file = String.raw`docs\3-widget\mod\steps.md`;
  assert.equal(sdlc(dir, 'rework', 'tick', 'WK01', '--file', file).out, 'ticked: WK01');
  const r = sdlc(dir, 'rework', 'validate', '--file', file);
  assert.equal(r.code, 0, r.out);
});

// "needs:" is read twice: core drops each "<path>.md · <ID>" before looking for IDs here, and rework names the
// file each one needs. The two rules differ at the edges; these pin both.

const PIN = ['- [ ] WK01 · pin · p', '  - proves: x', '  - files: `a`'];
const needs = (value: string): string[] => problems([...PIN, `  - needs: ${value}`].join('\n'));

test('needs: an ID with a letter before it is still an ID here', () => {
  assert.deepEqual(needs('preWK09'), ['s.md:4: WK01 names WK09, which no step defines']);
});

test('needs: a backticked path or one of several is named by itself', () => {
  assert.deepEqual(needs('`mod/steps.md` · WK01'),
    ['s.md:4: WK01\'s "needs:" names mod/steps.md - only shared/steps.md may be needed']);
  assert.deepEqual(needs('foo.md,bar.md · WK01'),
    ['s.md:4: WK01\'s "needs:" names bar.md - only shared/steps.md may be needed']);
  assert.deepEqual(needs('shared/steps.md · WK01, other/steps.md · WK02'),
    ['s.md:4: WK01\'s "needs:" names other/steps.md - only shared/steps.md may be needed']);
});

test('needs: a path with more after ".md" is dropped as a reference and not judged as a file', () => {
  assert.deepEqual(needs('other/steps.md#top · WK01'), []);
  assert.deepEqual(needs('other/steps.mdx · WK01'), []);
});
