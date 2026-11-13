// rework: every subcommand on a two-file rework (rework.md above mod/steps.md), the happy path first and
// then each failure validate guards. Fixtures live under tests/fixtures/rework/.
// Every test works on a copy of its own. Where it reads what a tick, a block or an edit leaves behind, it
// makes that change on its copy first, so it runs alone or in any order.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { captured } from '../../../plugin/scripts/src/main.ts';
import { fixture, sdlc } from '../helpers.ts';
import { read, repo, tempDir, variant } from '../support/repo.ts';

/** A fresh copy of `dir`, which no test changes. */
function copyOf(dir: string): string {
  const copy = tempDir();
  cpSync(dir, copy, { recursive: true });
  return copy;
}

// The sound rework, made a repository once. Each test takes a copy.
const GOOD_ONCE = fixture('rework/good');
repo(GOOD_ONCE);
const SF = 'docs/3-widget/mod/steps.md';
const steps = (project: string) => `${project}/${SF}`;
const log = (project: string) => `${project}/docs/3-widget/mod/steps-log.md`;
const good = () => copyOf(GOOD_ONCE);

/** Runs rework from inside `project`, where the rework is located from the repository's top. */
const rw = (project: string, ...args: string[]) => sdlc(project, 'rework', ...args);
const rwAll = (project: string, ...args: string[]) => rw(project, ...args).all;

/** Runs rework from `cwd`, anywhere in a repository: its exit code, and stdout and stderr together. */
function rwFrom(cwd: string, ...args: string[]): { code: number; all: string } {
  const r = captured(['rework', ...args], cwd);
  return { code: r.code, all: [...r.out, ...r.err].join('\n') };
}

/** Replaces the first match of `from` in the file, as a one-line `sed s///` does. */
function replaceIn(path: string, from: string | RegExp, to: string): void {
  const before = read(path);
  const after = before.replace(from, to);
  assert.notEqual(after, before, `the edit of ${path} by ${from} matched nothing`);
  writeFileSync(path, after);
}

/** Replaces the first line equal to `old`; with `keep`, keeps it and adds `line` after it. */
function replaceFirstLine(path: string, old: string, line: string, keep = false): void {
  const lines = read(path).split('\n');
  const i = lines.indexOf(old);
  assert.notEqual(i, -1, `no line of ${path} is ${old}`);
  lines.splice(i, 1, ...(keep ? [old, line] : [line]));
  writeFileSync(path, lines.join('\n'));
}

/** A copy of the sound rework with WK01 ticked. */
function ticked(): string {
  const dir = good();
  rw(dir, 'tick', 'WK01', SF);
  return dir;
}

/** A ticked copy with WK03 blocked: RL01 in the log. */
function blockedOnce(): string {
  const dir = ticked();
  rw(dir, 'block', 'WK03', 'waiting on the db, see notes.md', SF);
  return dir;
}

/** A ticked copy with WK03 and then WK01 blocked: RL01 and RL02 in the log. */
function blockedTwice(): string {
  const dir = blockedOnce();
  rw(dir, 'block', 'WK01', 'second note', SF);
  return dir;
}

const CAVEATS = '\n## Caveats\n\n- **CV01:** rework.sh refused from WK01 on. Ticks by hand.\n';

// --- validate and status on a sound rework

test('validate of the rework directory passes', () => {
  assert.equal(rw(good(), 'validate', 'docs/3-widget').code, 0);
});

test("validate counts the module's steps", () => {
  assert.match(rwAll(good(), 'validate', 'docs/3-widget'), /steps\.md: 4 steps, 0 run-log entries, no problems/);
});

test("validate counts rework.md's zero steps as no fault", () => {
  assert.match(rwAll(good(), 'validate', 'docs/3-widget'), /rework\.md: 0 steps, 0 run-log entries, no problems/);
});

test('status counts the ticked step', () => {
  assert.match(rwAll(good(), 'status', SF), /^ {2}1\/4$/m);
});

