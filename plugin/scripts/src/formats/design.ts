// The design format: a task's spec.md, the design artifacts it links, and design-log.md beside them.
// The commands are here. design-parse.ts says what the spec and the log hold and reads them. design-checks.ts
// validates them, and design-approval.ts approves the spec.

import { takeFlags, usageAsked } from '../core/args.ts';
import { printBlocks } from '../core/checklist-edit.ts';
import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { fromRoot, isDir, isFile, readLines } from '../core/files.ts';
import { baseName, dirOf, slashed } from '../core/paths.ts';
import { formatLineProblem } from '../core/format-line.ts';
import { oneInFlight } from '../core/in-flight.ts';
import { approveSpec, checkApproved } from './design-approval.ts';
import { checkDesign } from './design-checks.ts';
import type { Design, Doc } from './design-parse.ts';
import { BASES, addArtifactsAndLog, openDecisions, parseDesign, parseSpec } from './design-parse.ts';

const USAGE = `Usage:
  <plugin>/scripts/design/design.sh settled  [<task>]
  <plugin>/scripts/design/design.sh approved [<task>]
  <plugin>/scripts/design/design.sh approve  <who> [<task>]
  <plugin>/scripts/design/design.sh status   [<task>]
  <plugin>/scripts/design/design.sh show     <ID>... [<task>]
  <plugin>/scripts/design/design.sh validate [<task>] [--spec <f>] [--log <f>]

Commands:
  settled   Exit 0 when no decision is still must-decide; exit 1 and list the open ones when any is.
  approved  Exit 0 when the spec's **Approved:** line carries the hash of the spec as it stands; exit 1
            and say whether the line is missing or predates an edit. plan-task and implement-plan
            check both settled and approved before they run.
  approve   Write or rewrite "**Approved:** <who>, <date>, <hash>" under the spec's **Format:** line.
            The hash is of the spec from its first "## " heading to the end, so a later edit to
            the spec makes the approval stale.
  status    How many decisions rest on each basis.
  show      One decision: its question, Answer and Basis. Several IDs print in order, separated by
            a blank line.
  validate  The spec: missing or out-of-order sections, duplicate IDs, an RQ no scenario proves, a
            scenario proving no R, an entry outside Decisions, a missing or repeated Answer:/Basis:,
            an unrecognized basis, a basis with nothing after it, an answered must-decide, an
            unanswered decided, a basis that belongs in the log, the Affected Modules line and the
            Design Artifacts index. Each linked artifact must exist beside the spec. The log: its sections, no
            Grilled (...) line, a concern the named grill owns with no row, a row with no verdict or
            why, a DF row out of order or with an empty cell, a decided entry with no Decision Bases
            line. A must-decide is not itself a problem here - a spec in flight is expected to have
            them; that is what \`settled\` is for.

<task> is the task directory, or any Markdown file directly inside it. The spec and log are found
beside it. --file is accepted for either. Without one, the single docs/<n>-<task>/ in flight is
used. An archived task under docs/implemented/ is addressed explicitly. --spec and --log override
one file each.

Exit codes: 0 done - 1 no such entry, not settled, or validate found problems - 2 bad usage -
70 an internal error.`;

/** The files one command reads: the task directory, its spec and its log. */
interface Task {
  dir: string;
  spec: string;
  log: string;
}

export const design = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io: Io, argv: string[]): number {
    const command = argv[0] ?? '';
    const asked = usageAsked(io, command, USAGE);
    if (asked !== null) return asked;
    const task: Task = { dir: '', spec: '', log: '' };
    const args: string[] = [];
    const read = takeFlags(argv.slice(1), { '--file': 'path', '--spec': 'path', '--log': 'path' }, (flag, value) => {
      if (flag === '--file') takeTask(io, task, value);
      else if (flag === '--spec') task.spec = slashed(value);
      else task.log = slashed(value);
    }, (a) => {
      // A bare path names the task on every command - a directory name with no slash in it too. Taken for an
      // argument, it would leave the command reading the one task in flight: the wrong one, with no way to tell.
      if (a.endsWith('.md') || a.includes('/') || isDir(io, a) || isFile(io, a)) takeTask(io, task, a);
      else args.push(a);
    });
    if (!read) {
      io.out(USAGE);
      return 0;
    }

    switch (command) {
      case 'validate': return validate(io, resolveTask(io, task));
      case 'status': return status(io, resolveTask(io, task));
      case 'settled': return settled(io, resolveTask(io, task));
      case 'approved': return checkApproved(io, resolveTask(io, task).spec);
      case 'approve': return approve(io, task, args[0] ?? '');
      case 'show': return show(io, task, args);
      default: die(`unknown command '${command}' (try --help)`);
    }
  },
};

