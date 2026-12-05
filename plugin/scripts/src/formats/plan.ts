// The plan format: a module's plan.md, its checklist of items by ID, and plan-log.md beside it.
//
// The plan stays the single source of truth: nothing here stores state beside it, and the dependency graph is read
// out of the "after:" fields each time it is needed.
//
// Every command starts here: its arguments are read and its plan is found. plan-parse.ts reads the files, and
// plan-checks.ts judges them for validate, with plan-shape.ts for the headings. plan-tree-checks.ts judges the spec
// and tests around them.
// plan-report.ts prints status and next. plan-stubs.ts, plan-suite.ts and plan-snapshot.ts keep the log's Stubs,
// Suite Runs and Snapshots sections, the last two on plan-log-entries.ts. plan-task.ts answers task for a whole
// task, plan-acceptance.ts answers acceptance, and plan-tests.ts answers tests.

import { logFile, takeFlags, usageAsked } from '../core/args.ts';
import { appendRunLogEntry, printBlocks, tickBoxes } from '../core/checklist-edit.ts';
import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { fromRoot, isFile, readLines, readRawLines } from '../core/files.ts';
import { clean } from '../core/lines.ts';
import { baseName, dirOf, slashed } from '../core/paths.ts';
import { formatLineProblem } from '../core/format-line.ts';
import { oneInFlight } from '../core/in-flight.ts';
import type { Plan } from './plan-parse.ts';
import { fenceProblem, planProblems } from './plan-checks.ts';
import { parsePlan } from './plan-parse.ts';
import { nextLines, scopeProblem, statusLines } from './plan-report.ts';
import { checkStubs, recordStubs, stubsLeft } from './plan-stubs.ts';
import { snapshotChanged, snapshotDrop, snapshotTake } from './plan-snapshot.ts';
import { suiteCheck, suiteProblems, suiteRecord, suiteRun } from './plan-suite.ts';
import { acceptance } from './plan-acceptance.ts';
import { task } from './plan-task.ts';
import { testsLines } from './plan-tests.ts';
import { scenarioProblems, specProblems, updateProblems } from './plan-tree-checks.ts';

