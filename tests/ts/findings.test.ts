// The findings format: the parser on its own, then the commands on a copy of tests/fixtures/findings.
// tests/ts/cases/findings.test.ts covers the same commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseFindings, splitRow } from '../../plugin/scripts/src/formats/findings-parse.ts';
import { insertFragment } from '../../plugin/scripts/src/formats/findings-write.ts';
import { fixture, sdlc } from './helpers.ts';
import { repo } from './support/repo.ts';

const FILE = 'docs/12-add-widget/review/findings.md';
const TASK = 'docs/12-add-widget';

/** A copy of the fixture made a git repository: test classes are looked up through git. */
function findingsRepo(): string {
  const dir = fixture('findings');
  repo(dir);
  return dir;
}

const read = (dir: string): string => readFileSync(`${dir}/${FILE}`, 'utf8');

const VALID = readFileSync(new URL('../fixtures/findings/docs/12-add-widget/review/findings.md', import.meta.url), 'utf8')
  .split('\n').slice(0, -1);

test('the fixture parses with no problem and names its open test', () => {
  const parsed = parseFindings('f.md', VALID);
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.openTests, [{ ref: 'CreateWidgetTest#rejectsEmptyName', line: 13 }]);
  assert.equal(parsed.expectedSummary, '**1 bug, 1 refactoring candidate open.**');
});

test('a stale count and a row out of sequence are reported', () => {
  const lines = VALID.map((l) => l.replace('RX01', 'RX02').replace('**1 bug,', '**2 bugs,'));
  const problems = parseFindings('f.md', lines).problems.join('\n');
  assert.match(problems, /RX02 is out of sequence; expected RX01/);
  assert.match(problems, /opening count is stale; expected \*\*1 bug, 1 refactoring candidate open\.\*\*/);
});

test('staleCount says whether the opening count is stale, whatever else is wrong', () => {
  assert.equal(parseFindings('f.md', VALID).staleCount, false);
  const stale = parseFindings('f.md', VALID.map((l) => l.replace('**1 bug,', '**2 bugs,')));
  assert.equal(stale.staleCount, true);
  assert.equal(stale.problems.length, 1);
  const other = parseFindings('f.md', VALID.map((l) => l.replace('RX01', 'RX02')));
  assert.equal(other.staleCount, false);
  assert.notEqual(other.problems.length, 0);
});

test('an escaped pipe stays inside its cell', () => {
  assert.deepEqual(splitRow('| PX01 | open | `api` | p95 \\| 100 | b |'), ['PX01', 'open', '`api`', 'p95 \\| 100', 'b']);
});

test('a new row joins its table rather than starting a new paragraph after a blank line', () => {
  const out = insertFragment(VALID, 'Refactoring candidate', ['| RX02 | open | `ui` | w | y |']);
  assert.deepEqual(out.slice(-2), ['| RX01 | open | `api` | share validation | all 4 commands repeat the same checks |',
    '| RX02 | open | `ui` | w | y |']);
});

test('a new section goes before the first one that follows it in the fixed order', () => {
  const out = insertFragment(VALID, 'Critical', ['**`x` — y**']);
  assert.ok(out.indexOf('## Critical') < out.indexOf('## Bug'));
});

test('add-refactoring numbers the row and recounts', () => {
  const dir = findingsRepo();
  const r = sdlc(dir, 'findings', 'add-refactoring', TASK, '--module', 'ui', '--what', 'a | b', '--why', 'y');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'added: RX02');
  assert.match(read(dir), /^\*\*1 bug, 2 refactoring candidates open\.\*\*$/m);
  assert.match(read(dir), /checks \|\n\| RX02 \| open \| `ui` \| a \\\| b \| y \|\n$/);
});

test('close-bug refuses wontfix as a usage error and leaves the file alone', () => {
  const dir = findingsRepo();
  const before = read(dir);
  const r = sdlc(dir, 'findings', 'close-bug', TASK, '--test', 'CreateWidgetTest#rejectsEmptyName',
    '--status', 'wontfix', '--reason', 'r');
  assert.equal(r.code, 2);
  assert.equal(r.err, 'close-bug does not accept wontfix');
  assert.equal(read(dir), before);
});

test('close-critical refuses wontfix naming itself', () => {
  const r = sdlc(findingsRepo(), 'findings', 'close-critical', TASK, '--module', 'api', '--summary', 's',
    '--status', 'wontfix', '--reason', 'r');
  assert.equal(r.code, 2);
  assert.equal(r.err, 'close-critical does not accept wontfix');
});

test('close with a missing reason is a usage error', () => {
  const r = sdlc(findingsRepo(), 'findings', 'close', TASK, 'RX01', '--status', 'done');
  assert.equal(r.code, 2);
  assert.equal(r.err, 'missing --reason');
});

