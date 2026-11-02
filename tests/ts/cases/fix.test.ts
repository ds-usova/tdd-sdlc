// fix: status, show, start, tick, block, validate, task, attempts - and what validate refuses.
// Fixtures live under tests/fixtures/fix/; its README.md lists the bad variants.
// The tests run in order on one copy of good/, each seeing what the one before wrote.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, symlinkSync, writeFileSync } from 'node:fs';
import { captured } from '../../../plugin/scripts/src/main.ts';
import { fixture, sdlc } from '../helpers.ts';
import { nonEmptyLines } from '../support/case-files.ts';
import { read, repo, tempDir, variant } from '../support/repo.ts';

const P = fixture('fix/good');
repo(P);
const LOG = `${P}/docs/3-double-charge/fix-log.md`;
const FIX = `${P}/docs/3-double-charge/fix.md`;

const fx = (...args: string[]) => sdlc(P, 'fix', ...args);
const fxAll = (...args: string[]) => fx(...args).all;

/** A fresh copy of good with one bad variant laid over it, outside P. The path of its fix file. */
const bad = (name: string) => `${variant('fix', name)}/docs/3-double-charge/fix.md`;

// --- validate, the happy path

test('validate the bug directory', () => {
  assert.equal(fx('validate', 'docs/3-double-charge').code, 0);
});

test("validate counts the fix's steps, attempts and entries", () => {
  assert.match(fxAll('validate', 'docs/3-double-charge'), /fix\.md: 3 steps, 2 attempts, 0 run-log entries, no problems/);
});

// --- status, show

test('status finds the one fix in flight', () => {
  assert.match(fxAll('status'), /^ {2}0\/3$/m);
});

test('status with two fixes in flight says several fixes are', () => {
  const dir = fixture('fix/good');
  cpSync(`${dir}/docs/3-double-charge`, `${dir}/docs/4-second-charge`, { recursive: true });
  const r = sdlc(dir, 'fix', 'status');
  assert.equal(r.code, 2);
  assert.match(r.all, /^several fixes are in flight; name one with --file:$/m);
});

test('status lists every open step', () => {
  assert.match(fxAll('status'), /^ {2}open: FS01 FR01 FG01$/m);
});

test('show prints the step header', () => {
  assert.match(fxAll('show', 'FR01'), /^- \[ \] FR01 · red · A request/m);
});

test('show prints the lines under the step', () => {
  assert.match(fxAll('show', 'FR01'), /^ {2}- reproduces: the second call/m);
});

test('show stops at the next step', () => {
  assert.doesNotMatch(fxAll('show', 'FR01'), /FG01/);
});

test('show refuses a step nothing defines', () => {
  assert.notEqual(fx('show', 'FR09').code, 0);
});

// --- start, tick

test('start writes the in-flight line', () => {
  assert.equal(fx('start', 'FG01', 'guarding', 'on', 'the', 'persisted', 'request', 'id').code, 0);
});

test('the log carries the step and the approach', () => {
  assert.match(read(LOG), /^\*\*In flight:\*\* FG01 · guarding on the persisted request id$/m);
});

test('tick with an unknown id fails', () => {
  assert.notEqual(fx('tick', 'FS01', 'FR09').code, 0);
});

test('and ticks nothing', () => {
  assert.doesNotMatch(read(FIX), /^- \[x\]/m);
});

test('tick marks the steps done', () => {
  assert.match(fxAll('tick', 'FS01', 'FR01'), /^ticked: FS01 FR01$/m);
});

test('tick empties the in-flight line', () => {
  assert.match(read(LOG), /^\*\*In flight:\*\*$/m);
});

test('a ticked step is reported, not ticked again', () => {
  assert.match(fxAll('tick', 'FS01'), /^already ticked: FS01$/m);
});

// --- block

test('block records the next run-log entry', () => {
  assert.match(fxAll('block', 'FG01', 'the symptom survives a correct fix'), /FG01 left open; recorded as RL01/);
});

