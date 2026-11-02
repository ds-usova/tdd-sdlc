// The design format: the parser on its own, then the commands on a copy of tests/fixtures/design/good.
// tests/ts/cases/design.test.ts covers the same commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { specHash } from '../../plugin/scripts/src/formats/design-approval.ts';
import { checkDesign } from '../../plugin/scripts/src/formats/design-checks.ts';
import { parseDesign } from '../../plugin/scripts/src/formats/design-parse.ts';
import { fixture, sdlc } from './helpers.ts';

const TASK = 'docs/1-add-widget';
const SPEC = `${TASK}/spec.md`;

const doc = (text: string) => ({ name: 'x.md', lines: text.split('\n') });

test('an entry ends at its last indented line, not at the prose after it', () => {
  const { decisions } = parseDesign(doc([
    '## Decisions',
    '',
    '- **DN01:** Which?',
    '  - Answer: This.',
    '  - Basis: decided (user, 2026-07-30)',
    '',
    'Prose after the entries.',
  ].join('\n')), [], null);
  assert.equal(decisions.length, 1);
  assert.deepEqual([decisions[0]?.start, decisions[0]?.end], [3, 5]);
  assert.equal(decisions[0]?.basis, 'decided');
  assert.equal(decisions[0]?.why, '(user, 2026-07-30)');
});

test('an entry quoted in a fence is an example, not an entry', () => {
  const { decisions } = parseDesign(doc('## Decisions\n```\n- **DN01:** Which?\n```'), [], null);
  assert.deepEqual(decisions, []);
});

test('a requirement quoted in a tilde fence is an example, not a requirement', () => {
  const { requirements } = parseDesign(doc('## Requirements\n~~~\n- **RQ01:** The service stores a widget.\n~~~'), [], null);
  assert.deepEqual(requirements, []);
});

test('a scenario in a four-backtick fence that holds a three-backtick one is an example', () => {
  const spec = doc([
    '## Acceptance Scenarios',
    '````',
    '```',
    '- **AC01:** Given a widget, when it is created twice, then the second gets 409.',
    '  - Proves: RQ01',
    '```',
    '````',
  ].join('\n'));
  assert.deepEqual(parseDesign(spec, [], null).scenarios, []);
});

test('a findings row or a source file quoted in a tilde fence is an example', () => {
  const quoted = doc('## Findings\n~~~\n| DF01 | Which store? | Postgres | `Store.java` |\n~~~');
  const design = parseDesign(doc('## Decisions'), [quoted], quoted);
  assert.deepEqual([design.strayFinding, design.sourceFiles, design.log?.findings], [false, [], []]);
});

test('a basis keeps what follows its dash', () => {
  const { decisions } = parseDesign(doc('## Decisions\n- **DN01:** Q\n  - Answer:\n  - Basis: must-decide — no owner named'), [], null);
  assert.equal(decisions[0]?.basis, 'must-decide');
  assert.equal(decisions[0]?.why, 'no owner named');
});

test('a source file in an artifact is reported once, without its anchor', () => {
  const design = parseDesign(doc('## Decisions'), [doc('See [it](../src/Widget.java#L3) and `Widget.java` and `api.yaml`.')], null);
  assert.deepEqual(design.sourceFiles, ['../src/Widget.java', 'Widget.java']);
});

test('with no log, validate says the grill has not run', () => {
  const { problems } = checkDesign(parseDesign(doc('## Objective'), [], null));
  assert.equal(problems[problems.length - 1], 'no design-log.md beside the spec - the grill has not run');
});

test('the approval hash is git hash-object of the spec from its first heading, CRLF or LF', () => {
  const dir = fixture('design/good');
  const raw = readFileSync(`${dir}/${SPEC}`, 'utf8');
  const body = raw.slice(raw.indexOf('\n## ') + 1);
  const git = execFileSync('git', ['hash-object', '--stdin'], { input: body, encoding: 'utf8' }).trim().slice(0, 12);
  const lines = raw.split('\n').slice(0, -1);
  assert.equal(specHash(lines), git);
  assert.equal(specHash(lines.map((l) => l + '\r')), git);
});

test('validate passes the settled task and prints its size', () => {
  const r = sdlc(fixture('design/good'), 'design', 'validate', TASK);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, '2 requirements, 2 scenarios, 2 decisions, 1 design artifacts, 13 concerns, 2 findings, no problems');
});

test('approve writes under the Format line; an edit below the headings makes it stale', () => {
  const dir = fixture('design/good');
  const r = sdlc(dir, 'design', 'approve', 'the user', TASK);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^\*\*Approved:\*\* the user, \d{4}-\d{2}-\d{2}, [0-9a-f]{12}$/);
  assert.equal(readFileSync(`${dir}/${SPEC}`, 'utf8').split('\n')[3], r.out);
  assert.equal(sdlc(dir, 'design', 'approved', TASK).out, 'approved by the user, ' + r.out.split(', ')[1]);
  writeFileSync(`${dir}/${SPEC}`, readFileSync(`${dir}/${SPEC}`, 'utf8').replace('create widgets.', 'create and list widgets.'));
  const stale = sdlc(dir, 'design', 'approved', TASK);
  assert.equal(stale.code, 1);
  assert.match(stale.err, /predates an edit/);
});

test('approve on a CRLF spec writes a CRLF line with the hash an LF spec gets, and approved holds', () => {
  const lf = fixture('design/good');
  const crlf = fixture('design/good');
  writeFileSync(`${crlf}/${SPEC}`, readFileSync(`${crlf}/${SPEC}`, 'utf8').replace(/\n/g, '\r\n'));
  const want = sdlc(lf, 'design', 'approve', 'the user', TASK);
  const r = sdlc(crlf, 'design', 'approve', 'the user', TASK);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, want.out);
  const text = readFileSync(`${crlf}/${SPEC}`, 'utf8');
  assert.equal(text.split('\n')[3], `${r.out}\r`);
  assert.equal(text.split('\r\n').some((line) => line.includes('\n')), false);
  const approved = sdlc(crlf, 'design', 'approved', TASK);
  assert.equal(approved.code, 0, approved.err);
});

test('show prints the entry as written', () => {
  const r = sdlc(fixture('design/good'), 'design', 'show', 'DN04', TASK);
  assert.equal(r.out, [
    '- **DN04:** What happens when the same widget is created twice concurrently?',
    '  - Answer: One request wins with 200; the other returns 409.',
    '  - Basis: decided (user, 2026-07-30)',
  ].join('\n'));
});

test('a flag with no value is a usage error, not a hang', () => {
  for (const flag of ['--spec', '--log', '--file']) {
    const r = sdlc(fixture('design/good'), 'design', 'validate', TASK, flag);
    assert.equal(r.code, 2);
    assert.equal(r.err, `${flag} needs a path`);
  }
});

test('--help in the command place prints the usage', () => {
  const r = sdlc(fixture('design/good'), 'design', '--help');
  assert.equal(r.code, 0);
  assert.match(r.out, /^Usage:/);
});