test('status lists the open ids', () => {
  assert.match(rwAll(good(), 'status', SF), /^ {2}open: WK01 WK03$/m);
});

test('status lists the abandoned id apart', () => {
  assert.match(rwAll(good(), 'status', SF), /^ {2}abandoned: WK04$/m);
});

test('status of the stepless rework.md fails', () => {
  assert.notEqual(rw(good(), 'status').code, 0);
});

test('status names the stepless file', () => {
  assert.match(rwAll(good(), 'status'), /defines no steps/);
});

// --- show

test("show prints the step's header and its block", () => {
  const expected = [
    '- [ ] WK03 · pin · enforce the layering rule',
    '  - test-files:',
    '    - `test/ArchTest.java`',
    '  - needs: WK02',
    '  - proves: removing the rule fails ArchTest',
  ].join('\n');
  assert.equal(rw(good(), 'show', 'WK03', '--file', SF).out, expected);
});

test('show separates several ids with a blank line', () => {
  const dir = good();
  const each = `${rw(dir, 'show', 'WK04', SF).out}\n\n${rw(dir, 'show', 'WK03', SF).out}`;
  assert.equal(rw(dir, 'show', 'WK04', 'WK03', SF).out, each);
});

test('show of an unknown id fails', () => {
  assert.notEqual(rw(good(), 'show', 'WK99', SF).code, 0);
});

// --- tick

test('tick with an unknown id in the batch fails', () => {
  assert.notEqual(rw(good(), 'tick', 'WK01', 'WK99', SF).code, 0);
});

test('the batch with the unknown id ticked nothing', () => {
  const dir = good();
  rw(dir, 'tick', 'WK01', 'WK99', SF);
  assert.match(read(steps(dir)), /^- \[ \] WK01/m);
});

test('tick reports what it ticked', () => {
  assert.equal(rw(good(), 'tick', 'WK01', SF).out, 'ticked: WK01');
});

test('tick marks the box in the file', () => {
  assert.match(read(steps(ticked())), /^- \[x\] WK01/m);
});

test('tick of a ticked step names it', () => {
  assert.equal(rw(ticked(), 'tick', 'WK02', SF).out, 'already ticked: WK02');
});

test('tick of a ticked step exits 0', () => {
  assert.equal(rw(ticked(), 'tick', 'WK02', SF).code, 0);
});

test('status counts the new tick', () => {
  assert.match(rw(ticked(), 'status', SF).out, /^ {2}2\/4$/m);
});

// --- block

test('block records the first entry', () => {
  assert.equal(rw(ticked(), 'block', 'WK03', 'waiting on the db, see notes.md', SF).out,
    'WK03 left open; recorded as RL01 in docs/3-widget/mod/steps-log.md');
});