const USAGE = `Usage:
  <plugin>/scripts/plan/plan.sh status   [--file <plan>]
  <plugin>/scripts/plan/plan.sh next     [--group <g>] [--section <s>]... [--all] [--file <plan>]
  <plugin>/scripts/plan/plan.sh show     <ID>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh tests    [--section <s>]... [--file <plan>]
  <plugin>/scripts/plan/plan.sh tick     <ID>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh block    <ID> <note> [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh validate [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh stub     [<path>...] [--marker <token>] [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh stubs    [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh suite    record --stage <s> --total <n> --skipped <n> --verdict green|red <path>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh suite    check [--file <plan>] [--log <log>]
  <plugin>/scripts/plan/plan.sh snapshot take <name> <path>... [--file <plan>]
  <plugin>/scripts/plan/plan.sh snapshot changed <name> [<path>...] [--patch] [--file <plan>]
  <plugin>/scripts/plan/plan.sh snapshot drop [--file <plan>]
  <plugin>/scripts/plan/plan.sh task     [<task directory> | <plan>]
  <plugin>/scripts/plan/plan.sh acceptance [<task directory> | <plan>]

Commands:
  status    Done/total per group, and the IDs still open.
  next      Items whose "after:" dependencies are all ticked, longest remaining chain first. A line
            marked (chain) is an item that waits only on listed items of its own section: one agent
            may take it together with them, in that order.
            --all also lists the items that are still waiting, and on what.
            --group and --section confine it to part of the plan, matched case-insensitively on any
            part of the heading. A run covering one phase must pass --group, or the phase after it
            becomes eligible the moment this one is finished. --section may be repeated.
  show      One item: its header and everything indented under it. Several IDs print in order,
            separated by a blank line.
  tests     The test classes of every ticked red step, and the files they live in: ID, class, file.
            The step's own class, then each other file holding the test method an update: bullet
            updates. An open red step is listed as (open) and its classes left out. --section narrows it.
  tick      Mark the items done. Several IDs are one batch: all are resolved before any is written,
            so a name nothing defines ticks none of them.
  block     Leave the item open and record the reason as the next RL entry of the plan log's Run Log.
  validate  A missing or older **Format:** line, a missing Affected Modules or Spec line, a spec
            that is missing or not settled, a spec scenario no step and no coverage note of the task's
            plans names, a step or a note naming a scenario the spec lacks, sections, groups and step
            sections missing, unknown or out of order, an item under another type's section, a red step
            with no green pair or the reverse, a green after: naming a non-green item, duplicate IDs,
            items with no ID, dependencies on IDs nothing defines, cycles, placeholder given/when/then
            values, a red step whose covers: is missing or not backticked, a mocks: that is prose,
            update: bullets naming a test method that is nowhere in the tree, a finding or a blockers
            section left in the plan, a missing plan log, findings in it missing a Resolution: or an
            unapplied mechanical Action:, and a Suite Runs entry with a bad shape, count or verdict.
  stub      Record the files stabilization stubbed, as the log's Stubs section. The first call writes
            the section with the marker an intent comment starts with (--marker, default
            "stub-intent:"); later calls append. No path records an empty section. Paths are
            recorded relative to the repository root.
  stubs     Every recorded file still carrying the marker, file:line each. Exit 1 while any does.
            tick refuses a green item whose target class's recorded file still carries it.
  suite     record: append a full suite run to the log's Suite Runs section - the stage, the figures,
            the verdict, and a hash of the tree under the paths given. check: rehash the paths of the
            last entry of each path list, a later one standing for those it overlaps; exit 0 and
            print the figures when every tree is unchanged, exit 1 when one moved. No commit is made:
            the hash is git write-tree over a throwaway index. The plan log's directory is never
            hashed. A path git ignores, or one holding a comma, is refused.
  snapshot  take: record the tree under the paths in the log's Snapshots section under a name, and keep
            it with a ref so git never prunes it. A name already taken in the same repository is kept
            as it is while git holds its tree. changed: every file under the paths that differs from
            the named snapshot, untracked files included - added, modified, deleted or renamed;
            --patch prints the difference itself. A rename is one change whichever of its two paths
            is asked for. Exit 1 when no snapshot answers. drop: remove the refs of every snapshot
            the log names. Each path's repository is found from the path, so modules may be
            repositories of their own. Paths are hashed and refused as suite record's are.
  task      Every plan the task holds, its done/total, and whether all of them are finished.
            Takes the task directory, or nothing when only one task is in flight. A plan works
            too, for a caller that has one and not the directory. Exit 0 means nothing is open
            anywhere in the task.
  acceptance
            Every AC scenario the task's spec.md numbers, against the plans: the ticked red and
            performance steps naming it, each step's test class, and the file in the tree that
            class lives in - or a coverage note holding it. Exit 0 means every scenario is
            covered or held. A report, not a gate: what to do with a scenario nothing covers is
            the caller's.

--file defaults to the single plan in flight under docs/. A task owns a directory holding the spec,
its design artifacts and log, and one plan per module it touches: plan.md for a single-module task,
<module>/plan.md for each module of a multi-module one. Each plan's plan-log.md sits beside it;
--log names another. Archived plans under docs/implemented/ are addressed by passing --file
explicitly.

A multi-module task therefore has several plans in flight, and every command names the one it
addresses - the ambiguity is reported, never guessed.

Exit codes: 0 done - 1 nothing matched, validate found problems, or task found something open -
2 bad usage - 3 acceptance could not look for a test class, outside a git repository - 70 an internal error.`;

interface Options {
  command: string;
  /** The plan as given by --file or a bare path; empty means the one in flight. */
  file: string;
  log: string;
  group: string;
  sections: string[];
  all: boolean;
  patch: boolean;
  marker: string;
  stage: string;
  total: string;
  skipped: string;
  verdict: string;
  args: string[];
}

const VALUE_FLAGS = Object.fromEntries(
  ['--file', '--log', '--group', '--section', '--marker', '--stage', '--total', '--skipped', '--verdict']
    .map((flag) => [flag, 'value']),
);

