// The fix format: a bug directory docs/<n>-<bug>/ holds bug.md and one fix.md per module it touches - fix.md
// for a single-module bug, <module>/fix.md for each of several. See plugin/skills/fix-bug/ for the format.
//
// Each file's log holds its attempts and its run log. A fix's log also carries an "**In flight:**" line: the
// step being applied and the approach being tried, so a resumed run knows where it was.
//
// This file holds the format's checks, the write guard and `start`. fix-task.ts answers task and attempts for a
// whole bug.

import type { Cli, Command, Session } from '../core/checklist-cli.ts';
import type { FormatSpec } from '../core/checklist.ts';
import { field, localRefs, namesAnotherFile } from '../core/checklist.ts';
import { fromRoot, isFile, readRawLines, writeLines } from '../core/files.ts';
import { die } from '../core/io.ts';
import { own } from '../core/lookup.ts';
import { baseName } from '../core/paths.ts';
import { SEP, isPlaceholder, withArticle } from '../core/text.ts';
import type { FixCli } from './fix-task.ts';
import { attempts, task } from './fix-task.ts';

const KINDS = ['stabilize', 'red', 'green'];
/** One ID sequence per kind, so a reader knows what a step is before reading it. */
const PREFIX: Record<string, string> = { stabilize: 'FS', red: 'FR', green: 'FG' };
export const ID_PREFIXES = Object.values(PREFIX);
const LISTS_BELOW = ['files', 'test-files'];

/**
 * A value the author left unfilled. A template slot counts only as the whole value, unlike text.ts's
 * isPlaceholder: a fix names code, and "<T> wraps it" is a value.
 */
function isWholePlaceholder(value: string): boolean {
  return value.startsWith('<') ? /^<[^>]*>$/.test(value) : isPlaceholder(value);
}

/**
 * The step IDs a "needs:", "fixes:" or "disables:" names, each on word boundaries: "FS3UploadTest" is a test
 * class, not a step. A step in another file is written with that file and is not looked up here; `found` still
 * counts it as naming a step. "fixes:" never crosses files, so a file named there does not count.
 */
function scanRefs(label: string, value: string): { ids: string[]; found: boolean } {
  const id = /(?<![A-Za-z0-9])F[SRG][0-9]+(?![A-Za-z0-9])/g;
  if (label === 'fixes') {
    const ids = [...value.matchAll(id)].map((m) => m[0]);
    return { ids, found: ids.length > 0 };
  }
  const ids = localRefs(value, id);
  return { ids, found: namesAnotherFile(value) || ids.length > 0 };
}

