// upgrade: status, show, tick, block, validate.
// The fixtures live under tests/fixtures/upgrade/; its README.md says what each one is.
// The tests run in order on one copy of good/, each seeing what the one before wrote.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, rmSync } from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';
import { nonEmptyLines } from '../support/case-files.ts';
import { read, repo, variant } from '../support/repo.ts';

const P = fixture('upgrade/good');
repo(P);
const D = `${P}/docs/3-bump-libs`;

/** Runs upgrade from inside `project`, so the upgrade is located from that repository. */
const up = (project: string, ...args: string[]) => sdlc(project, 'upgrade', ...args);
const upAll = (project: string, ...args: string[]) => up(project, ...args).all;

/** validate run on a fresh copy of good with one bad variant laid over it. */
const validateBad = (name: string) => upAll(variant('upgrade', name), 'validate');

// --- validate, the whole directory and one file

test('validate: the directory passes', () => {
  assert.equal(up(P, 'validate', 'docs/3-bump-libs').code, 0);
});

test("validate: counts upgrade.md's steps, attempt and entry", () => {
  assert.match(upAll(P, 'validate', 'docs/3-bump-libs'), /upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems/);
});

test('validate: counts module-a/steps.md too', () => {
  assert.match(upAll(P, 'validate', 'docs/3-bump-libs'),
    /module-a\/steps.md: 1 step, 0 attempts, 0 run-log entries, no problems/);
});

test('validate: one file by --file', () => {
  assert.equal(up(P, 'validate', '--file', 'docs/3-bump-libs/module-a/steps.md').code, 0);
});

// --- status

test('status: done over total of the upgrade.md found under docs/', () => {
  assert.match(upAll(P, 'status'), /^ {2}1\/4$/m);
});

test('status: open ids exclude the ticked and the abandoned', () => {
  assert.match(upAll(P, 'status'), /^ {2}open: UP01 UP03$/m);
});

test('status: the abandoned step is listed apart', () => {
  assert.match(upAll(P, 'status'), /^ {2}abandoned: UP04$/m);
});

test('status: a positional path names the module file', () => {
  assert.match(upAll(P, 'status', 'docs/3-bump-libs/module-a/steps.md'), /^ {2}0\/1/m);
});

// --- show

test('show: prints the header', () => {
  assert.match(upAll(P, 'show', 'UP03'), /^- \[ \] UP03 · migrate/m);
});

test('show: prints the lines indented under it', () => {
  assert.match(upAll(P, 'show', 'UP03'), /change: .* · application.yml/);
});

test('show: stops at the next step', () => {
  assert.doesNotMatch(upAll(P, 'show', 'UP03'), /UP04/);
});

test('show: several ids are separated by one blank line', () => {
  const blank = upAll(P, 'show', 'UP01', 'UP02').split('\n').filter((l) => l === '');
  assert.equal(blank.length, 1);
});

test('show: an unknown id fails', () => {
  assert.notEqual(up(P, 'show', 'UP99').code, 0);
});

// --- tick

test('tick: reports what it ticked', () => {
  assert.match(upAll(P, 'tick', 'UP01'), /^ticked: UP01$/m);
});

test('tick: writes the box', () => {
  assert.match(read(`${D}/upgrade.md`), /^- \[x\] UP01 /m);
});

test('tick: one already ticked is reported and left', () => {
  assert.match(upAll(P, 'tick', 'UP02'), /^already ticked: UP02$/m);
});

test('tick: an unknown id in the batch fails', () => {
  assert.notEqual(up(P, 'tick', 'UP03', 'UP99').code, 0);
});

test('tick: and ticks nothing of the batch', () => {
  assert.match(read(`${D}/upgrade.md`), /^- \[ \] UP03 /m);
});

// --- block

test('block: numbers the entry after the last one', () => {
  const out = upAll(P, 'block', 'UP03', 'waiting on a fixed release of the client · see notes.md');
  assert.match(out,/recorded as RL02 in docs\/3-bump-libs\/upgrade-log.md/);
});

test('block: appends the note to the Run Log', () => {
  assert.match(read(`${D}/upgrade-log.md`),
    /^- \*\*RL02 \(UP03\):\*\* waiting on a fixed release of the client · see notes.md$/m);
});

test('block: with an empty Resolved line', () => {
  const lines = read(`${D}/upgrade-log.md`).replace(/\n$/, '').split('\n');
  assert.match(lines.at(-1) ?? '', /^ {2}- Resolved:$/);
});

