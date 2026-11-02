// The upgrade format: upgrade.md under docs/<task>/, and a steps.md per module beside it when there are several.
// See plugin/skills/upgrade-deps/step-format.md for what each kind is.
//
// The log keeps the attempts and the run log. A run-log entry whose note starts "kept back" is a migration
// that could not be finished: it owes what kept it and what would unblock it.

import type { Cli } from '../core/checklist-cli.ts';
import type { FormatSpec } from '../core/checklist.ts';
import { SEP, pad2 } from '../core/text.ts';

export const ID_PREFIXES = ['UP'] as const;

const spec: FormatSpec = {
  idPrefix: ID_PREFIXES[0],
  kinds: ['bump', 'migrate'],
  takes: {
    files: '*',
    'test-files': ['migrate'],
    guide: '*',
    change: ['migrate'],
    needs: '*',
    docs: '*',
  },
  requires: {
    bump: ['files', 'guide'],
    migrate: ['files', 'guide', 'change'],
  },
  listsBelow: ['files', 'test-files'],
  referenceFields: ['needs'],
  attempts: {
    noPhase: `put the step ID after the ${SEP}`,
    freePhases: [],
    unknownPhase: 'which no step defines',
  },
  entryLabels: ['Kept because', 'Would unblock', 'Resolved'],
  entryMayBeEmpty: ['Resolved'],
  logHeadings: [{ pattern: /^#+[ \t]+[Kk]ept [Bb]ack/, name: "'## Kept back'", owns: 'the run log' }],

  // A change names one guide item and the place it lands, separated by the middot.
  checkField(step, f, report) {
    if (f.name === 'change' && !f.value.includes(SEP)) {
      report(`${step.id}'s "change:" names no place - put where it lands after a ${SEP}`);
    }
  },

  checkEntry(entry, report) {
    if (!/^[Kk]ept back/.test(entry.note)) return;
    for (const name of ['Kept because', 'Would unblock']) {
      if (!entry.labels.includes(name)) report(`RL${pad2(entry.number)} is kept back and owes "${name}:"`);
    }
  },
};

const USAGE = `Usage:
  <plugin>/scripts/upgrade/upgrade.sh status   [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh show     <ID>... [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh tick     <ID>... [--file <steps>]
  <plugin>/scripts/upgrade/upgrade.sh block    <ID> <note> [--file <steps>] [--log <log>]
  <plugin>/scripts/upgrade/upgrade.sh validate [--file <steps> | <upgrade directory>] [--log <log>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tick      Mark the steps done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them. One already ticked is reported and left.
  block     Leave the step open and record the note as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, a line the kind does not take, a line
            the kind owes and does not carry, a placeholder value, a "change:" naming no place,
            "needs:" pointing at a step nothing defines, an unanswered Open Question, a missing log,
            an attempts or run-log section left in the steps file, an attempt missing a line or its
            evidence or filed under no step, an RL entry outside the log's Run Log or numbered below
            the one before it, and a kept-back entry missing what kept it or what would unblock it.

--file defaults to the single upgrade.md in flight under docs/. A <module>/steps.md, and an
archived upgrade under docs/implemented/, are addressed by passing --file explicitly, or the path
bare on any subcommand. Each file's
log sits beside it as <file-stem>-log.md - upgrade-log.md, steps-log.md; --log names another.
validate given the upgrade's directory validates upgrade.md and every steps file under it, each
with its own log, in one call; a step named with its file ("shared/steps.md · UP01") is not
resolved across files.

Exit codes: 0 done - 1 nothing matched or validate found problems - 2 bad usage - 70 an internal error.`;

export const upgrade: Cli = {
  noun: 'upgrade',
  mainFile: 'upgrade.md',
  dirFiles: ['upgrade.md', 'steps.md'],
  usage: USAGE,
  spec,
  writer: 'upgrade-deps',
  logHolds: 'the attempts and the run log live there',
};