test('block created the Run Log heading', () => {
  assert.match(read(log(blockedOnce())), /^## Run Log$/m);
});

test('block wrote the entry', () => {
  assert.match(read(log(blockedOnce())), /RL01 \(WK03\):\*\* waiting on the db, see notes\.md$/m);
});

test('block put an empty Resolved line beneath it', () => {
  const lines = read(log(blockedOnce())).split('\n');
  assert.equal(lines[lines.findIndex((l) => l.includes('RL01 (WK03)')) + 1], '  - Resolved:');
});

test('block leaves the step open', () => {
  assert.match(read(steps(blockedOnce())), /^- \[ \] WK03/m);
});

test('block appends the next entry below the one before', () => {
  const dir = blockedOnce();
  rw(dir, 'block', 'WK01', 'second note', SF);
  assert.equal((read(log(dir)).match(/RL0[0-9]/g) ?? []).join(' '), 'RL01 RL02');
});

test('validate counts the appended entries', () => {
  assert.match(rwAll(blockedTwice(), 'validate', SF), /2 run-log entries, no problems/);
});

test('a Caveats section in the log still validates', () => {
  const dir = blockedTwice();
  appendFileSync(log(dir), CAVEATS);
  assert.equal(rw(dir, 'validate', SF).code, 0);
});

test('and the counts are unchanged', () => {
  const dir = blockedTwice();
  appendFileSync(log(dir), CAVEATS);
  assert.match(rwAll(dir, 'validate', SF), /2 run-log entries, no problems/);
});

test('block of an unknown id fails', () => {
  assert.notEqual(rw(good(), 'block', 'WK99', 'a note', SF).code, 0);
});

test('block with an unquoted note is bad usage', () => {
  assert.notEqual(rw(good(), 'block', 'WK03', 'two', 'words').code, 0);
});

// --- usage, on the sound copy. It sits here because the variants below are broken copies, where a
// call fails whatever it is given, so a refusal there would prove nothing.

test('an unknown option exits 2', () => {
  assert.equal(rw(good(), 'status', '--flie', SF).code, 2);
});

test('and names the option', () => {
  assert.match(rwAll(good(), 'status', '--flie', SF), /^unknown option '--flie'/m);
});

test('an unknown command exits 2', () => {
  assert.equal(rw(good(), 'upcoming', SF).code, 2);
});

test('and names the command', () => {
  assert.match(rwAll(good(), 'upcoming', SF), /^unknown command 'upcoming'/m);
});

// --- what validate guards. Each variant is a fresh copy of good/ with the file from bad/<name>/ laid over it.
// Two tests may read one variant: validate and status write nothing.

const validateBad = (project: string) => rw(project, 'validate', SF);

const noFormat = variant('rework', 'no-format-line');

test('a file without a Format line fails validate', () => {
  assert.notEqual(validateBad(noFormat).code, 0);
});

test('and is reported as pre-format 2', () => {
  assert.match(validateBad(noFormat).all, /no \*\*Format:\*\* line/);
});

test('another format number is named', () => {
  assert.match(validateBad(variant('rework', 'format-1')).all, /Format:\*\* 1, and this plugin reads format 2/);
});

test('a duplicate id is reported with its first line', () => {
  assert.match(validateBad(variant('rework', 'duplicate-wk01')).all, /duplicate ID WK01 \(first at line 9\)/);
});

test('a needs: naming no step is reported', () => {
  assert.match(validateBad(variant('rework', 'needs-names-nothing')).all, /WK03 names WK77, which no step defines/);
});

test('a placeholder value is reported', () => {
  assert.match(validateBad(variant('rework', 'frozen-placeholder')).all, /WK01.s "frozen:" is empty or still a placeholder/);
});

test('a line the kind does not take is reported', () => {
  assert.match(validateBad(variant('rework', 'files-on-tests-step')).all, /WK02 is a tests step and cannot carry "files:"/);
});

test('a model: naming no tier is reported', () => {
  assert.match(validateBad(variant('rework', 'model-unknown')).all,
    /WK01.s "model:" is not one of mechanical, executing, deciding/);
});

test('an unanswered open question is reported', () => {
  assert.match(validateBad(variant('rework', 'unanswered-oq01')).all, /OQ01 has no answer/);
});

test('a missing log is reported with its path', () => {
  assert.match(rwAll(variant('rework', 'missing-log'), 'validate', 'docs/3-widget/mod/orphan.md'),
    /no rework log at docs\/3-widget\/mod\/orphan-log.md/);
});

const fence = variant('rework', 'unclosed-fence');

test('an unclosed fence refuses status', () => {
  assert.notEqual(rw(fence, 'status', SF).code, 0);
});

test('and says what was not read', () => {
  assert.match(rwAll(fence, 'status', SF), /never closes/);
});

// --- copy, switch and moved: a one-module rework whose Baseline commit holds the source. It is built once;
// each test takes a copy, with src/PriceRules.java written as the copy step left it.

const SPLIT_ONCE = tempDir();
mkdirSync(`${SPLIT_ONCE}/src`, { recursive: true });
mkdirSync(`${SPLIT_ONCE}/docs/4-split`, { recursive: true });
writeFileSync(`${SPLIT_ONCE}/src/Pricing.java`, `class Pricing {
    Rule lookup(String key) {
        Rule rule = rules.get(key);
        if (rule == null) {
            throw new MissingRule(key);
        }
        return rule;
    }
    int total() {
        return 0;
    }
    Rule fallback() {
        return Rule.NONE;
    }
}
`);
repo(SPLIT_ONCE);
const BASE = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: SPLIT_ONCE, encoding: 'utf8' }).trim();
const SPLIT = 'docs/4-split/rework.md';
writeFileSync(`${SPLIT_ONCE}/${SPLIT}`, `# Rework: split pricing

**Format:** 2
**Affected Modules:** \`mod\`
**Source:** the request
**Baseline:** ${BASE}

## Steps

- [x] WK01 · stabilize · stub PriceRules
  - files:
    - \`src/PriceRules.java\`

- [ ] WK02 · copy · copy the rule lookup and the fallback into PriceRules
  - files:
    - \`src/PriceRules.java\`
  - test-files:
    - \`test/PriceRulesTest.java\`
  - from: \`src/Pricing.java\` · 3-7
  - from: \`src/Pricing.java\` · 13-13
  - cover: \`PriceRulesTest\` · given no rule for a key, when looked up, then MissingRule is thrown
  - needs: WK01

- [ ] WK03 · switch · Pricing delegates the lookup to PriceRules
  - files:
    - \`src/Pricing.java\`
  - frozen: \`PricingTest\`
  - needs: WK02
`);
writeFileSync(`${SPLIT_ONCE}/docs/4-split/rework-log.md`, '# Rework log\n');

