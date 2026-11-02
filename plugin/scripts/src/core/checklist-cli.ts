// The commands every checklist format shares - status, show, tick, block, validate - and the command line around
// them: what a format declares, the session a command works in, reading the command line, and validation.
// A format adds its own commands through `extra` and `standalone`.

import { logFile, takeFlags } from './args.ts';
import type { Io } from './io.ts';
import { die } from './io.ts';
import type { FormatSpec, Parsed } from './checklist.ts';
import { parseChecklist } from './checklist.ts';
import { appendRunLogEntry, printBlocks, tickBoxes } from './checklist-edit.ts';
import { fromRoot, isDir, isFile, readLines } from './files.ts';
import { formatLineProblem } from './format-line.ts';
import { own } from './lookup.ts';
import { baseName, dirOf, slashed } from './paths.ts';
import { oneInFlight } from './in-flight.ts';
import { findFiles } from './search.ts';

const COMMANDS = ['status', 'show', 'tick', 'block', 'validate'] as const;
export type Command = (typeof COMMANDS)[number];

/** A format's command line. `Extra` names the commands in its `extra`; the core reads any format as Cli<string>. */
export interface Cli<Extra extends string = never> {
  /** The script's name in messages and the word for its file: "rework". */
  noun: string;
  /** The noun's plural: "fixes". Defaults to the noun and an "s". */
  plural?: string;
  /** The file one in flight is found by under docs/<task>/: "rework.md". */
  mainFile: string;
  /** How deep under docs/ that file may sit: 2 is docs/<task>/rework.md. Defaults to 2. */
  mainDepth?: number;
  /** The files a directory given to validate holds: rework.md and each module's steps.md. */
  dirFiles: string[];
  usage: string;
  spec: FormatSpec;
  /** The skill that writes the log, named when block finds none. Defaults to the noun. */
  writer?: string;
  /** What validate says the log holds when it is missing. Defaults to "the run log lives there". */
  logHolds?: string;
  /** What the log is called beside a file: "fix log". Defaults to "<noun> log". */
  logNoun?(file: string): string;
  /** Commands that refuse to run with no argument at all, before any file is looked for. */
  needsArgs?: (Command | Extra)[];
  /** Runs once the file is read whole, before a command acts on it: a refusal or a warning. */
  guard?(s: Session, command: Command | Extra): void;
  /** Runs after tick has written its boxes. */
  afterTick?(s: Session): void;
  /** Commands of this format alone. Each gets the session and the arguments left after the file. */
  extra?: Record<Extra, (s: Session, args: string[]) => number>;
  /** Commands that find their own files. Each gets the first argument, or --file, or ''. */
  standalone?: Record<string, (io: Io, target: string) => number>;
}

/** One command's view of its work file and log. */
export class Session {
  readonly io: Io;
  readonly cli: Cli<string>;
  readonly file: string;
  readonly log: string;

  constructor(io: Io, cli: Cli<string>, file: string, log: string) {
    this.io = io;
    this.cli = cli;
    this.file = file;
    this.log = log;
  }

  /** The log beside the file, named after its stem: steps.md → steps-log.md. --log overrides it. */
  logPath(): string {
    return this.log || `${dirOf(this.file)}/${baseName(this.file).replace(/\.md$/, '')}-log.md`;
  }

  private cache: Parsed | null = null;

  /** The file and its log, read once per command. */
  parsed(): Parsed {
    this.cache ??= this.readFresh();
    return this.cache;
  }

  readFresh(): Parsed {
    const log = this.logPath();
    return parseChecklist(
      this.cli.spec,
      { name: this.file, lines: readLines(this.io, this.file) },
      isFile(this.io, log) ? { name: log, lines: readLines(this.io, log) } : null,
    );
  }

  /** A file read only as far as an unclosed fence must not answer as a whole one. */
  parseWhole(): Parsed {
    const parsed = this.parsed();
    if (parsed.unclosedFence) {
      this.io.err(`${parsed.unclosedFence}: a fenced block opened here never closes; everything below it was not read`);
      die('read as far as an unclosed fenced block - nothing below it counted', 1);
    }
    return parsed;
  }
}

/** What a command line asks for. A file command's file is '' when none was named: the one in flight is meant. */
type Asked =
  | { kind: 'usage'; code: number }
  | { kind: 'standalone'; run: (io: Io, target: string) => number; target: string }
  | { kind: 'directory'; dir: string; log: string }
  | { kind: 'file'; command: string; file: string; log: string; args: string[] };