/** A task is named by its directory or by any Markdown file directly inside it. --spec and --log still win. */
function takeTask(io: Io, task: Task, given: string): void {
  const path = slashed(given);
  if (task.dir) die(`task given twice: ${task.dir} and ${path}`);
  if (isDir(io, path)) { task.dir = path; return; }
  if (!isFile(io, path)) die(`no such task or file: ${path}`);
  task.dir = dirOf(path);
  if (baseName(path) === 'spec.md' && !task.spec) task.spec = path;
  if (baseName(path) === 'design-log.md' && !task.log) task.log = path;
}

/** Fills in the task: the one in flight under docs/ when none was named, then its spec and log. */
function resolveTask(io: Io, task: Task): Task {
  task.dir ||= oneInFlight(io, {
    file: 'spec.md',
    depth: 2,
    noun: 'task',
    owner: dirOf,
    none: `no <n>-<task>/spec.md in ${io.repoRoot}/docs - pass the task directory`,
    several: (count, noun) => `docs/ holds ${count} ${noun}s in flight - pass one:`,
    item: (dir) => `  ${dir}`,
  });
  if (!isDir(io, task.dir)) die(`no such task directory: ${task.dir}`);
  task.spec ||= `${task.dir}/spec.md`;
  task.log ||= `${task.dir}/design-log.md`;
  if (!isFile(io, task.spec)) die(`no spec file: ${task.spec}`);
  return task;
}

function readSpecOnly(io: Io, task: Task): Design {
  return parseDesign({ name: task.spec, lines: readLines(io, task.spec) }, [], null);
}

/** The spec, each linked artifact and the log. Exit 1 on any problem. */
function validate(io: Io, task: Task): number {
  const specLines = readLines(io, task.spec);
  const spec = parseSpec({ name: task.spec, lines: specLines });
  let ok = true;
  // An artifact is a lowercase Markdown file beside the spec. Only those that exist are read.
  const artifacts: Doc[] = [];
  for (const a of spec.artifacts) {
    const problem = artifactNameProblem(a);
    if (problem) {
      io.out(`spec: design artifact '${a}' ${problem}`);
      ok = false;
    } else if (isFile(io, `${task.dir}/${a}`)) {
      // An artifact linked twice is reported once, as linked twice, and read once.
      if (!artifacts.some((d) => d.name === a)) artifacts.push({ name: a, lines: readLines(io, `${task.dir}/${a}`) });
    } else {
      io.out(`spec: design artifact '${a}' does not exist beside the spec`);
      ok = false;
    }
  }
  const log = isFile(io, task.log) ? { name: task.log, lines: readLines(io, task.log) } : null;
  const { problems, summary } = checkDesign(addArtifactsAndLog(spec, artifacts, log));
  for (const p of problems) io.out(p);
  if (summary) io.out(summary);
  if (problems.length) ok = false;
  const format = formatLineProblem(fromRoot(io, task.spec), specLines);
  if (format) {
    io.out(format);
    ok = false;
  }
  return ok ? 0 : 1;
}

/** Why a linked artifact's name is refused, or null when it is a plain lowercase Markdown file name. */
function artifactNameProblem(name: string): string | null {
  if (name.includes('/') || name.includes('\\') || name === 'spec.md' || name === 'design-log.md'
    || name.endsWith('.md.md') || name.startsWith('.') || /[^a-z0-9.-]/.test(name)) {
    return 'must be a lowercase Markdown filename beside the spec';
  }
  return name.endsWith('.md') ? null : 'must be a Markdown file';
}

function status(io: Io, task: Task): number {
  const { decisions } = readSpecOnly(io, task);
  const counts = new Map<string, number>();
  for (const e of decisions) {
    const k = e.basis || 'unrecognized';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const k of [...BASES, 'unrecognized']) if (counts.has(k)) io.out(`${k}\t${counts.get(k)}`);
  io.out(`total\t${decisions.length}`);
  return 0;
}


/** Exit 0 when no decision is must-decide; otherwise list the open ones and exit 1. */
function settled(io: Io, task: Task): number {
  const open = openDecisions({ name: task.spec, lines: readLines(io, task.spec) });
  if (open.length === 0) {
    io.out('settled - every decision has a basis');
    return 0;
  }
  io.err('not settled - still must-decide:');
  for (const e of open) io.err(`  ${e.id}\t${e.question}`);
  return 1;
}

function approve(io: Io, task: Task, who: string): number {
  if (!who) die('approve needs who approved');
  resolveTask(io, task);
  return approveSpec(io, task.spec, who);
}

/** Prints each decision as the spec writes it, a blank line between them. */
function show(io: Io, task: Task, ids: string[]): number {
  if (ids.length === 0) die('show needs at least one decision ID');
  resolveTask(io, task);
  const lines = readLines(io, task.spec);
  const { decisions } = parseDesign({ name: task.spec, lines }, [], null);
  printBlocks(io, lines, ids,
    (id) => decisions.find((d) => d.id === id) ?? die(`no decision ${id} in ${fromRoot(io, task.spec)}`, 1));
  return 0;
}