/** A copy that re-indents the source and adds the fields its lines use. */
const COPIED = `class PriceRules {
    private final Map<String, Rule> rules;
    PriceRules(Map<String, Rule> rules) { this.rules = rules; }
    Rule lookup(String key) {
            Rule rule = rules.get(key);

            if (rule == null) {
                throw new MissingRule(key);
            }
            return rule;
    }
    Rule fallback() {
        return Rule.NONE;
    }
}
`;
/** The copy with the line of its second range rewritten. */
const SECOND_REWRITTEN = COPIED.replace('return Rule.NONE;', 'return Rule.DEFAULT;');
/** The copy with a line of its first range rewritten. */
const LINE_REWRITTEN = COPIED.replace('throw new MissingRule(key);', 'throw new MissingRule("no rule: " + key);');

/** A copy of the split rework; with `rules`, src/PriceRules.java holds it. */
function splitCopy(rules?: string): string {
  const dir = copyOf(SPLIT_ONCE);
  if (rules !== undefined) writeFileSync(priceRules(dir), rules);
  return dir;
}
const reworkFile = (dir: string) => `${dir}/${SPLIT}`;
const priceRules = (dir: string) => `${dir}/src/PriceRules.java`;
const splitAll = (dir: string, ...args: string[]) => rw(dir, ...args).all;

/** Gives WK02's needs: line a second entry. */
const needsAlso = (dir: string, entry: string) =>
  replaceIn(reworkFile(dir), '  - needs: WK01', `  - needs: WK01, ${entry}`);

/** Takes WK02's test-files: away. */
const dropTestFiles = (dir: string) =>
  replaceIn(reworkFile(dir), '  - test-files:\n    - `test/PriceRulesTest.java`\n', '');

/** A copy whose WK02 has no test-files: and a first from: with no range, and whose WK03 has no needs:. */
function noRangeCopy(): string {
  const dir = splitCopy(LINE_REWRITTEN);
  dropTestFiles(dir);
  replaceIn(reworkFile(dir), '  - from: `src/Pricing.java` · 3-7', '  - from: `src/Pricing.java`');
  replaceIn(reworkFile(dir), '  - needs: WK02\n', '');
  return dir;
}

test('validate passes copy and switch steps', () => {
  assert.equal(rw(splitCopy(), 'validate', SPLIT).code, 0);
});