/** Runs one command line. Returns the exit code; a usage error or a refusal is thrown as Exit. */
export function runCli(io: Io, cli: Cli<string>, argv: string[]): number {
  const asked = parseCommandLine(io, cli, argv);
  switch (asked.kind) {
    case 'usage':
      io.out(cli.usage);
      return asked.code;
    case 'standalone':
      return asked.run(io, asked.target);
    case 'directory':
      return validateDir(io, cli, asked.dir, asked.log);
    case 'file':
      return runCommand(new Session(io, cli, locate(io, cli, asked.file), asked.log), asked.command, asked.args);
  }
}

/** Refuses a usage error as soon as it is met. Looks at the paths named, but finds no file in flight. */
function parseCommandLine(io: Io, cli: Cli<string>, argv: string[]): Asked {
  const command = argv[0] ?? '';
  if (command === '') return { kind: 'usage', code: 2 };
  let file = '';
  let log = '';
  let args: string[] = [];
  const read = takeFlags(argv.slice(1), { '--file': 'path', '--log': 'path' }, (flag, path) => {
    if (flag === '--file') file = slashed(path);
    else log = logFile(io, path);
  }, (a) => {
    // A mistyped flag must not fall through to the IDs, or the command answers for the default file.
    if (a.startsWith('--')) die(`unknown option '${a}' (try --help)`);
    args.push(a);
  });
  if (!read || command === '--help' || command === '-h') return { kind: 'usage', code: 0 };

  const known: string[] = [...COMMANDS, ...Object.keys(cli.extra ?? {}), ...Object.keys(cli.standalone ?? {})];
  if (!known.includes(command)) die(`unknown command '${command}' (try --help)`);

  const standalone = cli.standalone?.[command];
  if (standalone) return { kind: 'standalone', run: standalone, target: slashed(args[0] ?? file) };
  if (cli.needsArgs?.includes(command) && args.length === 0) die(`${command} needs at least one ID`);

  // A directory validates every file of the work; a path to one file is the same as --file.
  const [first] = args;
  if (command === 'validate' && first !== undefined) {
    const target = slashed(first);
    if (isDir(io, target)) return { kind: 'directory', dir: target, log };
    if (!isFile(io, target)) die(`no such file or directory: ${target}`);
    file = target;
    args = [];
  }

  // A path given positionally names the file on every command. block's ID and note are exempt: a note
  // may well name a file.
  const rest: string[] = [];
  for (const a of args) {
    if (command === 'block' && rest.length < 2) rest.push(a);
    else if (isFile(io, a)) file = slashed(a);
    else rest.push(a);
  }
  return { kind: 'file', command, file, log, args: rest };
}

/** The file named, or the one main file in flight under docs/. */
function locate(io: Io, cli: Cli<string>, file: string): string {
  if (file) {
    if (!isFile(io, file)) die(`no such file: ${file}`);
    return file;
  }
  return oneInFlight(io, {
    file: cli.mainFile,
    depth: cli.mainDepth ?? 2,
    noun: cli.noun,
    none: `no ${cli.mainFile} in flight under docs/ - name one with --file`,
    several: () => `several ${cli.plural ?? `${cli.noun}s`} are in flight; name one with --file:`,
    item: (path) => path,
  });
}

/** A shared command: what it refuses before the format's guard runs, and what it does once the guard lets it. */
interface Shared {
  refuse?(s: Session, args: string[]): void;
  /** False for validate, which lists an unclosed fence among its problems instead of refusing the file. */
  whole?: false;
  act(s: Session, args: string[]): number;
}

const SHARED: Record<Command, Shared> = {
  status: { refuse: hasSteps, act: status },
  show: { refuse: needsIds('show'), act: show },
  tick: { refuse: needsIds('tick'), act: tick },
  block: { refuse: oneIdOneNote, act: block },
  validate: { whole: false, act: (s) => (validateOne(s) ? 0 : 1) },
};

function isCommand(command: string): command is Command {
  return (COMMANDS as readonly string[]).includes(command);
}

/** Every command, shared or the format's own, reaches the guard here and nowhere else: once, before it acts. */
function runCommand(s: Session, command: string, args: string[]): number {
  const shared = isCommand(command) ? SHARED[command] : undefined;
  const act = shared?.act ?? own(s.cli.extra ?? {}, command) ?? die(`unknown command '${command}' (try --help)`);
  shared?.refuse?.(s, args);
  if (shared?.whole !== false) s.parseWhole();
  s.cli.guard?.(s, command);
  return act(s, args);
}

function hasSteps(s: Session): void {
  if (s.parseWhole().steps.length === 0) die(`${s.file} defines no steps`, 1);
}

