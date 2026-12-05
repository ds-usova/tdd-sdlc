// Command lines fix, rework and upgrade share, pinned as they behave: which complaint wins when several apply,
// where help is printed, where a path given positionally goes, and when the format's guard speaks.
// Each case runs on its own copy of the format's good fixture. Beside its steps file the copy holds other.md, a
// copy under another name; empty.md, with no steps; and fenced.md, with a fence that never closes.
// The command lines plan, design and findings read on their own are pinned the same way, at the end.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fix } from '../../../plugin/scripts/src/formats/fix.ts';
import { rework } from '../../../plugin/scripts/src/formats/rework.ts';
import { upgrade } from '../../../plugin/scripts/src/formats/upgrade.ts';
import { fixture, sdlc } from '../helpers.ts';
import { read } from '../support/repo.ts';

type Script = 'fix' | 'rework' | 'upgrade';

const STEPS: Record<Script, string> = {
  fix: 'docs/3-double-charge/fix.md',
  rework: 'docs/3-widget/mod/steps.md',
  upgrade: 'docs/3-bump-libs/upgrade.md',
};
const USAGE: Record<Script, string> = { fix: fix.usage, rework: rework.usage, upgrade: upgrade.usage };

function setUp(script: Script): string {
  const dir = fixture(`${script}/good`);
  const steps = `${dir}/${STEPS[script]}`;
  const d = dirname(steps);
  copyFileSync(steps, `${d}/other.md`);
  writeFileSync(`${d}/empty.md`, '# Empty\n');
  writeFileSync(`${d}/fenced.md`, `${read(steps)}\n\`\`\`\nnever closed\n`);
  return dir;
}

/** The arguments after the script's name, the exit code, and stdout and stderr as printed; <usage> is the usage. */
type Case = [argv: string[], code: number, all: string];