test('moved passes a copy that re-indents and adds the fields its lines use', () => {
  const dir = splitCopy();
  writeFileSync(priceRules(dir), COPIED);
  assert.equal(rw(dir, 'moved', 'WK02', SPLIT).code, 0);
});

test('and counts the lines of the first range', () => {
  assert.match(rw(splitCopy(COPIED), 'moved', 'WK02', SPLIT).out,
    /WK02: all 5 lines of src\/Pricing.java 3-7 found in order/);
});

test('and of the second', () => {
  assert.match(rw(splitCopy(COPIED), 'moved', 'WK02', SPLIT).out,
    /WK02: all 1 lines of src\/Pricing.java 13-13 found in order/);
});

test('moved fails a copy whose second range was rewritten', () => {
  const dir = splitCopy(COPIED);
  replaceIn(priceRules(dir), 'return Rule.NONE;', 'return Rule.DEFAULT;');
  assert.notEqual(rw(dir, 'moved', 'WK02', SPLIT).code, 0);
});

test('and names the line it lost there', () => {
  assert.match(splitAll(splitCopy(SECOND_REWRITTEN), 'moved', 'WK02', SPLIT),
    /src\/Pricing.java:13: return Rule.NONE;/);
});

test('moved fails a copy with a rewritten line', () => {
  const dir = splitCopy(SECOND_REWRITTEN);
  replaceIn(priceRules(dir), 'return Rule.DEFAULT;', 'return Rule.NONE;');
  replaceIn(priceRules(dir), 'throw new MissingRule(key);', 'throw new MissingRule("no rule: " + key);');
  assert.notEqual(rw(dir, 'moved', 'WK02', SPLIT).code, 0);
});

test('and names the source line it lost', () => {
  assert.match(splitAll(splitCopy(LINE_REWRITTEN), 'moved', 'WK02', SPLIT),
    /src\/Pricing.java:5: throw new MissingRule\(key\);/);
});

test('moved refuses a step that is not a copy', () => {
  assert.notEqual(rw(splitCopy(LINE_REWRITTEN), 'moved', 'WK03', SPLIT).code, 0);
});

test('moved reads a steps file with CRLF line ends', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  writeFileSync(reworkFile(dir), read(reworkFile(dir)).replace(/\n/g, '\r\n'));
  assert.match(splitAll(dir, 'moved', 'WK02', SPLIT), /src\/Pricing.java:5: throw new MissingRule\(key\);/);
});

test('moved takes the SHA from a Baseline written after a word', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  replaceIn(reworkFile(dir), /^\*\*Baseline:\*\* /m, '**Baseline:** commit ');
  assert.match(splitAll(dir, 'moved', 'WK02', SPLIT), /src\/Pricing.java:5: throw/);
});

// A module's steps file nested deeper than one directory still finds rework.md above it.

/** Writes WK02 alone into docs/4-split/services/api/steps.md, with its log. */
function nestWK02(dir: string): void {
  const lines = read(reworkFile(dir)).split('\n');
  const wk02 = lines.slice(lines.indexOf('- [ ] WK02 · copy · copy the rule lookup and the fallback into PriceRules'));
  const block = wk02.slice(0, wk02.indexOf('  - needs: WK01') + 1);
  mkdirSync(`${dir}/docs/4-split/services/api`, { recursive: true });
  writeFileSync(`${dir}/docs/4-split/services/api/steps.md`, `# Steps: api\n\n**Format:** 2\n\n${block.join('\n')}\n`);
  writeFileSync(`${dir}/docs/4-split/services/api/steps-log.md`, '# Steps log\n');
}

test('moved finds the Baseline above a nested module', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  nestWK02(dir);
  const nested = splitAll(dir, 'moved', 'WK02', 'docs/4-split/services/api/steps.md');
  assert.doesNotMatch(nested, /no rework.md above/);
});

