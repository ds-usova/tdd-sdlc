// The rework format: steps files under docs/<task>/, one per module, and rework.md above them.
// See plugin/skills/rework/step-format.md for what each kind is.
//
// This file holds the format's checks. rework-moved.ts answers moved: a copy step against its Baseline source.

import type { Cli } from '../core/checklist-cli.ts';
import type { Field, FormatSpec, Step } from '../core/checklist.ts';
import { crossFilePaths, field } from '../core/checklist.ts';
import { SEP, bare } from '../core/text.ts';
import type { FromRange } from './rework-moved.ts';
import { moved, parseFrom, rangeProblem } from './rework-moved.ts';
import { next } from './rework-next.ts';

const TIERS = ['mechanical', 'executing', 'deciding'];

export const ID_PREFIXES = ['WK'] as const;

const spec: FormatSpec = {
  idPrefix: ID_PREFIXES[0],
  kinds: ['inline', 'extract', 'tests', 'pin', 'stabilize', 'copy', 'switch'],
  takes: {
    files: ['inline', 'extract', 'pin', 'stabilize', 'copy', 'switch'],
    'test-files': '*',
    runs: '*',
    frozen: ['extract', 'switch'],
    cover: ['extract', 'copy'],
    from: ['copy'],
    survives: ['tests'],
    measures: ['tests'],
    proves: ['pin'],
    disables: ['stabilize'],
    needs: '*',
    docs: '*',
    model: '*',
    checkpoint: '*',
  },
  // A pin owes "files:" or "test-files:", either one: checked in checkStep.
  requires: {
    inline: ['files', 'runs'],
    extract: ['files', 'test-files', 'frozen', 'cover'],
    tests: ['test-files', 'survives'],
    pin: ['proves'],
    stabilize: ['files'],
    copy: ['files', 'from', 'cover', 'needs'],
    switch: ['files', 'frozen', 'needs'],
  },
  listsBelow: ['files', 'test-files'],
  referenceFields: ['needs', 'disables'],

  checkField(step, f, report) {
    if (f.name === 'survives' && !f.value.includes(SEP)) {
      report(`${step.id}'s "survives:" names no tier - put what it runs against after a ${SEP}`);
    }
    if (f.name === 'from' && f.value !== '') {
      const range = parseFrom(f.value);
      const problem = range && rangeProblem(range);
      if (!range) {
        report(`${step.id}'s "from:" names no line range - write \`<path>\` ${SEP} <first>-<last>`);
      } else if (problem) {
        report(`${step.id}'s "from:" range ${problem}`);
      }
    }
    if (f.name === 'model' && f.value !== '' && !TIERS.includes(f.value)) {
      report(`${step.id}'s "model:" is not one of mechanical, executing, deciding`);
    }
    // Module agents run at once, so a step can wait only on shared/steps.md, which runs before them.
    if (f.name === 'needs') {
      for (const path of crossFilePaths(f.value)) {
        if (path !== 'shared/steps.md' && !path.endsWith('/shared/steps.md')) {
          report(`${step.id}'s "needs:" names ${path} - only shared/steps.md may be needed`);
        }
      }
    }
  },

  checkStep(step, report) {
    // A copy's cover is written before the copy, so its test file has to be inside the copy's boundary.
    const cover = field(step, 'cover');
    if (step.kind === 'copy' && cover && cover.value !== 'none' && !field(step, 'test-files')) {
      report(`${step.id} is a copy step with a cover and owes "test-files:"`);
    }
    if (step.kind === 'pin' && !field(step, 'files') && !field(step, 'test-files')) {
      report(`${step.id} is a pin step and owes "files:" or "test-files:"`);
    }
  },

  // A copy reads its source as the Baseline wrote it: no step before the copy may edit that file, and the copy
  // cannot fill its own source.
  checkSteps(steps, report) {
    steps.forEach((step, i) => {
      for (const src of froms(step).map((r) => r.path)) {
        if (edits(step).includes(src)) {
          report(step.start, `${step.id} copies from ${src} into the same file - a copy fills a new class`);
        }
        for (const earlier of steps.slice(0, i)) {
          if (edits(earlier).includes(src)) {
            report(earlier.start, `${earlier.id} edits ${src}, which ${step.id} copies from - edit it after the copy`);
          }
        }
      }
    });
  },
};

function froms(step: Step): FromRange[] {
  return step.fields.filter((f) => f.name === 'from').map((f) => parseFrom(f.value)).filter((r) => r !== null);
}

/** The paths a step's "files:" names, inline or as bullets. */
function edits(step: Step): string[] {
  return step.fields.filter((f) => f.name === 'files').flatMap((f: Field) => [f.value, ...f.items]).filter((v) => v !== '')
    .map(bare);
}

const USAGE = `Usage:
  <plugin>/scripts/rework/rework.sh status   [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh next     [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh show     <ID>... [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh tick     <ID>... [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh block    <ID> <note> [--file <rework>] [--log <log>]
  <plugin>/scripts/rework/rework.sh validate [--file <rework> | <rework directory>] [--log <log>]
  <plugin>/scripts/rework/rework.sh moved    <ID> [--file <rework>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  next      What to spawn now. The first open step whose "needs:" are all ticked picks the wave:
            stubs (a stabilize a copy needs), tests, or copies list every such step of that wave;
            any other kind is listed alone, as "wave: alone". A tests wave stops at the next ready
            step of another kind. A step sharing a path with an earlier one in the wave is held
            back, as "(next wave)". Then each open step still waiting, and on what. A "needs:" in
            another file counts as met.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tick      Mark the steps done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them.
  block     Leave the step open and record the note as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, a line the kind does not take, a line
            the kind owes and does not carry, a placeholder value, a "survives:" naming no tier,
            "needs:"/"disables:" pointing at a step nothing defines, an unanswered Open Question, a
            fenced block that never closes, a missing log, a Run Log or an Attempts section or an RL
            or AT entry in the steps file, and an RL entry outside the log's Run Log or numbered below
            the one before it.
  moved     For a copy step: whether every line its "from:" names, at rework.md's Baseline commit,
            appears in order in its "files:" as they stand. Indentation and blank lines are ignored.
            Prints each line that does not.

--file defaults to the single rework.md in flight under docs/. A <module>/steps.md, and an
archived rework under docs/implemented/, are addressed by passing --file explicitly, or by a path
given positionally on any subcommand. Each file's log
sits beside it as <file-stem>-log.md - rework-log.md, steps-log.md; --log names another. validate
given the rework's directory validates rework.md and every steps file under it, each with its log,
in one call; a step named with its file ("shared/steps.md · WK01") is not resolved across files.

Exit codes: 0 done - 1 nothing matched or validate found problems - 2 bad usage - 3 moved could not check -
70 an internal error.`;

export const rework: Cli<'moved' | 'next'> = {
  noun: 'rework',
  mainFile: 'rework.md',
  dirFiles: ['rework.md', 'steps.md'],
  usage: USAGE,
  spec,
  extra: { moved, next },
};