export const plan = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io: Io, argv: string[]): number {
    const command = argv[0] ?? '';
    const asked = usageAsked(io, command, USAGE);
    if (asked !== null) return asked;
    const o = readOptions(io, command, argv.slice(1));
    if (o === null) {
      io.out(USAGE);
      return 0;
    }
    switch (command) {
      case 'status': return status(io, o);
      case 'next': return next(io, o);
      case 'validate': return validate(io, o);
      case 'show': return show(io, o);
      case 'tests': return tests(io, o);
      case 'tick': return tick(io, o);
      case 'block': return block(io, o);
      case 'stub': return stub(io, o);
      case 'stubs': return stubs(io, o);
      case 'suite': return suite(io, o);
      case 'snapshot': return snapshot(io, o);
      case 'task': return task(io, o.file);
      case 'acceptance': return acceptance(io, o.file);
      default: die(`unknown command '${command}' (try --help)`);
    }
  },
};

/** Reads the flags and arguments after the command. Null when they ask for the usage. */
function readOptions(io: Io, command: string, argv: string[]): Options | null {
  const o: Options = {
    command, file: '', log: '', group: '', sections: [], all: false, patch: false,
    marker: '', stage: '', total: '', skipped: '', verdict: '', args: [],
  };
  const read = takeFlags(argv, VALUE_FLAGS, (flag, value) => setFlag(io, o, flag, value), (a) => {
    if (a === '--all') o.all = true;
    else if (a === '--patch') o.patch = true;
    else if (a.endsWith('.md') || a.includes('/')) takePath(o, a);
    else o.args.push(a);
  });
  return read ? o : null;
}

function setFlag(io: Io, o: Options, flag: string, value: string): void {
  switch (flag) {
    case '--file': o.file = slashed(value); break;
    case '--log': o.log = logFile(io, value); break;
    case '--group': o.group = value; break;
    // A section name holding a comma is two names.
    case '--section': o.sections.push(...value.split(',').filter((s) => s !== '')); break;
    case '--marker': o.marker = value; break;
    case '--stage': o.stage = value; break;
    case '--total': o.total = value; break;
    case '--skipped': o.skipped = value; break;
    case '--verdict': o.verdict = value; break;
  }
}

/**
 * A bare plan path is accepted wherever --file is, on every command. Without this an ID-taking command reads it
 * as an ID. block's note may hold a slash or end in ".md". stub's, suite's and snapshot's arguments are source
 * paths, so there only a plan file names the file.
 */
function takePath(o: Options, path: string): void {
  const sourcePaths = o.command === 'stub' || o.command === 'suite' || o.command === 'snapshot';
  if ((o.command === 'block' && o.args.length < 2) || (sourcePaths && !isPlanFile(path))) {
    o.args.push(path);
    return;
  }
  if (o.file) die(`plan file given twice: ${o.file} and ${path}`);
  o.file = slashed(path);
}

/** A plan file: plan.md in a task directory under docs/, docs/<task>/plan.md or docs/<task>/<module>/plan.md. */
function isPlanFile(path: string): boolean {
  return baseName(slashed(path)) === 'plan.md' && /(^|\/)docs\/[^/]+\//.test(slashed(path));
}

// ---------------------------------------------------------------------------------------------- the files

/** The plan the command addresses: the one named, or the single one in flight under docs/. */
function resolvePlan(io: Io, o: Options): string {
  if (o.file) {
    if (!isFile(io, o.file)) die(`no such plan file: ${o.file}`);
    return o.file;
  }
  return oneInFlight(io, {
    file: 'plan.md',
    // Depth 3 finds a per-module plan at <n>-<task>/<module>/plan.md beside a single-module <n>-<task>/plan.md.
    depth: 3,
    noun: 'plan',
    none: `no <n>-<task>/plan.md or <n>-<task>/<module>/plan.md in ${io.repoRoot}/docs - pass --file <plan>`,
    several: (count, noun) => `docs/ holds ${count} ${noun}s in flight - pass --file <plan>:`,
    item: (plan) => `  ${fromRoot(io, plan)}`,
  });
}

