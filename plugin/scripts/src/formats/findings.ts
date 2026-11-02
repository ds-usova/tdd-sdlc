// The findings format: a review's review/findings.md, written and checked only through these commands.
// The arguments and the commands are here. findings-parse.ts says what the file holds and reads it;
// findings-check.ts checks it. findings-write.ts changes it and says how a new entry is written. Every change is
// checked before and after it is made, and the opening count is recomputed each time.

import { mkdirSync } from 'node:fs';
import type { Io } from '../core/io.ts';
import { die, reason } from '../core/io.ts';
import { exists, fromRoot, readLines, readRawLines, resolvePath, writeLines } from '../core/files.ts';
import { dirOf, slashed } from '../core/paths.ts';
import { UNLISTED, testClassExists, testFiles } from '../core/test-classes.ts';
import type { TableSection } from './findings-parse.ts';
import { BLOCK_CLOSINGS, ID_PREFIXES, ROW_CLOSINGS, TABLE_SECTIONS, TEST_REF } from './findings-parse.ts';
import { checkFile, checkLines, noSuchClass, requireValid } from './findings-check.ts';
import {
  blockHeading, bugBlock, closeBlock, commit, criticalBlock, escapeCell, insertFragment, nextId, openRow, testLine,
} from './findings-write.ts';

// ---------------------------------------------------------------------------------------------- arguments

/** A directory means <directory>/review/findings.md; a .md path is the file itself. */
function findingsPath(given: string): string {
  const path = slashed(given);
  return path.endsWith('.md') ? path : `${path.replace(/\/$/, '')}/review/findings.md`;
}

/** A value written on one line of the file. */
function oneLine(flag: string, value: string): void {
  if (/[\n\r]/.test(value)) die(`${flag} must be one line`);
  if (value === '') die(`${flag} must not be empty`);
}

function need(flag: string, value: string): void {
  if (value === '') die(`missing ${flag}`);
  oneLine(flag, value);
}

/** A value written inside backticks. */
function safeCodeSpan(flag: string, value: string): void {
  oneLine(flag, value);
  if (value.includes('`')) die(`${flag} must not contain a backtick`);
}

/** A value written inside a bold heading. */
function safeHeadingText(flag: string, value: string): void {
  oneLine(flag, value);
  if (value.includes('**')) die(`${flag} must not contain '**'`);
}

/** A bug's reproduction must be named TestClass#method and its class must exist. */
function checkTestRef(io: Io, ref: string): void {
  if (!TEST_REF.test(ref)) die(`--test must have the form TestClass#method, not '${ref}'`, 1);
  if (!testClassExists(io, testFiles(io), ref)) {
    die(`--test ${noSuchClass(ref)}`, 1);
  }
}

/** "--flag value" pairs into a map. Every flag takes a value; a flag not in `known` is a usage error. */
function options(args: string[], known: string[]): Map<string, string> {
  const values = new Map<string, string>();
  const rest = [...args];
  for (let flag = rest.shift(); flag !== undefined; flag = rest.shift()) {
    const value = rest.shift();
    if (value === undefined) die(`${flag} needs a value`);
    if (!known.includes(flag)) die(`unknown option: ${flag}`);
    values.set(flag, value);
  }
  return values;
}

/** The value of a flag, empty when it was not given. */
const get = (o: Map<string, string>, flag: string): string => o.get(flag) ?? '';

/** "done or withdrawn"; "done, withdrawn, or wontfix". */
function orList(words: readonly string[]): string {
  if (words.length < 3) return words.join(' or ');
  return `${words.slice(0, -1).join(', ')}, or ${words.slice(-1).join('')}`;
}

/** "done · why", for a `command` that takes the statuses in `closings`. */
function closedStatus(command: string, closings: readonly string[], status: string, why: string): string {
  need('--status', status);
  need('--reason', why);
  if (closings.includes(status)) return `${status} · ${why}`;
  if (ROW_CLOSINGS.includes(status)) die(`${command} does not accept ${status}`);
  return die(`--status must be ${orList(closings)}`);
}

// ---------------------------------------------------------------------------------------------- commands

const USAGE = `Usage:
  findings.sh init <task-or-file> --title <title>
  findings.sh add-bug <task-or-file> --module M --summary S --given G --when W --then T
      --actual A --test TestClass#method --fix F --target PATH
  findings.sh add-critical <task-or-file> --module M --summary S
      --kind <bug|deferred-change|refactoring-candidate> --measured M --grows-because G
      --breaks-as B [--test TestClass#method] --fix F --target PATH
  findings.sh add-refactoring <task-or-file> --module M --what W --why Y
  findings.sh add-deferred <task-or-file> --module M --what W --why Y
  findings.sh add-performance <task-or-file> --module M --test T --threshold T --figure F
  findings.sh close <task-or-file> <RXnn|DXnn|PXnn> --status <done|withdrawn|wontfix> --reason R
  findings.sh close-bug <task-or-file> --test TestClass#method
      --status <done|withdrawn> --reason R
  findings.sh close-critical <task-or-file> --module M --summary S
      --status <done|withdrawn> --reason R
  findings.sh check <task-or-file>

A directory means <directory>/review/findings.md. Mutations validate before and after writing and replace
the file atomically. Exit codes: 0 done; 1 invalid finding, missing test class, or unmatched entry; 2 usage;
3 a test class could not be looked for, outside a git repository; 70 an internal error.`;