test('and checks the copy there', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  nestWK02(dir);
  const nested = splitAll(dir, 'moved', 'WK02', 'docs/4-split/services/api/steps.md');
  assert.match(nested, /src\/Pricing.java:5: throw new MissingRule\(key\);/);
});

const SPLIT_RUNS = [['docs/4-split/services/api', 'steps.md'], ['docs/4-split/services', 'api/steps.md']] as const;
for (const [from, file] of SPLIT_RUNS) {
  test(`moved finds the Baseline when run from ${from} with --file ${file}`, () => {
    const dir = splitCopy(LINE_REWRITTEN);
    nestWK02(dir);
    const r = rwFrom(`${dir}/${from}`, 'moved', 'WK02', '--file', file).all;
    assert.doesNotMatch(r, /no rework.md above/);
    assert.match(r, /src\/Pricing.java:5: throw new MissingRule\(key\);/);
  });
}

test('moved reports a range past the end of the source', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  replaceIn(reworkFile(dir), '· 13-13', '· 13-99');
  assert.match(splitAll(dir, 'moved', 'WK02', SPLIT), /src\/Pricing.java has 15 lines at the Baseline/);
});

test('a reversed from: range is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  replaceIn(reworkFile(dir), '· 13-13', '· 13-12');
  assert.match(splitAll(dir, 'validate', SPLIT), /WK02.s "from:" range ends before it starts/);
});

for (const [range, says] of [['0-3', 'range starts at line 0 - lines count from 1'], ['5-3', 'range ends before it starts']]) {
  test(`a from: range ${range} is reported by validate`, () => {
    const dir = splitCopy(LINE_REWRITTEN);
    replaceIn(reworkFile(dir), '· 13-13', `· ${range}`);
    assert.match(splitAll(dir, 'validate', SPLIT), new RegExp(`WK02.s "from:" ${says}`));
  });

  test(`moved refuses a from: range ${range} and says why`, () => {
    const dir = splitCopy(LINE_REWRITTEN);
    replaceIn(reworkFile(dir), '· 13-13', `· ${range}`);
    const r = rw(dir, 'moved', 'WK02', SPLIT);
    assert.equal(r.code, 1);
    assert.match(r.all, new RegExp(`WK02.s "from:" ${says}`));
  });
}

test("a needs: on a sibling module's steps file is reported", () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'other/steps.md · WK04');
  assert.match(splitAll(dir, 'validate', SPLIT),
    /WK02.s "needs:" names other\/steps.md - only shared\/steps.md may be needed/);
});

test('and so is one written in backticks', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, '`other/steps.md` · WK04');
  assert.match(splitAll(dir, 'validate', SPLIT), /names other\/steps.md - only shared\/steps.md may be needed/);
});

test('a needs: merely mentioning a file is not', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'WK01 once the README.md example is fixed');
  assert.doesNotMatch(splitAll(dir, 'validate', SPLIT), /only shared\/steps.md may be needed/);
});

test('a needs: on shared/steps.md is not', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'shared/steps.md · WK04');
  assert.doesNotMatch(splitAll(dir, 'validate', SPLIT), /only shared\/steps.md may be needed/);
});

test('a step before a copy that edits its source is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'shared/steps.md · WK04');
  replaceFirstLine(reworkFile(dir), '    - `src/PriceRules.java`', '    - `src/Pricing.java`', true);
  assert.match(splitAll(dir, 'validate', SPLIT), /WK01 edits src\/Pricing.java, which WK02 copies from/);
});

test('a switch after the copy is not', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'shared/steps.md · WK04');
  replaceFirstLine(reworkFile(dir), '    - `src/PriceRules.java`', '    - `src/Pricing.java`', true);
  assert.doesNotMatch(splitAll(dir, 'validate', SPLIT), /WK03 edits/);
});

test('a copy into its own source file is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'shared/steps.md · WK04');
  replaceFirstLine(reworkFile(dir), '    - `src/PriceRules.java`', '    - `src/Pricing.java`');
  replaceFirstLine(reworkFile(dir), '    - `src/PriceRules.java`', '    - `src/Pricing.java`');
  assert.match(splitAll(dir, 'validate', SPLIT), /WK02 copies from src\/Pricing.java into the same file/);
});