/** The log beside the plan under the one name; --log overrides it. */
function logOf(o: Options, planFile: string): string {
  return o.log || `${dirOf(planFile)}/plan-log.md`;
}

function readPlan(io: Io, planFile: string, log: string): Plan {
  const logSource = isFile(io, log) ? { name: log, lines: readLines(io, log) } : null;
  return parsePlan({ name: planFile, lines: readLines(io, planFile) }, logSource);
}

/** A plan or log read only as far as an unclosed fence must not answer as a whole one. */
function readWhole(io: Io, planFile: string, log: string): Plan {
  const p = readPlan(io, planFile, log);
  if (p.unclosed.length) {
    for (const u of p.unclosed) io.err(fenceProblem(u));
    die(`${fromRoot(io, planFile)} read as far as an unclosed fenced block - nothing below it counted`, 1);
  }
  return p;
}

function requireLog(io: Io, log: string): void {
  if (!isFile(io, log)) die(`no plan log at ${fromRoot(io, log)} - plan-task writes it beside the file`);
}

// ---------------------------------------------------------------------------------------------- status, next, show

function status(io: Io, o: Options): number {
  const planFile = resolvePlan(io, o);
  for (const line of statusLines(readWhole(io, planFile, logOf(o, planFile)))) io.out(line);
  return 0;
}

function next(io: Io, o: Options): number {
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  const scope = { group: o.group, sections: o.sections };
  const problem = scopeProblem(p, scope);
  if (problem) die(problem);
  for (const line of nextLines(p, scope, o.all)) io.out(line);
  return 0;
}

/** Each item's block as the plan writes it, a blank line between them. */
function show(io: Io, o: Options): number {
  if (o.args.length === 0) die('show needs at least one item ID');
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  printBlocks(io, readLines(io, planFile), o.args,
    (id) => p.byId.get(id) ?? die(`no item ${id} in ${fromRoot(io, planFile)}`, 1));
  return 0;
}

/** The test classes of the plan's ticked red steps. */
function tests(io: Io, o: Options): number {
  if (o.group !== '') die('tests lists red steps only - narrow it with --section');
  const planFile = resolvePlan(io, o);
  const p = readWhole(io, planFile, logOf(o, planFile));
  for (const line of testsLines(io, p, o.sections)) io.out(line);
  return 0;
}

// ---------------------------------------------------------------------------------------------- tick, block

/** Ticks every item, or none: each ID is resolved, and each stub checked, before any line is written. */
function tick(io: Io, o: Options): number {
  if (o.args.length === 0) die('tick needs at least one item ID');
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const p = readWhole(io, planFile, log);
  const raw = readRawLines(io, planFile);
  const targets = tickTargets(o.args, p, raw, () => fromRoot(io, planFile));
  if (isFile(io, log)) refuseStubbedGreens(io, log, targets);

  // Ticking rewrites the checkbox in place, so no line moves and every start stays valid for the batch.
  const fresh = targets.filter((t) => !t.already).map((t) => t.n + 1);
  const written = fresh.length ? tickBoxes(io, planFile, fresh) : raw;
  for (const { id, n, already } of targets) io.out(already ? `already ticked: ${id}` : clean(written[n] ?? ''));
  return 0;
}

/**
 * Each ID's item, in the order given: its line's index and its stub target. An ID already ticked, or given before
 * in the batch, is `already`. The first ID no item has ends the command.
 */
function tickTargets(
  ids: string[], p: Plan, raw: string[], planName: () => string,
): { id: string; n: number; target: string; already: boolean }[] {
  const seen = new Set<number>();
  return ids.map((id) => {
    const item = p.byId.get(id);
    const line = item && raw[item.start - 1];
    if (!item || line === undefined) die(`no item ${id} in ${planName()}`, 1);
    const n = item.start - 1;
    const already = seen.has(n) || /^- \[[xX]\]/.test(line);
    seen.add(n);
    return { id, n, target: item.stubTarget, already };
  });
}