test('close-bug closes a block in a CRLF file and keeps it CRLF', () => {
  const dir = findingsRepo();
  writeFileSync(`${dir}/${FILE}`, read(dir).replace(/\n/g, '\r\n'));
  const r = sdlc(dir, 'findings', 'close-bug', TASK, '--test', 'CreateWidgetTest#rejectsEmptyName',
    '--status', 'done', '--reason', 'fix 4');
  assert.equal(r.code, 0, r.err);
  assert.match(read(dir), /- \*\*Fix\*\* validate the command · `src\/CreateWidget.java`\r\n- \*\*Status\*\* done · fix 4\r\n/);
  assert.match(read(dir), /^\*\*1 refactoring candidate open\.\*\*\r$/m);
  assert.ok(read(dir).includes('\r\n'), 'the file holds CRLF lines');
  assert.equal(read(dir).split('\r\n').some((line) => line.includes('\n')), false);
});

// close-bug and close-critical find a block by a looser heading and Status rule than the parser's. These pin what
// they do on a file the parser still finds valid.

const REF = 'CreateWidgetTest#rejectsEmptyName';
const FIX = '- **Fix** validate the command · `src/CreateWidget.java`';
const CRITICAL = ['## Critical', '', '**`api` — the list grows**', '', '- **Kind** deferred change', '- **Measured** m',
  '- **Grows because** g', '- **Breaks as** b', '- **Fix** page it · `src/List.java`', '', ''].join('\n');

/** A findings repository whose file went through `change`; it must still be valid. */
function findingsWith(change: (text: string) => string): string {
  const dir = fixture('findings');
  writeFileSync(`${dir}/${FILE}`, change(read(dir)));
  repo(dir);
  assert.equal(sdlc(dir, 'findings', 'check', TASK).code, 0, 'the changed file is valid');
  return dir;
}

const withCritical = (text: string): string => text
  .replace('**1 bug, 1', '**1 critical finding, 1 bug, 1').replace('## Bug', `${CRITICAL}## Bug`);
const closeBug = (dir: string) => sdlc(dir, 'findings', 'close-bug', TASK, '--test', REF, '--status', 'done', '--reason', 'r');
const closeCritical = (dir: string) => sdlc(dir, 'findings', 'close-critical', TASK, '--module', 'api',
  '--summary', 'the list grows', '--status', 'done', '--reason', 'r');

test('close-bug: a line that starts like a heading between Test and Fix leaves the file as it was', () => {
  const dir = findingsWith((t) => t.replace(FIX, `**\`api\` — not a heading** after all\n${FIX}`));
  const before = read(dir);
  const r = closeBug(dir);
  assert.deepEqual([r.code, r.out], [0, `closed bug: ${REF}`]);
  assert.equal(read(dir), before);
});

test('close-bug: a line that starts like a heading between Fix and Status hides the Status', () => {
  const dir = findingsWith((t) => t.replace('**1 bug, 1', '**1')
    .replace(FIX, `${FIX}\n**\`api\` — not a heading** after all\n- **Status** done · r`));
  const before = read(dir);
  const r = closeBug(dir);
  assert.deepEqual([r.code, r.err], [1, `generated findings are invalid; ${FILE} was not changed`]);
  assert.equal(read(dir), before);
});

test('close-bug: the test named on another line too is refused as two blocks', () => {
  const dir = findingsWith((t) => t.replace('- **Given** a create', `- **Given** - **Test** \`${REF}\`, disabled, a create`));
  const r = closeBug(dir);
  assert.deepEqual([r.code, r.err], [1, `found 2 open or closed blocks for test ${REF}; nothing changed`]);
});

test('close-bug: a Status line in a later section counts for the last block', () => {
  const dir = findingsWith((t) => t.replace('## Refactoring candidate\n', '## Refactoring candidate\n\n- **Status** noted\n'));
  const r = closeBug(dir);
  assert.deepEqual([r.code, r.err], [1, `the block for ${REF} is already closed`]);
});

test('close-critical: a line that starts like a heading before Fix leaves the file as it was', () => {
  const dir = findingsWith((t) => withCritical(t).replace('- **Fix** page', '**`api` — not a heading** after all\n- **Fix** page'));
  const before = read(dir);
  const r = closeCritical(dir);
  assert.deepEqual([r.code, r.out], [0, 'closed critical: api — the list grows']);
  assert.equal(read(dir), before);
});

test('close-critical: a bare "- **Status**" line closes the block', () => {
  const dir = findingsWith((t) => withCritical(t).replace('`src/List.java`', '`src/List.java`\n- **Status**'));
  const r = closeCritical(dir);
  assert.deepEqual([r.code, r.err], [1, "the Critical block for 'api — the list grows' is already closed"]);
});

test('close-critical: an open block gets its Status under Fix', () => {
  const dir = findingsWith(withCritical);
  assert.equal(closeCritical(dir).code, 0);
  assert.match(read(dir), /`src\/List.java`\n- \*\*Status\*\* done · r\n\n## Bug/);
});

test('check reports an open test whose class is missing', () => {
  const dir = findingsRepo();
  writeFileSync(`${dir}/${FILE}`, read(dir).replace('CreateWidgetTest#', 'MissingTest#'));
  const r = sdlc(dir, 'findings', 'check', TASK);
  assert.equal(r.code, 1);
  assert.match(r.out, /:13: Test names 'MissingTest#rejectsEmptyName', but no non-ignored MissingTest class exists/);
});