test('a copy with no needs: is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  needsAlso(dir, 'shared/steps.md · WK04');
  replaceIn(reworkFile(dir), ', shared/steps.md · WK04', '');
  replaceIn(reworkFile(dir), /^ {2}- needs: WK01$/m, '  - after: WK01');
  assert.match(splitAll(dir, 'validate', SPLIT), /WK02 is a copy step and owes "needs:"/);
});

test('a copy with a cover and no test-files: is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  dropTestFiles(dir);
  assert.match(splitAll(dir, 'validate', SPLIT), /WK02 is a copy step with a cover and owes "test-files:"/);
});

test('a from: with no line range is reported', () => {
  const dir = splitCopy(LINE_REWRITTEN);
  dropTestFiles(dir);
  replaceIn(reworkFile(dir), '  - from: `src/Pricing.java` · 3-7', '  - from: `src/Pricing.java`');
  replaceIn(reworkFile(dir), '  - needs: WK02\n', '');
  const noRange = splitAll(dir, 'validate', SPLIT);
  assert.match(noRange, /WK02.s "from:" names no line range/);
});

test('a switch with no needs: is reported', () => {
  assert.match(splitAll(noRangeCopy(), 'validate', SPLIT), /WK03 is a switch step and owes "needs:"/);
});

test('moved refuses a from: with no line range', () => {
  assert.notEqual(rw(noRangeCopy(), 'moved', 'WK02', SPLIT).code, 0);
});

test('and says so: no line range', () => {
  assert.match(splitAll(noRangeCopy(), 'moved', 'WK02', SPLIT), /WK02: from: .* names no line range/);
});

test('moved refuses a copy with no from: line', () => {
  const dir = noRangeCopy();
  writeFileSync(reworkFile(dir), read(reworkFile(dir)).replace(/^ {2}- from:.*\n/gm, ''));
  assert.notEqual(rw(dir, 'moved', 'WK02', SPLIT).code, 0);
});

test('and says so: no from: line', () => {
  const dir = noRangeCopy();
  writeFileSync(reworkFile(dir), read(reworkFile(dir)).replace(/^ {2}- from:.*\n/gm, ''));
  assert.match(splitAll(dir, 'moved', 'WK02', SPLIT), /WK02 names no from: line/);
});

// --- moved on a repository of its own: a byte order mark on one side, and a rework.md above the repository

const CLASS = 'class A {\n    int x;\n}\n';
const MOD_STEPS = 'docs/1-copy/mod/steps.md';

/**
 * A repository at <parent>/repo whose Baseline holds src/A.java as `source`, and whose mod/steps.md copies its
 * lines 1-3 into src/B.java, written as `copy`. rework.md sits above mod/, or with `above`, in <parent>.
 */
function copyRepo(source: string, copy: string, above = false): { parent: string; dir: string } {
  const parent = tempDir();
  const dir = `${parent}/repo`;
  mkdirSync(`${dir}/src`, { recursive: true });
  mkdirSync(`${dir}/docs/1-copy/mod`, { recursive: true });
  writeFileSync(`${dir}/src/A.java`, source);
  repo(dir);
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFileSync(`${above ? parent : `${dir}/docs/1-copy`}/rework.md`, `# Rework: copy A

**Format:** 2
**Baseline:** ${base}
`);
  writeFileSync(`${dir}/${MOD_STEPS}`, `# Steps: mod

**Format:** 2

- [ ] WK01 · copy · copy A into B
  - files:
    - \`src/B.java\`
  - from: \`src/A.java\` · 1-3
  - cover: none
  - needs: none
`);
  writeFileSync(`${dir}/src/B.java`, copy);
  return { parent, dir };
}