const spec: FormatSpec = {
  idPrefix: 'F[SRG]',
  kinds: KINDS,
  takes: {
    files: ['stabilize', 'green'],
    'test-files': ['stabilize', 'red'],
    runs: ['red', 'green'],
    reproduces: ['red'],
    fixes: ['green'],
    disables: ['stabilize'],
    needs: '*',
    docs: '*',
  },
  // A stabilize step owes "files:" or "test-files:", either one: checked in checkStep.
  requires: {
    stabilize: [],
    red: ['test-files', 'reproduces', 'runs'],
    green: ['files', 'fixes', 'runs'],
  },
  listsBelow: LISTS_BELOW,
  // Checked in checkSteps, with word boundaries and the fixes pairing.
  referenceFields: [],
  placeholder: isWholePlaceholder,
  attempts: {
    noPhase: `put "diagnosis" or a step ID after the ${SEP}`,
    freePhases: ['diagnosis'],
    unknownPhase: 'which is neither "diagnosis" nor a step the fix file defines',
  },
  // Beside a fix.md an entry names a step. Beside a bug.md it may name "diagnosis" or a module instead.
  entrySubject: /\(([^)]+)\)/,
  isStepSubject: (subject, workFile) => /^[A-Za-z]+[0-9]+$/.test(subject) || baseName(workFile) !== 'bug.md',

  checkField(step, f, report) {
    const empty = isWholePlaceholder(f.value);
    if (!empty && LISTS_BELOW.includes(f.name)) {
      report(`${step.id}'s "${f.name}:" carries its value on the label line - one path per bullet under it`);
    }
    if (step.fields.filter((other) => other.name === f.name).length > 1) {
      report(`${step.id} carries "${f.name}:" twice`);
    }
    // These labels exist only to name a step.
    if (f.name === 'fixes' && !empty && !scanRefs(f.name, f.value).found) {
      report(`${step.id}'s "fixes:" names no step`);
    }
    if (f.name === 'disables' && !empty && !scanRefs(f.name, f.value).found) {
      report(`${step.id} disables a test and names no step that clears it`);
    }
  },

  checkStep(step, report) {
    if (step.kind === 'stabilize' && !field(step, 'files') && !field(step, 'test-files')) {
      report(`${step.id} names neither "files:" nor "test-files:" - a stabilize step that touches nothing stabilizes nothing`);
    }
    if (/^[A-Za-z]+/.exec(step.id)![0] !== own(PREFIX, step.kind)) {
      report(`${step.id} is ${withArticle(step.kind)} step, whose ID is ${own(PREFIX, step.kind)} and a number`);
    }
  },

  // Every step named must be in this file, and every red step needs a green step that fixes it.
  checkSteps(steps, report, hadDuplicate) {
    const byId = new Map(steps.map((s) => [s.id, s]));
    const fixed = new Set<string>();
    for (const step of steps) {
      for (const f of step.fields.filter((x) => ['needs', 'fixes', 'disables'].includes(x.name))) {
        for (const id of scanRefs(f.name, f.value).ids) {
          const target = byId.get(id);
          if (!target) {
            report(f.line, `${step.id} names ${id}, which this file defines no step for - a step in another file is named with it`);
          } else if (f.name !== 'fixes') {
            continue;
          } else if (id === step.id) {
            report(f.line, `${step.id} names itself as the step it fixes`);
          } else if (target.kind === 'red') {
            fixed.add(id);
          } else if (KINDS.includes(target.kind)) {
            report(f.line, `${step.id} fixes ${id}, which is ${withArticle(target.kind)} step rather than a reproduction`);
          }
        }
      }
    }
    // A duplicate ID or an unknown kind usually took the pairing away; blaming the red step would mislead.
    // A red step struck as abandoned owes no green one.
    if (hadDuplicate || steps.some((s) => !KINDS.includes(s.kind))) return;
    for (const step of steps) {
      if (step.kind === 'red' && !fixed.has(step.id) && !step.abandoned) {
        report(step.start, `${step.id} reproduces the bug and no green step fixes it`);
      }
    }
  },

  // A fix file with no steps is almost always the wrong path. bug.md holds none by design.
  checkFile(steps, workFile) {
    return steps.length === 0 && !workFile.endsWith('bug.md') ? [`${workFile}: no steps - is this a fix file?`] : [];
  },
};

/** fix.sh's commands that act on a file. */
type FixCommand = Command | 'start';

/** The commands that write. They refuse anything but a fix.md: ticking another format's checklist rewrites it. */
const WRITING: FixCommand[] = ['start', 'tick', 'block'];

function guard(s: Session, command: FixCommand): void {
  const name = baseName(s.file);
  if (WRITING.includes(command)) {
    if (name !== 'fix.md') die(`${s.file} is not a fix.md - ${name} belongs to another format`, 1);
    if (!isFile(s.io, s.logPath())) {
      die(`no fix log at ${fromRoot(s.io, s.logPath())} - fix-bug writes it beside the file`);
    }
  } else if (name !== 'fix.md' && name !== 'bug.md') {
    // Reading says so and carries on: a file under another name may still be one being written.
    s.io.err(`note: ${s.file} is neither fix.md nor bug.md, and is read as one anyway`);
  }
}

/**
 * Sets the value of the log's "**In flight:**" line. A log without one is one this format did not write and gets
 * none added: false is returned.
 */
function setInFlight(s: Session, value: string): boolean {
  const log = s.logPath();
  let found = false;
  const raw = readRawLines(s.io, log).map((line) => {
    if (!line.startsWith('**In flight:**')) return line;
    found = true;
    return `**In flight:**${value ? ' ' + value : ''}${line.endsWith('\r') ? '\r' : ''}`;
  });
  if (found) writeLines(s.io, log, raw);
  return found;
}