const CASES: Record<Script, Case[]> = {
  fix: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['nonsense', '--help'], 0, '<usage>'],
    [['nonsense', '--file'], 2, '--file needs a path'],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['--help', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['-h', 'status'], 0, '<usage>'],
    [['--bogus'], 2, "unknown command '--bogus' (try --help)"],
    [['--file', 'docs/3-double-charge/fix.md'], 2, "unknown command '--file' (try --help)"],
    [['status'], 0, `<dir>/docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--help'], 0, '<usage>'],
    [['status', '-h', '--bogus'], 0, '<usage>'],
    [['status', '--bogus', '-h'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '-x'], 0, `<dir>/docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--file'], 2, '--file needs a path'],
    [['status', '--log'], 2, '--log needs a path'],
    [['status', '--file', 'docs/3-double-charge/fix.md', '--log'], 2, '--log needs a path'],
    [['status', '--file', '--log', 'docs/3-double-charge/fix-log.md'], 1,
      'docs/3-double-charge/fix-log.md defines no steps'],
    [['status', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['status', '--bogus', '--file', 'docs/nope.md'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--help'], 0, '<usage>'],
    [['status', '--file', 'docs/3-double-charge'], 2, 'no such file: docs/3-double-charge'],
    [['status', 'docs/3-double-charge'], 0, `<dir>/docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', 'docs/3-double-charge/fix.md'], 0, `docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', 'docs/3-double-charge/fix.md', 'extra'], 0, `docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', 'extra'], 0, `<dir>/docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--log', 'docs/3-double-charge'], 2, '--log takes one file'],
    [['status', '--log', 'docs/3-double-charge', '--help'], 2, '--log takes one file'],
    [['status', '--help', '--log', 'docs/3-double-charge'], 0, '<usage>'],
    [['status', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 0, `docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--log', 'docs/3-double-charge/fix-log.md', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 0,
      `docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--file', 'docs/3-double-charge/bug.md', '--file', 'docs/3-double-charge/fix.md'], 0,
      `docs/3-double-charge/fix.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--file', 'docs/3-double-charge/fix.md', 'docs/3-double-charge/bug.md'], 1,
      'docs/3-double-charge/bug.md defines no steps'],
    [['status', '--file', 'docs/3-double-charge/empty.md'], 1, 'docs/3-double-charge/empty.md defines no steps'],
    [['status', '--file', 'docs/3-double-charge/other.md'], 0,
      `note: docs/3-double-charge/other.md is neither fix.md nor bug.md, and is read as one anyway
docs/3-double-charge/other.md
  0/3
  open: FS01 FR01 FG01`],
    [['status', '--file', 'docs/3-double-charge/fenced.md'], 1,
      `docs/3-double-charge/fenced.md:32: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['status', '--file', 'docs/3-double-charge/empty.md', '--log', 'docs/3-double-charge'], 2, '--log takes one file'],
    [['validate'], 0, '<dir>/docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems'],
    [['validate', 'docs/3-double-charge'], 0,
      `docs/3-double-charge/bug.md: 0 steps, 1 attempt, 0 run-log entries, no problems
docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems`],
    [['validate', 'docs/3-double-charge/fix.md'], 0,
      'docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems'],
    [['validate', 'docs/nope'], 2, 'no such file or directory: docs/nope'],
    [['validate', 'docs/3-double-charge/fix.md', '--file', 'docs/3-double-charge/bug.md'], 0,
      'docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems'],
    [['validate', '--file', 'docs/3-double-charge/bug.md', 'docs/3-double-charge/fix.md'], 0,
      'docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems'],
    [['validate', 'docs/3-double-charge', '--log', 'docs/3-double-charge/fix-log.md'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', '--log', 'docs/3-double-charge/fix-log.md', 'docs/3-double-charge'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', 'docs/3-double-charge/fix.md', 'extra'], 0,
      'docs/3-double-charge/fix.md: 3 steps, 2 attempts, 0 run-log entries, no problems'],
    [['validate', 'extra', 'docs/3-double-charge/fix.md'], 2, 'no such file or directory: extra'],
    [['validate', 'docs/nope', '--file', 'docs/3-double-charge/fix.md'], 2, 'no such file or directory: docs/nope'],
    [['validate', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['validate', '--file', 'docs/3-double-charge'], 2, 'no such file: docs/3-double-charge'],
    [['validate', '--file', 'docs/3-double-charge/fix.md', '--log', 'docs/nope-log.md'], 1,
      'no fix log at docs/nope-log.md - the attempts and the run log live there'],
    [['validate', 'docs/3-double-charge/other.md'], 1,
      `note: docs/3-double-charge/other.md is neither fix.md nor bug.md, and is read as one anyway
no fix log at docs/3-double-charge/other-log.md - the attempts and the run log live there`],
    [['validate', 'docs/3-double-charge/empty.md'], 1,
      `note: docs/3-double-charge/empty.md is neither fix.md nor bug.md, and is read as one anyway
docs/3-double-charge/empty.md: no steps - is this a fix file?
docs/3-double-charge/empty.md: no **Format:** line - written before format 2 (ids were one letter: D3, B7). Migrate the ids by hand and add "**Format:** 2" under the title, or archive it as it is
no fix log at docs/3-double-charge/empty-log.md - the attempts and the run log live there`],
    [['validate', 'docs/3-double-charge/fenced.md'], 1,
      `note: docs/3-double-charge/fenced.md is neither fix.md nor bug.md, and is read as one anyway
docs/3-double-charge/fenced.md:32: a fenced block opened here never closes
no fix log at docs/3-double-charge/fenced-log.md - the attempts and the run log live there`],
    [['validate', '--bogus', 'docs/nope'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/nope', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/3-double-charge', '--help'], 0, '<usage>'],
    [['show'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/3-double-charge/fix.md'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/nope.md'], 2, 'show needs at least one ID'],
    [['show', 'FS01'], 0, `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'FS01', 'FR01', '--file', 'docs/3-double-charge/fix.md'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\`

- [ ] FR01 · red · A request with two children is charged twice
  - test-files:
    - \`billing/src/test/ChargeTest.java\`
  - reproduces: the second call charges the account twice
  - runs: \`ChargeTest#chargesOnce\`
  - needs: FS01`],
    [['show', 'FS01', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\`

- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'ZZ99', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['show', 'FS01', 'ZZ99', '--file', 'docs/3-double-charge/fix.md'], 1,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\`
no such step: ZZ99`],
    [['show', 'ZZ99', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['show', 'FS01', 'docs/3-double-charge/fix.md'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'docs/3-double-charge/fix.md', 'FS01'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'docs/3-double-charge/fix.md'], 2, 'show needs at least one ID'],
    [['show', 'FS01', '--file', 'docs/3-double-charge/other.md'], 0,
      `note: docs/3-double-charge/other.md is neither fix.md nor bug.md, and is read as one anyway
- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'FS01', '--file', 'docs/3-double-charge/empty.md'], 1,
      `note: docs/3-double-charge/empty.md is neither fix.md nor bug.md, and is read as one anyway
no such step: FS01`],
    [['show', 'FS01', '--file', 'docs/3-double-charge/fenced.md'], 1,
      `docs/3-double-charge/fenced.md:32: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['show', 'FS01', '--log', 'docs/3-double-charge'], 2, '--log takes one file'],
    [['show', 'FS01', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 0,
      `- [ ] FS01 · stabilize · Add a builder for a request with two children
  - test-files:
    - \`billing/src/test/RequestBuilder.java\``],
    [['show', 'FS01', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['tick'], 2, 'tick needs at least one ID'],
    [['tick', '--file', 'docs/nope.md'], 2, 'tick needs at least one ID'],
    [['tick', 'ZZ99', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['tick', 'FS01', 'ZZ99', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['tick', 'FS01', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 0, 'ticked: FS01 FS01'],
    [['tick', 'FS01', 'FR01', '--file', 'docs/3-double-charge/fix.md'], 0, 'ticked: FS01 FR01'],
    [['tick', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 0, 'ticked: FS01'],
    [['tick', 'FS01', 'docs/3-double-charge/fix.md'], 0, 'ticked: FS01'],
    [['tick', 'FS01'], 0, 'ticked: FS01'],
    [['tick', 'FS01', '--file', 'docs/3-double-charge/other.md'], 1,
      'docs/3-double-charge/other.md is not a fix.md - other.md belongs to another format'],
    [['tick', 'FS01', '--file', 'docs/3-double-charge/empty.md'], 1,
      'docs/3-double-charge/empty.md is not a fix.md - empty.md belongs to another format'],
    [['tick', 'FS01', '--file', 'docs/3-double-charge/fenced.md'], 1,
      `docs/3-double-charge/fenced.md:32: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['tick', 'FS01', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['tick', 'ZZ99', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['block'], 2, 'block needs at least one ID'],
    [['block', 'FS01'], 2, 'block needs a step ID and a note'],
    [['block', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 2, 'block needs a step ID and a note'],
    [['block', 'FS01', 'note', 'extra', '--file', 'docs/3-double-charge/fix.md'], 2,
      'block takes one ID and one note - quote the note'],
    [['block', 'ZZ99', 'note', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['block', 'FS01', 'note', '--file', 'docs/3-double-charge/fix.md'], 0,
      'FS01 left open; recorded as RL01 in docs/3-double-charge/fix-log.md'],
    [['block', 'FS01', 'docs/3-double-charge/fix.md'], 0,
      'FS01 left open; recorded as RL01 in docs/3-double-charge/fix-log.md'],
    [['block', 'FS01', 'note', 'docs/3-double-charge/fix.md'], 0,
      'FS01 left open; recorded as RL01 in docs/3-double-charge/fix-log.md'],
    [['block', 'FS01', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['block', 'ZZ99', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['block', 'FS01', 'note', '--file', 'docs/3-double-charge/other.md'], 1,
      'docs/3-double-charge/other.md is not a fix.md - other.md belongs to another format'],
    [['block', 'FS01', 'note', '--file', 'docs/3-double-charge/fenced.md'], 1,
      `docs/3-double-charge/fenced.md:32: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['block', '--file', 'docs/nope.md'], 2, 'block needs at least one ID'],
    [['block', 'FS01', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['block', 'FS01', 'note', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['start'], 2, 'start needs at least one ID'],
    [['start', 'FS01'], 2, 'start needs what is being tried, in a clause, after the ID'],
    [['start', 'FS01', '--file', 'docs/3-double-charge/fix.md'], 2,
      'start needs what is being tried, in a clause, after the ID'],
    [['start', 'FS01', 'trying', 'x', '--file', 'docs/3-double-charge/fix.md'], 0, 'in flight: FS01 · trying x'],
    [['start', 'ZZ99', 'x', '--file', 'docs/3-double-charge/fix.md'], 1, 'no such step: ZZ99'],
    [['start', 'FS01', 'x', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['start', 'ZZ99', 'x', '--log', 'docs/nope-log.md', '--file', 'docs/3-double-charge/fix.md'], 2,
      'no fix log at docs/nope-log.md - fix-bug writes it beside the file'],
    [['start', 'FS01', 'x', '--file', 'docs/3-double-charge/other.md'], 1,
      'docs/3-double-charge/other.md is not a fix.md - other.md belongs to another format'],
    [['start', '--file', 'docs/nope.md'], 2, 'start needs at least one ID'],
    [['start', 'FS01', 'x', '--file', 'docs/3-double-charge/fenced.md'], 1,
      `docs/3-double-charge/fenced.md:32: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['start', 'FS01', 'x', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['task'], 1, `docs/3-double-charge
  fix.md                               0/3    open
1 of 1 still open`],
    [['task', 'a', 'b'], 2, 'no such fix file or bug directory: a'],
    [['task', '--file', 'docs/3-double-charge/fix.md'], 1, `docs/3-double-charge
  fix.md                               0/3    open
1 of 1 still open`],
    [['task', '--file', 'docs/3-double-charge/fix.md', 'docs/3-double-charge'], 1, `docs/3-double-charge
  fix.md                               0/3    open
1 of 1 still open`],
    [['task', 'docs/3-double-charge'], 1, `docs/3-double-charge
  fix.md                               0/3    open
1 of 1 still open`],
    [['task', 'docs/3-double-charge/fix.md', 'extra'], 1, `docs/3-double-charge
  fix.md                               0/3    open
1 of 1 still open`],
    [['task', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['task', '--help'], 0, '<usage>'],
    [['task', '--log', 'docs/3-double-charge'], 2, '--log takes one file'],
    [['task', '--file'], 2, '--file needs a path'],
    [['attempts'], 2, 'attempts needs a bug directory or a fix inside one'],
    [['attempts', 'nope'], 2, 'no such fix file or bug directory: nope'],
    [['attempts', 'docs/3-double-charge/fix.md', 'extra'], 0, 'bug-log.md · AT01, fix-log.md · AT01–AT02'],
    [['attempts', '--file', 'docs/nope.md'], 2, 'no such fix file or bug directory: docs/nope.md'],
  ],
  rework: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['nonsense', '--help'], 0, '<usage>'],
    [['nonsense', '--file'], 2, '--file needs a path'],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['--help', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['-h', 'status'], 0, '<usage>'],
    [['--bogus'], 2, "unknown command '--bogus' (try --help)"],
    [['--file', 'docs/3-widget/mod/steps.md'], 2, "unknown command '--file' (try --help)"],
    [['status'], 1, '<dir>/docs/3-widget/rework.md defines no steps'],
    [['status', '--help'], 0, '<usage>'],
    [['status', '-h', '--bogus'], 0, '<usage>'],
    [['status', '--bogus', '-h'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '-x'], 1, '<dir>/docs/3-widget/rework.md defines no steps'],
    [['status', '--file'], 2, '--file needs a path'],
    [['status', '--log'], 2, '--log needs a path'],
    [['status', '--file', 'docs/3-widget/mod/steps.md', '--log'], 2, '--log needs a path'],
    [['status', '--file', '--log', 'docs/3-widget/mod/steps-log.md'], 1,
      'docs/3-widget/mod/steps-log.md defines no steps'],
    [['status', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['status', '--bogus', '--file', 'docs/nope.md'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--help'], 0, '<usage>'],
    [['status', '--file', 'docs/3-widget/mod'], 2, 'no such file: docs/3-widget/mod'],
    [['status', 'docs/3-widget/mod'], 1, '<dir>/docs/3-widget/rework.md defines no steps'],
    [['status', 'docs/3-widget/mod/steps.md'], 0, `docs/3-widget/mod/steps.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', 'docs/3-widget/mod/steps.md', 'extra'], 0, `docs/3-widget/mod/steps.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', 'extra'], 1, '<dir>/docs/3-widget/rework.md defines no steps'],
    [['status', '--log', 'docs/3-widget/mod'], 2, '--log takes one file'],
    [['status', '--log', 'docs/3-widget/mod', '--help'], 2, '--log takes one file'],
    [['status', '--help', '--log', 'docs/3-widget/mod'], 0, '<usage>'],
    [['status', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 0, `docs/3-widget/mod/steps.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', '--log', 'docs/3-widget/mod/steps-log.md', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 0,
      `docs/3-widget/mod/steps.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', '--file', 'docs/3-widget/rework.md', '--file', 'docs/3-widget/mod/steps.md'], 0,
      `docs/3-widget/mod/steps.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', '--file', 'docs/3-widget/mod/steps.md', 'docs/3-widget/rework.md'], 1,
      'docs/3-widget/rework.md defines no steps'],
    [['status', '--file', 'docs/3-widget/mod/empty.md'], 1, 'docs/3-widget/mod/empty.md defines no steps'],
    [['status', '--file', 'docs/3-widget/mod/other.md'], 0, `docs/3-widget/mod/other.md
  1/4
  open: WK01 WK03
  abandoned: WK04`],
    [['status', '--file', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['status', '--file', 'docs/3-widget/mod/empty.md', '--log', 'docs/3-widget/mod'], 2, '--log takes one file'],
    [['validate'], 0, '<dir>/docs/3-widget/rework.md: 0 steps, 0 run-log entries, no problems'],
    [['validate', 'docs/3-widget/mod'], 0, 'docs/3-widget/mod/steps.md: 4 steps, 0 run-log entries, no problems'],
    [['validate', 'docs/3-widget/mod/steps.md'], 0,
      'docs/3-widget/mod/steps.md: 4 steps, 0 run-log entries, no problems'],
    [['validate', 'docs/nope'], 2, 'no such file or directory: docs/nope'],
    [['validate', 'docs/3-widget/mod/steps.md', '--file', 'docs/3-widget/rework.md'], 0,
      'docs/3-widget/mod/steps.md: 4 steps, 0 run-log entries, no problems'],
    [['validate', '--file', 'docs/3-widget/rework.md', 'docs/3-widget/mod/steps.md'], 0,
      'docs/3-widget/mod/steps.md: 4 steps, 0 run-log entries, no problems'],
    [['validate', 'docs/3-widget/mod', '--log', 'docs/3-widget/mod/steps-log.md'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', '--log', 'docs/3-widget/mod/steps-log.md', 'docs/3-widget/mod'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', 'docs/3-widget/mod/steps.md', 'extra'], 0,
      'docs/3-widget/mod/steps.md: 4 steps, 0 run-log entries, no problems'],
    [['validate', 'extra', 'docs/3-widget/mod/steps.md'], 2, 'no such file or directory: extra'],
    [['validate', 'docs/nope', '--file', 'docs/3-widget/mod/steps.md'], 2, 'no such file or directory: docs/nope'],
    [['validate', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['validate', '--file', 'docs/3-widget/mod'], 2, 'no such file: docs/3-widget/mod'],
    [['validate', '--file', 'docs/3-widget/mod/steps.md', '--log', 'docs/nope-log.md'], 1,
      'no rework log at docs/nope-log.md - the run log lives there'],
    [['validate', 'docs/3-widget/mod/other.md'], 1,
      'no rework log at docs/3-widget/mod/other-log.md - the run log lives there'],
    [['validate', 'docs/3-widget/mod/empty.md'], 1,
      `docs/3-widget/mod/empty.md: no **Format:** line - written before format 2 (ids were one letter: D3, B7). Migrate the ids by hand and add "**Format:** 2" under the title, or archive it as it is
no rework log at docs/3-widget/mod/empty-log.md - the run log lives there`],
    [['validate', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes
no rework log at docs/3-widget/mod/fenced-log.md - the run log lives there`],
    [['validate', '--bogus', 'docs/nope'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/nope', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/3-widget/mod', '--help'], 0, '<usage>'],
    [['show'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/3-widget/mod/steps.md'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['show', 'WK01'], 1, 'no such step: WK01'],
    [['show', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 0, `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'WK01', 'WK03', '--file', 'docs/3-widget/mod/steps.md'], 0,
      `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser

- [ ] WK03 · pin · enforce the layering rule
  - test-files:
    - \`test/ArchTest.java\`
  - needs: WK02
  - proves: removing the rule fails ArchTest`],
    [['show', 'WK01', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 0,
      `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser

- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'ZZ99', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['show', 'WK01', 'ZZ99', '--file', 'docs/3-widget/mod/steps.md'], 1,
      `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser
no such step: ZZ99`],
    [['show', 'ZZ99', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['show', 'WK01', 'docs/3-widget/mod/steps.md'], 0, `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'docs/3-widget/mod/steps.md', 'WK01'], 0, `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'docs/3-widget/mod/steps.md'], 2, 'show needs at least one ID'],
    [['show', 'WK01', '--file', 'docs/3-widget/mod/other.md'], 0, `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'WK01', '--file', 'docs/3-widget/mod/empty.md'], 1, 'no such step: WK01'],
    [['show', 'WK01', '--file', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['show', 'WK01', '--log', 'docs/3-widget/mod'], 2, '--log takes one file'],
    [['show', 'WK01', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 0,
      `- [ ] WK01 · extract · move the parser into Parser
  - files:
    - \`src/A.java\`
    - \`src/Parser.java\`
  - test-files:
    - \`test/ParserTest.java\`
  - frozen: \`ATest\`
  - cover: \`ParserTest\` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser`],
    [['show', 'WK01', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['tick'], 2, 'tick needs at least one ID'],
    [['tick', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['tick', 'ZZ99', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['tick', 'WK01', 'ZZ99', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['tick', 'WK01', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 0, 'ticked: WK01 WK01'],
    [['tick', 'WK01', 'WK03', '--file', 'docs/3-widget/mod/steps.md'], 0, 'ticked: WK01 WK03'],
    [['tick', 'WK02', '--file', 'docs/3-widget/mod/steps.md'], 0, 'already ticked: WK02'],
    [['tick', 'WK01', 'docs/3-widget/mod/steps.md'], 0, 'ticked: WK01'],
    [['tick', 'WK01'], 1, 'no such step: WK01'],
    [['tick', 'WK01', '--file', 'docs/3-widget/mod/other.md'], 0, 'ticked: WK01'],
    [['tick', 'WK01', '--file', 'docs/3-widget/mod/empty.md'], 1, 'no such step: WK01'],
    [['tick', 'WK01', '--file', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['tick', 'WK01', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 0, 'ticked: WK01'],
    [['tick', 'ZZ99', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['block'], 2, 'block needs a step ID and a note'],
    [['block', 'WK01'], 2, 'block needs a step ID and a note'],
    [['block', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 2, 'block needs a step ID and a note'],
    [['block', 'WK01', 'note', 'extra', '--file', 'docs/3-widget/mod/steps.md'], 2,
      'block takes one ID and one note - quote the note'],
    [['block', 'ZZ99', 'note', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['block', 'WK01', 'note', '--file', 'docs/3-widget/mod/steps.md'], 0,
      'WK01 left open; recorded as RL01 in docs/3-widget/mod/steps-log.md'],
    [['block', 'WK01', 'docs/3-widget/mod/steps.md'], 1, 'no such step: WK01'],
    [['block', 'WK01', 'note', 'docs/3-widget/mod/steps.md'], 0,
      'WK01 left open; recorded as RL01 in docs/3-widget/mod/steps-log.md'],
    [['block', 'WK01', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 2,
      'no rework log at docs/nope-log.md - rework writes it beside the file'],
    [['block', 'ZZ99', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-widget/mod/steps.md'], 1,
      'no such step: ZZ99'],
    [['block', 'WK01', 'note', '--file', 'docs/3-widget/mod/other.md'], 2,
      'no rework log at docs/3-widget/mod/other-log.md - rework writes it beside the file'],
    [['block', 'WK01', 'note', '--file', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['block', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['block', 'WK01', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['block', 'WK01', 'note', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['moved'], 2, 'moved takes one step ID'],
    [['moved', 'ZZ99', '--file', 'docs/3-widget/mod/steps.md'], 1, 'no such step: ZZ99'],
    [['moved', 'WK01', '--file', 'docs/3-widget/mod/steps.md'], 1, 'WK01 is not a copy step'],
    [['moved', 'WK01', 'WK03', '--file', 'docs/3-widget/mod/steps.md'], 2, 'moved takes one step ID'],
    [['moved', '--file', 'docs/3-widget/mod/fenced.md'], 1,
      `docs/3-widget/mod/fenced.md:41: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['moved', 'WK01', '--file', 'docs/3-widget/mod/other.md'], 1, 'WK01 is not a copy step'],
    [['moved', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['moved', 'WK01'], 1, 'no such step: WK01'],
  ],
  upgrade: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['nonsense', '--help'], 0, '<usage>'],
    [['nonsense', '--file'], 2, '--file needs a path'],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['--help', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['-h', 'status'], 0, '<usage>'],
    [['--bogus'], 2, "unknown command '--bogus' (try --help)"],
    [['--file', 'docs/3-bump-libs/upgrade.md'], 2, "unknown command '--file' (try --help)"],
    [['status'], 0, `<dir>/docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--help'], 0, '<usage>'],
    [['status', '-h', '--bogus'], 0, '<usage>'],
    [['status', '--bogus', '-h'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '-x'], 0, `<dir>/docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--file'], 2, '--file needs a path'],
    [['status', '--log'], 2, '--log needs a path'],
    [['status', '--file', 'docs/3-bump-libs/upgrade.md', '--log'], 2, '--log needs a path'],
    [['status', '--file', '--log', 'docs/3-bump-libs/upgrade-log.md'], 1,
      'docs/3-bump-libs/upgrade-log.md defines no steps'],
    [['status', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['status', '--bogus', '--file', 'docs/nope.md'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['status', '--file', 'docs/nope.md', '--help'], 0, '<usage>'],
    [['status', '--file', 'docs/3-bump-libs'], 2, 'no such file: docs/3-bump-libs'],
    [['status', 'docs/3-bump-libs'], 0, `<dir>/docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', 'docs/3-bump-libs/upgrade.md'], 0, `docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', 'docs/3-bump-libs/upgrade.md', 'extra'], 0, `docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', 'extra'], 0, `<dir>/docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--log', 'docs/3-bump-libs'], 2, '--log takes one file'],
    [['status', '--log', 'docs/3-bump-libs', '--help'], 2, '--log takes one file'],
    [['status', '--help', '--log', 'docs/3-bump-libs'], 0, '<usage>'],
    [['status', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 0, `docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--log', 'docs/3-bump-libs/upgrade-log.md', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--file', 'docs/3-bump-libs/module-a/steps.md', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `docs/3-bump-libs/upgrade.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--file', 'docs/3-bump-libs/upgrade.md', 'docs/3-bump-libs/module-a/steps.md'], 0,
      `docs/3-bump-libs/module-a/steps.md
  0/1
  open: UP05`],
    [['status', '--file', 'docs/3-bump-libs/empty.md'], 1, 'docs/3-bump-libs/empty.md defines no steps'],
    [['status', '--file', 'docs/3-bump-libs/other.md'], 0, `docs/3-bump-libs/other.md
  1/4
  open: UP01 UP03
  abandoned: UP04`],
    [['status', '--file', 'docs/3-bump-libs/fenced.md'], 1,
      `docs/3-bump-libs/fenced.md:47: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['status', '--file', 'docs/3-bump-libs/empty.md', '--log', 'docs/3-bump-libs'], 2, '--log takes one file'],
    [['validate'], 0, '<dir>/docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems'],
    [['validate', 'docs/3-bump-libs'], 0,
      `docs/3-bump-libs/module-a/steps.md: 1 step, 0 attempts, 0 run-log entries, no problems
docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems`],
    [['validate', 'docs/3-bump-libs/upgrade.md'], 0,
      'docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems'],
    [['validate', 'docs/nope'], 2, 'no such file or directory: docs/nope'],
    [['validate', 'docs/3-bump-libs/upgrade.md', '--file', 'docs/3-bump-libs/module-a/steps.md'], 0,
      'docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems'],
    [['validate', '--file', 'docs/3-bump-libs/module-a/steps.md', 'docs/3-bump-libs/upgrade.md'], 0,
      'docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems'],
    [['validate', 'docs/3-bump-libs', '--log', 'docs/3-bump-libs/upgrade-log.md'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', '--log', 'docs/3-bump-libs/upgrade-log.md', 'docs/3-bump-libs'], 2,
      '--log names one log; a directory validates each file with its own'],
    [['validate', 'docs/3-bump-libs/upgrade.md', 'extra'], 0,
      'docs/3-bump-libs/upgrade.md: 4 steps, 1 attempt, 1 run-log entry, no problems'],
    [['validate', 'extra', 'docs/3-bump-libs/upgrade.md'], 2, 'no such file or directory: extra'],
    [['validate', 'docs/nope', '--file', 'docs/3-bump-libs/upgrade.md'], 2, 'no such file or directory: docs/nope'],
    [['validate', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['validate', '--file', 'docs/3-bump-libs'], 2, 'no such file: docs/3-bump-libs'],
    [['validate', '--file', 'docs/3-bump-libs/upgrade.md', '--log', 'docs/nope-log.md'], 1,
      'no upgrade log at docs/nope-log.md - the attempts and the run log live there'],
    [['validate', 'docs/3-bump-libs/other.md'], 1,
      'no upgrade log at docs/3-bump-libs/other-log.md - the attempts and the run log live there'],
    [['validate', 'docs/3-bump-libs/empty.md'], 1,
      `docs/3-bump-libs/empty.md: no **Format:** line - written before format 2 (ids were one letter: D3, B7). Migrate the ids by hand and add "**Format:** 2" under the title, or archive it as it is
no upgrade log at docs/3-bump-libs/empty-log.md - the attempts and the run log live there`],
    [['validate', 'docs/3-bump-libs/fenced.md'], 1,
      `docs/3-bump-libs/fenced.md:47: a fenced block opened here never closes
no upgrade log at docs/3-bump-libs/fenced-log.md - the attempts and the run log live there`],
    [['validate', '--bogus', 'docs/nope'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/nope', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['validate', 'docs/3-bump-libs', '--help'], 0, '<usage>'],
    [['show'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/3-bump-libs/upgrade.md'], 2, 'show needs at least one ID'],
    [['show', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['show', 'UP01'], 0, `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'UP01', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'UP01', 'UP03', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking

- [ ] UP03 · migrate · \`org.springframework.boot\` 3.2.5 -> 3.3.2
  - files:
    - \`gradle/libs.versions.toml\`
    - \`src/main/resources/application.yml\`
  - test-files:
    - \`src/test/java/KafkaConfigTest.java\`
  - guide: https://example.org/boot-3.3
  - change: \`ack-mode\` moves under \`acknowledgment\` · application.yml
  - needs: UP01`],
    [['show', 'UP01', 'UP01', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking

- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'ZZ99', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['show', 'UP01', 'ZZ99', '--file', 'docs/3-bump-libs/upgrade.md'], 1,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking
no such step: ZZ99`],
    [['show', 'ZZ99', 'UP01', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['show', 'UP01', 'docs/3-bump-libs/upgrade.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'docs/3-bump-libs/upgrade.md', 'UP01'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'docs/3-bump-libs/upgrade.md'], 2, 'show needs at least one ID'],
    [['show', 'UP01', '--file', 'docs/3-bump-libs/other.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'UP01', '--file', 'docs/3-bump-libs/empty.md'], 1, 'no such step: UP01'],
    [['show', 'UP01', '--file', 'docs/3-bump-libs/fenced.md'], 1,
      `docs/3-bump-libs/fenced.md:47: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['show', 'UP01', '--log', 'docs/3-bump-libs'], 2, '--log takes one file'],
    [['show', 'UP01', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      `- [ ] UP01 · bump · \`org.assertj:assertj-core\` 3.24.2 -> 3.26.3
  - files:
    - \`gradle/libs.versions.toml\`
  - guide: https://example.org/notes/3.26.3 — nothing breaking`],
    [['show', 'UP01', '--bogus'], 2, "unknown option '--bogus' (try --help)"],
    [['tick'], 2, 'tick needs at least one ID'],
    [['tick', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['tick', 'ZZ99', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['tick', 'UP01', 'ZZ99', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['tick', 'UP01', 'UP01', '--file', 'docs/3-bump-libs/upgrade.md'], 0, 'ticked: UP01 UP01'],
    [['tick', 'UP01', 'UP03', '--file', 'docs/3-bump-libs/upgrade.md'], 0, 'ticked: UP01 UP03'],
    [['tick', 'UP02', '--file', 'docs/3-bump-libs/upgrade.md'], 0, 'already ticked: UP02'],
    [['tick', 'UP01', 'docs/3-bump-libs/upgrade.md'], 0, 'ticked: UP01'],
    [['tick', 'UP01'], 0, 'ticked: UP01'],
    [['tick', 'UP01', '--file', 'docs/3-bump-libs/other.md'], 0, 'ticked: UP01'],
    [['tick', 'UP01', '--file', 'docs/3-bump-libs/empty.md'], 1, 'no such step: UP01'],
    [['tick', 'UP01', '--file', 'docs/3-bump-libs/fenced.md'], 1,
      `docs/3-bump-libs/fenced.md:47: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['tick', 'UP01', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 0, 'ticked: UP01'],
    [['tick', 'ZZ99', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['block'], 2, 'block needs a step ID and a note'],
    [['block', 'UP01'], 2, 'block needs a step ID and a note'],
    [['block', 'UP01', '--file', 'docs/3-bump-libs/upgrade.md'], 2, 'block needs a step ID and a note'],
    [['block', 'UP01', 'note', 'extra', '--file', 'docs/3-bump-libs/upgrade.md'], 2,
      'block takes one ID and one note - quote the note'],
    [['block', 'ZZ99', 'note', '--file', 'docs/3-bump-libs/upgrade.md'], 1, 'no such step: ZZ99'],
    [['block', 'UP01', 'note', '--file', 'docs/3-bump-libs/upgrade.md'], 0,
      'UP01 left open; recorded as RL02 in docs/3-bump-libs/upgrade-log.md'],
    [['block', 'UP01', 'docs/3-bump-libs/upgrade.md'], 0,
      'UP01 left open; recorded as RL02 in docs/3-bump-libs/upgrade-log.md'],
    [['block', 'UP01', 'note', 'docs/3-bump-libs/upgrade.md'], 0,
      'UP01 left open; recorded as RL02 in docs/3-bump-libs/upgrade-log.md'],
    [['block', 'UP01', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 2,
      'no upgrade log at docs/nope-log.md - upgrade-deps writes it beside the file'],
    [['block', 'ZZ99', 'note', '--log', 'docs/nope-log.md', '--file', 'docs/3-bump-libs/upgrade.md'], 1,
      'no such step: ZZ99'],
    [['block', 'UP01', 'note', '--file', 'docs/3-bump-libs/other.md'], 2,
      'no upgrade log at docs/3-bump-libs/other-log.md - upgrade-deps writes it beside the file'],
    [['block', 'UP01', 'note', '--file', 'docs/3-bump-libs/fenced.md'], 1,
      `docs/3-bump-libs/fenced.md:47: a fenced block opened here never closes; everything below it was not read
read as far as an unclosed fenced block - nothing below it counted`],
    [['block', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['block', 'UP01', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
    [['block', 'UP01', 'note', '--file', 'docs/nope.md'], 2, 'no such file: docs/nope.md'],
  ],
};

for (const [script, cases] of Object.entries(CASES) as [Script, Case[]][]) {
  for (const [argv, code, all] of cases) {
    test(`${script} ${argv.join(' ')}`.trimEnd(), () => {
      const dir = setUp(script);
      const r = sdlc(dir, script, ...argv);
      const printed = r.all.split(USAGE[script]).join('<usage>').split(dir).join('<dir>');
      assert.deepEqual({ code: r.code, all: printed }, { code, all });
    });
  }
}

// plan, design and findings read their own command lines. Each case runs on its own copy of the format's fixture.

type OwnScript = 'plan' | 'design' | 'findings';

const FIXTURE: Record<OwnScript, string> = { plan: 'plan/good', design: 'design/good', findings: 'findings' };

const OWN_CASES: Record<OwnScript, Case[]> = {
  plan: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--bogus'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--help'], 0, '<usage>'],
    [['nonsense', '--file'], 2, '--file needs a value'],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['--help', '--bogus'], 0, '<usage>'],
    [['-h', 'status'], 0, '<usage>'],
    [['--bogus'], 2, "unknown command '--bogus' (try --help)"],
    [['--file', 'docs/1-add-widget/plan.md'], 2, "unknown command '--file' (try --help)"],
    [['status'], 0, `Stabilization                  0/10   open: ST01, ST02, ST03, ST04, ST05, ST06, ST07, ST08, ST09, ST10
Red Phase                      0/6    open: RU01, RU02, RU03, RI01, RI02, RS01
Green Phase                    0/6    open: GU01, GU02, GU03, GI01, GI02, GS01
Post-Implementation Steps      0/1    open: PI01
TOTAL                          0/23`],
    [['status', '--help'], 0, '<usage>'],
    [['status', '-h', '--bogus'], 0, '<usage>'],
    [['status', '--bogus', '-h'], 0, '<usage>'],
    [['status', '--bogus'], 0, `Stabilization                  0/10   open: ST01, ST02, ST03, ST04, ST05, ST06, ST07, ST08, ST09, ST10
Red Phase                      0/6    open: RU01, RU02, RU03, RI01, RI02, RS01
Green Phase                    0/6    open: GU01, GU02, GU03, GI01, GI02, GS01
Post-Implementation Steps      0/1    open: PI01
TOTAL                          0/23`],
    [['status', '--file'], 2, '--file needs a value'],
    [['status', '--log'], 2, '--log needs a value'],
    [['status', '--file', 'docs/nope.md'], 2, 'no such plan file: docs/nope.md'],
    [['status', '--file', 'docs/nope.md', '--help'], 0, '<usage>'],
    [['status', 'docs/1-add-widget/plan.md'], 0, `Stabilization                  0/10   open: ST01, ST02, ST03, ST04, ST05, ST06, ST07, ST08, ST09, ST10
Red Phase                      0/6    open: RU01, RU02, RU03, RI01, RI02, RS01
Green Phase                    0/6    open: GU01, GU02, GU03, GI01, GI02, GS01
Post-Implementation Steps      0/1    open: PI01
TOTAL                          0/23`],
    [['validate', '--file', 'docs/nope.md'], 2, 'no such plan file: docs/nope.md'],
    [['tick'], 2, 'tick needs at least one item ID'],
    [['show'], 2, 'show needs at least one item ID'],
    [['block'], 2, 'block needs an item ID and a note'],
    [['next', '--group'], 2, '--group needs a value'],
    [['task', '--help'], 0, '<usage>'],
    [['acceptance', '--bogus'], 1, `docs/1-add-widget · spec.md: 6 scenarios

| ID   | Verdict | Evidence |
|------|---------|----------|
| AC01 | open    | RU01 open · RS01 open |
| AC02 | open    | RU01 open · RI02 open |
| AC03 | open    | RI02 open · RS01 open |
| AC04 | open    | RI01 open |
| AC05 | open    | RI01 open |
| AC06 | held    | AC06 is a measurement; the conventions say performance is not measured. |

not every scenario is covered or held - see above`],
  ],
  design: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--bogus'], 2, "unknown command 'nonsense' (try --help)"],
    [['nonsense', '--help'], 0, '<usage>'],
    [['nonsense', '--file'], 2, '--file needs a path'],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['--help', '--bogus'], 0, '<usage>'],
    [['-h', 'status'], 0, '<usage>'],
    [['--bogus'], 2, "unknown command '--bogus' (try --help)"],
    [['status'], 0, `decided\t2
total\t2`],
    [['status', '--help'], 0, '<usage>'],
    [['status', '--bogus'], 0, `decided\t2
total\t2`],
    [['status', '-h', '--bogus'], 0, '<usage>'],
    [['status', '--bogus', '-h'], 0, '<usage>'],
    [['status', '--file'], 2, '--file needs a path'],
    [['status', '--spec'], 2, '--spec needs a path'],
    [['status', '--log'], 2, '--log needs a path'],
    [['status', '--file', 'docs/nope'], 2, 'no such task or file: docs/nope'],
    [['status', 'docs/nope.md'], 2, 'no such task or file: docs/nope.md'],
    [['nonsense', 'docs/nope.md'], 2, 'no such task or file: docs/nope.md'],
    [['settled', '--file', 'docs/1-add-widget'], 0, 'settled - every decision has a basis'],
    [['show'], 2, 'show needs at least one decision ID'],
    [['approve'], 2, 'approve needs who approved'],
  ],
  findings: [
    [[], 2, '<usage>'],
    [['nonsense'], 2, `<usage>
unknown command: nonsense`],
    [['nonsense', '--bogus'], 2, `<usage>
unknown command: nonsense`],
    [['--help'], 0, '<usage>'],
    [['-h'], 0, '<usage>'],
    [['help'], 0, '<usage>'],
    [['--help', '--bogus'], 0, '<usage>'],
    [['--bogus'], 2, `<usage>
unknown command: --bogus`],
    [['check'], 2, 'check needs exactly one task directory or findings file'],
    [['check', 'a', 'b'], 2, 'check needs exactly one task directory or findings file'],
    [['check', '--help'], 1, 'no findings file at --help/review/findings.md'],
    [['check', 'docs/12-add-widget'], 3, `docs/12-add-widget/review/findings.md: findings are valid
not a git repository - test classes cannot be listed`],
    [['init'], 2, 'init needs a task directory or findings file'],
    [['init', 'docs/12-add-widget', '--title'], 2, '--title needs a value'],
    [['init', 'docs/12-add-widget', '--bogus', 'x'], 2, 'unknown init argument: --bogus'],
    [['add-bug', 'docs/12-add-widget', '--module'], 2, '--module needs a value'],
    [['close'], 2, 'close needs a task/file and RXnn, DXnn, or PXnn'],
    [['add-refactoring', 'docs/12-add-widget', '--bogus', 'x'], 2, 'unknown option: --bogus'],
  ],
};

for (const [script, cases] of Object.entries(OWN_CASES) as [OwnScript, Case[]][]) {
  const usage = sdlc(fixture(FIXTURE[script]), script, '--help').out;
  for (const [argv, code, all] of cases) {
    test(`${script} ${argv.join(' ')}`.trimEnd(), () => {
      const dir = fixture(FIXTURE[script]);
      const r = sdlc(dir, script, ...argv);
      const printed = r.all.split(usage).join('<usage>').split(dir).join('<dir>');
      assert.deepEqual({ code: r.code, all: printed }, { code, all });
    });
  }
}