test('moved passes a copy whose source at the Baseline starts with a byte order mark', () => {
  const r = rw(copyRepo(`\uFEFF${CLASS}`, CLASS).dir, 'moved', 'WK01', MOD_STEPS);
  assert.equal(r.code, 0, r.all);
});

test('moved passes a copy that starts with a byte order mark when its source does not', () => {
  const r = rw(copyRepo(CLASS, `\uFEFF${CLASS}`).dir, 'moved', 'WK01', MOD_STEPS);
  assert.equal(r.code, 0, r.all);
});

test('moved reads no rework.md above the repository when the steps file is reached through a link', () => {
  const { parent, dir } = copyRepo(CLASS, CLASS, true);
  const link = `${tempDir()}/link`;
  symlinkSync(parent, link, 'junction');
  const r = rwFrom(dir, 'moved', 'WK01', '--file', `${link}/repo/${MOD_STEPS}`);
  assert.equal(r.code, 3, r.all);
  assert.match(r.all, /no rework.md above .*steps.md to read the Baseline from/);
});

test('moved reads no rework.md above the repository when the steps file spells the drive in lower case', {
  skip: process.platform !== 'win32',
}, () => {
  const { parent, dir } = copyRepo(CLASS, CLASS, true);
  const r = rwFrom(dir, 'moved', 'WK01', '--file', `${parent.toLowerCase()}/repo/${MOD_STEPS}`);
  assert.equal(r.code, 3, r.all);
  assert.match(r.all, /no rework.md above .*steps.md to read the Baseline from/);
});

test('moved refuses a steps file outside the repository, beside a rework.md of its own', () => {
  const { dir } = copyRepo(CLASS, CLASS);
  const away = tempDir();
  copyFileSync(`${dir}/docs/1-copy/rework.md`, `${away}/rework.md`);
  copyFileSync(`${dir}/${MOD_STEPS}`, `${away}/steps.md`);
  const r = rwFrom(dir, 'moved', 'WK01', '--file', `${away}/steps.md`);
  assert.equal(r.code, 3, r.all);
  assert.match(r.all, /steps.md is outside the repository/);
});

// A one-file rework: rework.md in <parent>, above the repository, holds the copy step itself.
for (const spelling of ['absolute', 'relative']) {
  test(`moved refuses a rework.md outside the repository, named by its ${spelling} path`, () => {
    const { parent, dir } = copyRepo(CLASS, CLASS, true);
    const step = read(`${dir}/${MOD_STEPS}`).replace(/^[^]*?(?=- \[ \])/, '');
    appendFileSync(`${parent}/rework.md`, `\n${step}`);
    const file = spelling === 'absolute' ? `${parent}/rework.md` : '../rework.md';
    const r = rwFrom(dir, 'moved', 'WK01', '--file', file);
    assert.equal(r.code, 3, r.all);
    assert.match(r.all, /rework.md is outside the repository/);
  });
}

// --- a name every plain object inherits is no kind and no line

const INHERITED = ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty'];

for (const name of INHERITED) {
  test(`a step of kind ${name} is reported as an unknown kind, with file and line`, () => {
    const dir = fixture('rework/good');
    replaceIn(`${dir}/${SF}`, 'WK04 · inline ·', `WK04 · ${name} ·`);
    const r = rw(dir, 'validate', SF);
    assert.equal(r.code, 1);
    assert.match(r.out, new RegExp(`steps\\.md:31: WK04 has no recognized kind \\(got "${name}"\\)`));
  });

  // A label with an underscore is no field line at all: "__proto__:" reads as prose under the step.
  if (name.includes('_')) continue;
  test(`a line named ${name} under a step is reported as an unknown line`, () => {
    const dir = fixture('rework/good');
    replaceIn(`${dir}/${SF}`, '  - runs: `DTest`', `  - runs: \`DTest\`\n  - ${name}: x`);
    const r = rw(dir, 'validate', SF);
    assert.equal(r.code, 1);
    assert.match(r.out, new RegExp(`steps\\.md:35: WK04 carries an unknown line "${name}:"`));
  });
}