// Any ID that starts with G and a capital, wider than the three green types: validate accepts a GX01, and tick
// refuses it too while its target is stubbed.
const GREEN_LIKE_ID = /^G[A-Z].*[0-9]/;

/**
 * A green item claims its class is implemented. Where the log records the file stabilization stubbed for that class
 * and the marker is still in it, the whole batch is refused.
 */
function refuseStubbedGreens(io: Io, log: string, items: { id: string; target: string }[]): void {
  let refused = false;
  for (const { id, target } of items) {
    if (!GREEN_LIKE_ID.test(id)) continue;
    if (target === '') continue;
    const left = stubsLeft(io, readLines(io, log), target);
    if (left.length === 0) continue;
    io.err(`${id}: \`${target}\` still carries the stub marker:`);
    for (const l of left) io.err(`  ${l}`);
    refused = true;
  }
  if (refused) die('nothing ticked - implement the stub or remove its marker first', 1);
}

/** Leaves the item open and records the note as the next RL entry of the log's Run Log. */
function block(io: Io, o: Options): number {
  const [id, note] = o.args;
  if (!id || !note) die('block needs an item ID and a note');
  if (o.args.length > 2) die('block takes one ID and one note - quote the note');
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const p = readWhole(io, planFile, log);
  if (!p.byId.has(id)) die(`no item ${id} in ${fromRoot(io, planFile)}`, 1);
  requireLog(io, log);
  const label = appendRunLogEntry(io, log, id, note, p.lastEntry);
  io.out(`${id} left open; recorded as ${label} in ${fromRoot(io, log)}`);
  return 0;
}

// ---------------------------------------------------------------------------------------------- validate

function validate(io: Io, o: Options): number {
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  const hasLog = isFile(io, log);
  const p = readPlan(io, planFile, log);
  // Each group is printed as it is found: a check further down may still stop the command.
  let problems = 0;
  const report = (lines: string[]): void => {
    for (const line of lines) io.out(line);
    problems += lines.length;
  };
  report(planProblems(p));
  report(hasLog
    ? suiteProblems(io, log)
    : [`no plan log at ${fromRoot(io, log)} - the review findings and the run log live there`]);
  const lines = readLines(io, planFile);
  const format = formatLineProblem(fromRoot(io, planFile), lines);
  report(format ? [format] : []);
  report(specProblems(io, planFile, lines));
  report(scenarioProblems(io, planFile, lines));
  report(updateProblems(io, p));
  if (problems > 0) return 1;
  io.out(`${fromRoot(io, planFile)}: ${p.items.length} items, ${p.entries.length} run-log entries, no problems`);
  return 0;
}

// ------------------------------------------------------------------------------------ stub, stubs, suite, snapshot

function stub(io: Io, o: Options): number {
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  readWhole(io, planFile, log);
  requireLog(io, log);
  return recordStubs(io, log, o.args, o.marker);
}

/** Every recorded file still carrying the marker. Exit 1 while any does. */
function stubs(io: Io, o: Options): number {
  const planFile = resolvePlan(io, o);
  return checkStubs(io, logOf(o, planFile));
}

function suite(io: Io, o: Options): number {
  const sub = o.args[0] ?? '';
  if (sub !== 'record' && sub !== 'check') die('suite takes record or check');
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  requireLog(io, log);
  if (sub === 'check') return suiteCheck(io, log);
  const { stage, total, skipped, verdict } = o;
  return suiteRecord(io, log, suiteRun({ stage, total, skipped, verdict, paths: o.args.slice(1) }));
}

function snapshot(io: Io, o: Options): number {
  const [sub = '', name = '', ...paths] = o.args;
  if (sub !== 'take' && sub !== 'changed' && sub !== 'drop') die('snapshot takes take, changed or drop');
  const planFile = resolvePlan(io, o);
  const log = logOf(o, planFile);
  requireLog(io, log);
  if (sub === 'drop') return snapshotDrop(io, log);
  if (!name) die(`snapshot ${sub} needs a name`);
  return sub === 'take' ? snapshotTake(io, log, name, paths) : snapshotChanged(io, log, name, paths, o.patch);
}