function start(s: Session, args: string[]): number {
  const [id, ...words] = args;
  if (id === undefined) die('start needs a step ID and what is being tried');
  if (!s.parsed().byId.has(id)) die(`no such step: ${id}`, 1);
  const text = words.join(' ');
  if (text === '') die('start needs what is being tried, in a clause, after the ID');
  const value = `${id} ${SEP} ${text}`;
  if (!setInFlight(s, value)) die(`${s.logPath()} carries no "**In flight:**" line`, 1);
  s.io.out(`in flight: ${value}`);
  return 0;
}

const USAGE = `Usage:
  <plugin>/scripts/fix/fix.sh status   [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh show     <ID>... [--file <fix>]
  <plugin>/scripts/fix/fix.sh start    <ID> <what is being tried...> [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh tick     <ID>... [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh block    <ID> <note> [--file <fix>] [--log <log>]
  <plugin>/scripts/fix/fix.sh validate [--file <fix> | <bug directory>] [--log <log>]
  <plugin>/scripts/fix/fix.sh task     [<bug directory> | <fix>]
  <plugin>/scripts/fix/fix.sh attempts [<bug directory> | <fix>]

Commands:
  status    Done/total, the IDs still open, and the IDs abandoned.
  show      One step: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  start     Write the log's "**In flight:**" header line: the step's ID and, in a clause, what is
            being tried. Run it when a step starts and whenever the approach changes.
  tick      Mark the steps done and empty the log's "**In flight:**" line. Several IDs are one
            batch: all are resolved before any is written, so a name nothing defines ticks none.
  block     Leave the step open and record the reason as the next RL entry of the log's Run Log.
  validate  Duplicate or missing IDs, an unrecognized kind, an ID whose prefix contradicts it, a
            line the kind does not take, a line the kind owes and does not carry, a placeholder
            value, "needs:"/"disables:"/"fixes:" pointing at a step nothing defines, a reproduction
            no green step fixes, an unanswered Open Question, a missing log, an Attempts or Run Log
            section left in the fix file, an attempt missing its reasoning, its result, its
            evidence or what it rules out, and an RL entry outside the Run Log, out of order, or
            naming a step nothing defines. Given
            a bug directory rather than a file, it validates bug.md, every fix.md the directory
            holds and the log beside each, in one call.
  task      Every fix file the bug holds, its done/total, and whether all of them are finished. An
            abandoned step counts as closed.
  attempts  The attempt IDs every log of the bug holds, as one line - "bug-log.md · AT01-AT03,
            module-a/fix-log.md · AT01, module-b/fix-log.md · —".

--file names a file on every subcommand. validate, task and attempts also take a path positionally:
validate accepts a bug directory and validates everything in it, task and attempts accept a bug
directory or any fix inside one. Without either, the single fix.md in flight under docs/ is used. A
bug owns a directory holding bug.md and one fix per module it touches: fix.md for a single-module
bug, <module>/fix.md for each of several. An archived one under docs/implemented/ is addressed
explicitly, and so is a bug.md.

Every file has a log beside it under its own stem - bug-log.md beside bug.md, fix-log.md beside each
fix.md - holding its Attempts, its Run Log and, for a fix, the In flight line; --log names another.
Absent, validate reports it and start, tick and block refuse.

Exit codes: 0 done - 1 nothing matched, validate found problems, or task found something open -
2 bad usage, a log missing where a command writes it included - 70 an internal error.`;

export const fix: Cli<'start'> & FixCli = {
  noun: 'fix',
  plural: 'fixes',
  mainFile: 'fix.md',
  // A per-module fix sits at docs/<bug>/<module>/fix.md, one level below a single-module one.
  mainDepth: 3,
  dirFiles: ['bug.md', 'fix.md'],
  usage: USAGE,
  spec,
  writer: 'fix-bug',
  logHolds: 'the attempts and the run log live there',
  logNoun: (file) => (baseName(file) === 'bug.md' ? 'bug log' : 'fix log'),
  needsArgs: ['show', 'start', 'tick', 'block'],
  guard,
  afterTick: (s) => { setInFlight(s, ''); },
  extra: { start },
  standalone: {
    task: (io, target) => task(io, fix, target),
    attempts: (io, target) => attempts(io, fix, target),
  },
};