test('block: leaves the step open', () => {
  assert.match(read(`${D}/upgrade.md`), /^- \[ \] UP03 /m);
});

test('block: creates the Run Log where the log has none', () => {
  up(P, 'block', 'UP05', "the module's lock file is stale", 'docs/3-bump-libs/module-a/steps.md');
  assert.match(read(`${D}/module-a/steps-log.md`), /^## Run Log$/m);
});

test('block: as RL01', () => {
  assert.match(read(`${D}/module-a/steps-log.md`), /^- \*\*RL01 \(UP05\):\*\* the module/m);
});

test('block: the logs still validate', () => {
  assert.equal(up(P, 'validate', 'docs/3-bump-libs').code, 0);
});

test('caveats: a Caveats section in the log still validates', () => {
  appendFileSync(`${D}/module-a/steps-log.md`, '\n## Caveats\n\n- **CV01:** upgrade.sh refused from UP05 on. Ticks by hand.\n');
  assert.equal(up(P, 'validate', 'docs/3-bump-libs').code, 0);
});

test('caveats: the counts are unchanged', () => {
  assert.match(upAll(P, 'validate', 'docs/3-bump-libs'),
    /module-a\/steps.md: 1 step, 0 attempts, 1 run-log entry, no problems/);
});

test('block: an unknown id fails', () => {
  assert.notEqual(up(P, 'block', 'UP99', 'note').code, 0);
});

test('block: a note in several words is bad usage', () => {
  assert.notEqual(up(P, 'block', 'UP03', 'waiting', 'on', 'a', 'release').code, 0);
});

// --- validate refuses a broken file. Each variant is good/ with one bad/ file laid over it.

test('validate: a file without **Format:** 2 is refused', () => {
  assert.match(validateBad('no-format-line'), /no \*\*Format:\*\* line/);
});

test('validate: another format number is refused', () => {
  assert.match(validateBad('format-1'), /\*\*Format:\*\* 1, and this plugin reads format 2/);
});

test('validate: a duplicate UP id', () => {
  assert.match(validateBad('duplicate-up01'), /duplicate ID UP01 \(first at line/);
});

test('validate: needs: naming nothing', () => {
  assert.match(validateBad('needs-names-nothing'), /UP03 names UP77, which no step defines/);
});

test('validate: a placeholder left in', () => {
  assert.match(validateBad('guide-placeholder'), /UP02.s "guide:" is empty or still a placeholder/);
});

test('validate: a change: naming no place', () => {
  assert.match(validateBad('change-without-place'), /UP03.s "change:" names no place/);
});

const changeOnBump = variant('upgrade', 'change-on-bump');

test('validate: a bump cannot carry change:', () => {
  assert.match(upAll(changeOnBump, 'validate'), /UP02 is a bump step and cannot carry "change:"/);
});

test("validate: and the bump's change: is all that is wrong", () => {
  assert.equal(nonEmptyLines(upAll(changeOnBump, 'validate')), 1);
});

test('validate: a Run Log in the steps file', () => {
  assert.match(validateBad('run-log-in-steps'), /'## Run Log' sits in the upgrade.md/);
});

const missingLog = variant('upgrade', 'missing-log');
rmSync(`${missingLog}/docs/3-bump-libs/upgrade-log.md`);

test('validate: a missing log', () => {
  assert.match(upAll(missingLog, 'validate'), /no upgrade log at docs\/3-bump-libs\/upgrade-log.md/);
});

test('block: refuses without a log', () => {
  assert.notEqual(up(missingLog, 'block', 'UP01', 'note').code, 0);
});

const unclosedFence = variant('upgrade', 'unclosed-fence');

test('status: an unclosed fence in the log is refused', () => {
  assert.notEqual(up(unclosedFence, 'status').code, 0);
});

test('validate: names the line the fence opened at', () => {
  assert.match(upAll(unclosedFence, 'validate'), /upgrade-log.md:19: a fenced block opened here never closes/);
});

test('validate: a kept-back entry owes Would unblock:', () => {
  assert.match(validateBad('kept-back-without-unblock'), /RL02 is kept back and owes "Would unblock:"/);
});

// --- usage

test('an unknown command exits 2', () => {
  assert.equal(up(P, 'frobnicate').code, 2);
});

test('no command exits 2', () => {
  assert.equal(up(P).code, 2);
});