test('the entry sits under Run Log', () => {
  assert.match(read(LOG), /^## Run Log$/m);
});

test('the entry names the step and the note', () => {
  assert.match(read(LOG), /^- \*\*RL01 \(FG01\):\*\* the symptom survives a correct fix$/m);
});

test('with an empty Resolved line beneath it', () => {
  assert.match(read(LOG), /^ {2}- Resolved:$/m);
});

test('block refuses an unquoted note', () => {
  assert.notEqual(fx('block', 'FG01', 'a', 'second', 'cause').code, 0);
});

test('the log block wrote still validates', () => {
  assert.equal(fx('validate', 'docs/3-double-charge').code, 0);
});

test('a Caveats section in the log still validates', () => {
  appendFileSync(LOG, '\n## Caveats\n\n- **CV01:** fix.sh refused from FG01 on. Ticks by hand.\n');
  assert.equal(fx('validate', 'docs/3-double-charge').code, 0);
});

test('and the counts are unchanged', () => {
  assert.match(fxAll('validate', 'docs/3-double-charge'), /fix.md: 3 steps, 2 attempts, 1 run-log entry, no problems/);
});

// --- attempts, task

test('attempts sums every log', () => {
  assert.equal(fxAll('attempts', 'docs/3-double-charge'), 'bug-log.md · AT01, fix-log.md · AT01–AT02');
});

test('task reports an open fix with exit 1', () => {
  assert.equal(fx('task', 'docs/3-double-charge').code, 1);
});

test("task shows the fix's count", () => {
  assert.match(fxAll('task', 'docs/3-double-charge'), /^ {2}fix\.md +2\/3 +open$/m);
});

test('task is complete once every step is ticked', () => {
  fx('tick', 'FG01');
  assert.match(fxAll('task', 'docs/3-double-charge'), /every fix complete/);
});

// --- what validate refuses

test('a file without Format: 2', () => {
  assert.match(fxAll('validate', bad('no-format-line')), /no \*\*Format:\*\* line/);
});

const duplicate = bad('duplicate-fr01');

test('a duplicate id', () => {
  assert.match(fxAll('validate', duplicate), /duplicate ID FR01/);
});

test('and the repeated id is all that is wrong', () => {
  assert.equal(nonEmptyLines(fxAll('validate', duplicate)), 1);
});

test('needs: naming a step nothing defines', () => {
  assert.match(fxAll('validate', bad('needs-names-nothing')), /FR01 names FS09, which this file defines no step for/);
});

test('a placeholder left in', () => {
  assert.match(fxAll('validate', bad('reproduces-placeholder')), /FR01.s "reproduces:" is empty or still a placeholder/);
});

test('a green step owing fixes:', () => {
  assert.match(fxAll('validate', bad('green-without-fixes')), /FG01 is a green step and owes "fixes:"/);
});

test('an Attempts section left in the fix file', () => {
  assert.match(fxAll('validate', bad('attempts-in-fix-md')), /'## Attempts' sits in the fix.md/);
});

test('a missing log', () => {
  // Used on its own, not laid over good: an overlay cannot remove the log.
  const b = fixture('fix/bad/missing-log');
  assert.match(fxAll('validate', `${b}/docs/3-double-charge/fix.md`), /no fix log at/);
});

// --- paths written with backslashes, as PowerShell and Copilot on Windows write them

/** A fresh copy of good, made a repository, and the fix script run from its top. */
function freshFix(): (...args: string[]) => string {
  const dir = fixture('fix/good');
  repo(dir);
  return (...args: string[]) => sdlc(dir, 'fix', ...args).all;
}

test('tick takes a --file written with backslashes', () => {
  assert.match(freshFix()('tick', 'FS01', '--file', String.raw`docs\3-double-charge\fix.md`), /^ticked: FS01$/m);
});

test('block names a --log written with backslashes with slashes', () => {
  const said = freshFix()('block', 'FG01', 'a note', '--log', String.raw`docs\3-double-charge\fix-log.md`);
  assert.match(said, /^FG01 left open; recorded as RL01 in docs\/3-double-charge\/fix-log\.md$/m);
});

test('validate takes a bug directory written with backslashes', () => {
  assert.match(freshFix()('validate', String.raw`docs\3-double-charge`), /fix\.md: 3 steps, 2 attempts, .*no problems/);
});

test('task finds the bug of a fix file when the command runs in a link to the repository', () => {
  const dir = fixture('fix/good');
  repo(dir);
  // A junction on Windows, a symbolic link elsewhere: git prints the repository's own path, not the link's.
  const link = `${tempDir()}/link`;
  symlinkSync(dir, link, 'junction');
  const r = captured(['fix', 'task', 'docs/3-double-charge/fix.md'], link);
  assert.equal(r.out[0], 'docs/3-double-charge', r.err.join('\n'));
});

test('a fence closed by a longer marker ends there, and the step below it is read', () => {
  const dir = fixture('fix/good');
  repo(dir);
  const file = `${dir}/docs/3-double-charge/fix.md`;
  writeFileSync(file, read(file).replace('- [ ] FG01', '```\n- [ ] FX01 · example\n````\n\n- [ ] FG01'));
  const said = sdlc(dir, 'fix', 'validate', 'docs/3-double-charge').all;
  assert.match(said, /fix\.md: 3 steps, 2 attempts, .*no problems/);
  assert.match(sdlc(dir, 'fix', 'status').all, /^ {2}open: FS01 FR01 FG01$/m);
});

test('attempts takes a bug directory written with backslashes', () => {
  assert.equal(freshFix()('attempts', String.raw`docs\3-double-charge`), 'bug-log.md · AT01, fix-log.md · AT01–AT02');
});