export const findings = {
  /** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
  run(io: Io, argv: string[]): number {
    const [command = '', ...args] = argv;
    if (command === '') {
      io.out(USAGE);
      return 2;
    }
    const table = TABLE_SECTIONS.find((t) => t.command === command);
    if (table) return addRow(io, table, args);
    switch (command) {
      case 'init': return init(io, args);
      case 'add-bug': return addBug(io, args);
      case 'add-critical': return addCritical(io, args);
      case 'close': return close(io, args);
      case 'close-bug': return closeBug(io, args);
      case 'close-critical': return closeCritical(io, args);
      case 'check': {
        const [target] = args;
        if (target === undefined || args.length !== 1) die('check needs exactly one task directory or findings file');
        const { report, ok, unlisted } = checkFile(io, findingsPath(target));
        for (const l of report) io.out(l);
        // What the file holds is reported first. A problem found outranks a check that could not run.
        if (unlisted) io.err(UNLISTED);
        if (!ok) return 1;
        return unlisted ? 3 : 0;
      }
      case '-h':
      case '--help':
      case 'help':
        io.out(USAGE);
        return 0;
      default:
        io.err(USAGE);
        return die(`unknown command: ${command}`);
    }
  },
};

function init(io: Io, args: string[]): number {
  const [path, ...rest] = args;
  if (path === undefined) die('init needs a task directory or findings file');
  let title = '';
  for (let flag = rest.shift(); flag !== undefined; flag = rest.shift()) {
    if (flag !== '--title') die(`unknown init argument: ${flag}`);
    const value = rest.shift();
    if (value === undefined) die('--title needs a value');
    title = value;
  }
  need('--title', title);
  const file = findingsPath(path);
  if (exists(io, file)) die(`${file} already exists`, 1);
  try {
    mkdirSync(resolvePath(io, dirOf(file)), { recursive: true });
  } catch (e) {
    die(`could not create ${dirOf(file)}: ${reason(e)}`, 1);
  }
  const lines = [`# Review: ${title}`, '', '**Nothing open.**'];
  if (!checkLines(io, file, lines).ok) die('could not create a valid findings file', 1);
  writeLines(io, file, lines);
  io.out(`created: ${fromRoot(io, file)}`);
  return 0;
}

const ADD_OPTIONS = ['--module', '--summary', '--given', '--when', '--then', '--actual', '--test', '--fix', '--target',
  '--kind', '--measured', '--grows-because', '--breaks-as', '--what', '--why', '--threshold', '--figure'];

/** Adds a fragment to the file, which the caller has found valid. */
function add(io: Io, file: string, section: string, fragment: string[]): void {
  commit(io, file, insertFragment(readRawLines(io, file), section, fragment));
}

function addBug(io: Io, args: string[]): number {
  const [target, ...flags] = args;
  if (target === undefined) die('add-bug needs a task directory or findings file');
  const o = options(flags, ADD_OPTIONS);
  const v = (flag: string): string => get(o, flag);
  for (const flag of ['--module', '--summary', '--given', '--when', '--then', '--actual', '--test', '--fix', '--target']) {
    need(flag, v(flag));
  }
  safeCodeSpan('--module', v('--module'));
  safeHeadingText('--summary', v('--summary'));
  safeCodeSpan('--target', v('--target'));
  checkTestRef(io, v('--test'));
  const file = findingsPath(target);
  requireValid(io, file);
  add(io, file, 'Bug', bugBlock({
    module: v('--module'), summary: v('--summary'), given: v('--given'), when: v('--when'), then: v('--then'),
    actual: v('--actual'), test: v('--test'), fix: v('--fix'), target: v('--target'),
  }));
  io.out(`added bug: ${v('--test')}`);
  return 0;
}

function addCritical(io: Io, args: string[]): number {
  const [target, ...flags] = args;
  if (target === undefined) die('add-critical needs a task directory or findings file');
  const o = options(flags, ADD_OPTIONS);
  const v = (flag: string): string => get(o, flag);
  for (const flag of ['--module', '--summary', '--kind', '--measured', '--grows-because', '--breaks-as', '--fix', '--target']) {
    need(flag, v(flag));
  }
  safeCodeSpan('--module', v('--module'));
  safeHeadingText('--summary', v('--summary'));
  safeCodeSpan('--target', v('--target'));
  // The kind as the file writes it. Only a critical bug names a reproduction.
  const kinds = new Map([
    ['bug', 'bug'],
    ['deferred-change', 'deferred change'],
    ['deferred change', 'deferred change'],
    ['refactoring-candidate', 'refactoring candidate'],
    ['refactoring candidate', 'refactoring candidate'],
  ]);
  const kind = kinds.get(v('--kind'));
  if (!kind) die('--kind must be bug, deferred-change, or refactoring-candidate');
  if (kind === 'bug') {
    need('--test', v('--test'));
    checkTestRef(io, v('--test'));
  } else if (v('--test')) {
    die('--test is only valid for a critical bug');
  }
  const file = findingsPath(target);
  requireValid(io, file);
  add(io, file, 'Critical', criticalBlock({
    module: v('--module'), summary: v('--summary'), kind, measured: v('--measured'),
    growsBecause: v('--grows-because'), breaksAs: v('--breaks-as'), test: v('--test'), fix: v('--fix'),
    target: v('--target'),
  }));
  io.out('added critical finding');
  return 0;
}

/** add-refactoring, add-deferred and add-performance: one numbered row in their table. */
function addRow(io: Io, table: TableSection, args: string[]): number {
  const [target, ...flags] = args;
  if (target === undefined) die(`${table.command} needs a task directory or findings file`);
  const o = options(flags, ADD_OPTIONS);
  const v = (flag: string): string => get(o, flag);
  need('--module', v('--module'));
  safeCodeSpan('--module', v('--module'));
  const cells = table.columns.map((c) => `--${c}`);
  for (const flag of cells) need(flag, v(flag));
  const file = findingsPath(target);
  requireValid(io, file);
  const id = nextId(readLines(io, file), table.prefix);
  add(io, file, table.name, [openRow(id, v('--module'), cells.map(v))]);
  io.out(`added: ${id}`);
  return 0;
}

/** close: a table row by its ID. The row must be open. */
function close(io: Io, args: string[]): number {
  const [path, id, ...flags] = args;
  if (path === undefined || id === undefined) die('close needs a task/file and RXnn, DXnn, or PXnn');
  const o = options(flags, ['--status', '--reason', '--test']);
  if (!new RegExp(`^(${ID_PREFIXES.join('|')})[0-9][0-9]+$`).test(id)) die('close needs an RXnn, DXnn, or PXnn ID');
  const status = escapeCell(closedStatus('close', ROW_CLOSINGS, get(o, '--status'), get(o, '--reason')));
  const file = findingsPath(path);
  requireValid(io, file);
  const raw = readRawLines(io, file);
  const named = new RegExp(`^\\|\\s*${id}\\s*\\|`);
  const openRow = new RegExp(`^\\|\\s*${id}\\s*\\|\\s*open\\s*\\|`);
  const rows = raw.filter((l) => named.test(l));
  const [row] = rows;
  if (row === undefined || rows.length !== 1) die(`found ${rows.length} rows named ${id}; nothing changed`, 1);
  if (!openRow.test(row)) die(`${id} is already closed`, 1);
  commit(io, file, raw.map((l) => (openRow.test(l) ? l.replace(openRow, () => `| ${id} | ${status} |`) : l)));
  io.out(`closed: ${id}`);
  return 0;
}


/** close-bug: the block, Bug or Critical, whose reproduction is the given test. It must be open. */
function closeBug(io: Io, args: string[]): number {
  const [target, ...flags] = args;
  if (target === undefined) die('close-bug needs a task directory or findings file');
  const o = options(flags, ['--status', '--reason', '--test']);
  const ref = get(o, '--test');
  need('--test', ref);
  const status = closedStatus('close-bug', BLOCK_CLOSINGS, get(o, '--status'), get(o, '--reason'));
  const file = findingsPath(target);
  requireValid(io, file);
  const line = testLine(ref);
  closeBlock(io, file, (blocks, raw) => {
    const matches = raw.filter((l) => l.includes(line)).length;
    if (matches !== 1) die(`found ${matches} open or closed blocks for test ${ref}; nothing changed`, 1);
    return blocks.find((b) => b.test === ref);
  }, status, `the block for ${ref} is already closed`);
  io.out(`closed bug: ${ref}`);
  return 0;
}


/** close-critical: the Critical block whose heading is **`module` — summary**. It must be open. */
function closeCritical(io: Io, args: string[]): number {
  const [target, ...flags] = args;
  if (target === undefined) die('close-critical needs a task directory or findings file');
  const o = options(flags, ['--module', '--summary', '--status', '--reason']);
  const [module, summary] = [get(o, '--module'), get(o, '--summary')];
  need('--module', module);
  need('--summary', summary);
  safeCodeSpan('--module', module);
  safeHeadingText('--summary', summary);
  const status = closedStatus('close-critical', BLOCK_CLOSINGS, get(o, '--status'), get(o, '--reason'));
  const file = findingsPath(target);
  requireValid(io, file);
  const heading = blockHeading(module, summary);
  closeBlock(io, file, (blocks) => {
    const found = blocks.filter((b) => b.heading === heading);
    if (found.length !== 1) die(`found ${found.length} Critical blocks for '${module} — ${summary}'; nothing changed`, 1);
    return found[0];
  }, status, `the Critical block for '${module} — ${summary}' is already closed`);
  io.out(`closed critical: ${module} — ${summary}`);
  return 0;
}