function needsIds(command: Command): (s: Session, ids: string[]) => void {
  return (_s, ids) => {
    if (ids.length === 0) die(`${command} needs at least one ID`);
  };
}

function oneIdOneNote(_s: Session, args: string[]): void {
  const [id, note] = args;
  if (!id || !note) die('block needs a step ID and a note');
  if (args.length > 2) die('block takes one ID and one note - quote the note');
}

function status(s: Session): number {
  const { steps } = s.parsed();
  const open = steps.filter((st) => !st.ticked && !st.abandoned).map((st) => st.id);
  const abandoned = steps.filter((st) => !st.ticked && st.abandoned).map((st) => st.id);
  const done = steps.filter((st) => st.ticked).length;
  s.io.out(s.file);
  s.io.out(`  ${done}/${steps.length}`);
  if (open.length) s.io.out(`  open: ${open.join(' ')}`);
  if (abandoned.length) s.io.out(`  abandoned: ${abandoned.join(' ')}`);
  if (!open.length && !abandoned.length) s.io.out('  every step is ticked');
  return 0;
}

function show(s: Session, ids: string[]): number {
  const { byId } = s.parsed();
  printBlocks(s.io, readLines(s.io, s.file), ids, (id) => byId.get(id) ?? die(`no such step: ${id}`, 1));
  return 0;
}

function tick(s: Session, ids: string[]): number {
  const { byId } = s.parsed();
  // Every ID is resolved before any line is written, so a typo ticks nothing.
  const targets: number[] = [];
  const ticked: string[] = [];
  for (const id of ids) {
    const step = byId.get(id);
    if (!step) die(`no such step: ${id}`, 1);
    if (step.ticked) {
      s.io.out(`already ticked: ${id}`);
      continue;
    }
    targets.push(step.start);
    ticked.push(id);
  }
  if (targets.length === 0) return 0;
  tickBoxes(s.io, s.file, targets);
  s.cli.afterTick?.(s);
  s.io.out(`ticked: ${ticked.join(' ')}`);
  return 0;
}

function block(s: Session, args: string[]): number {
  const [id = '', note = ''] = args;
  const log = s.logPath();
  const parsed = s.parsed();
  if (!parsed.byId.has(id)) die(`no such step: ${id}`, 1);
  if (!isFile(s.io, log)) {
    die(`no ${s.cli.noun} log at ${fromRoot(s.io, log)} - ${s.cli.writer ?? s.cli.noun} writes it beside the file`);
  }

  const label = appendRunLogEntry(s.io, log, id, note, parsed.lastEntry);
  s.io.out(`${id} left open; recorded as ${label} in ${fromRoot(s.io, log)}`);
  return 0;
}

/** Every file a script validates carries "**Format:** <n>" under its title. */
function checkFormat(s: Session): boolean {
  const problem = formatLineProblem(fromRoot(s.io, s.file), readLines(s.io, s.file));
  if (problem) s.io.out(problem);
  return problem === null;
}

/** "4 steps", "1 attempt". */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function validateOne(s: Session): boolean {
  // Validate lists an unclosed fence among the problems instead of dying on it, and runs no guard.
  const parsed = s.readFresh();
  const log = s.logPath();
  const hasLog = isFile(s.io, log);
  for (const p of parsed.problems) s.io.out(p);
  if (parsed.problems.length === 0 && hasLog) {
    const parts = [count(parsed.steps.length, 'step', 'steps')];
    if (s.cli.spec.attempts) parts.push(count(parsed.attempts.length, 'attempt', 'attempts'));
    parts.push(count(parsed.entries.length, 'run-log entry', 'run-log entries'), 'no problems');
    s.io.out(`${s.file}: ${parts.join(', ')}`);
  }
  let ok = parsed.problems.length === 0;
  if (!checkFormat(s)) ok = false;
  if (!hasLog) {
    const noun = s.cli.logNoun?.(s.file) ?? `${s.cli.noun} log`;
    s.io.out(`no ${noun} at ${fromRoot(s.io, log)} - ${s.cli.logHolds ?? 'the run log lives there'}`);
    ok = false;
  }
  return ok;
}

function validateDir(io: Io, cli: Cli<string>, dir: string, log: string): number {
  if (log) die('--log names one log; a directory validates each file with its own');
  const files = findFiles(io, dir, cli.dirFiles, 2);
  if (files.length === 0) die(`${dir} holds no ${cli.dirFiles.join(' or ')}`, 1);
  let ok = true;
  for (const f of files) if (!validateOne(new Session(io, cli, f, ''))) ok = false;
  return ok ? 0 : 1;
}
