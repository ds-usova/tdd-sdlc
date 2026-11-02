// The one entry point every plugin script calls: `node sdlc.mjs <format> <command> [args]`, or
// `node sdlc.mjs hook <name>` for a hook. Each scripts/<format>/<format>.sh and scripts/hooks/<name>.sh is a shim
// that runs this with its own name.

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Cli } from './core/checklist-cli.ts';
import { runCli } from './core/checklist-cli.ts';
import { findRepoRoot } from './core/git.ts';
import type { Io } from './core/io.ts';
import { Exit, reason } from './core/io.ts';
import { own } from './core/lookup.ts';
import { refuseOldNode } from './core/node-floor.ts';
import type { Script } from './core/scripts.ts';
import { cost } from './cost/cost.ts';
import { design } from './formats/design.ts';
import { findings } from './formats/findings.ts';
import { fix } from './formats/fix.ts';
import { plan } from './formats/plan.ts';
import { rework } from './formats/rework.ts';
import { upgrade } from './formats/upgrade.ts';
import type { ScriptResult } from './hooks/hook.ts';
import { hookMain } from './hooks/run.ts';

/** A format that is not a step checklist parses its own command line. */
interface Runner {
  run(io: Io, argv: string[]): number;
}

const FORMATS: Record<Script, Cli<string> | Runner> = { rework, design, findings, upgrade, fix, cost, plan };

/** Runs one script call. Output goes through io; the exit code is returned. */
export function run(argv: string[], io: Io): number {
  const cli = own(FORMATS, argv[0] ?? '');
  if (!cli) {
    io.err(`unknown script '${argv[0] ?? ''}' - one of ${Object.keys(FORMATS).join(', ')}`);
    return 2;
  }
  try {
    return 'run' in cli ? cli.run(io, argv.slice(1)) : runCli(io, cli, argv.slice(1));
  } catch (e) {
    if (e instanceof Exit) {
      if (e.message) io.err(e.message);
      return e.code;
    }
    // A crash must not share a code with "validate found problems": a caller would read it as a verdict.
    io.err(`sdlc: internal error in ${argv.slice(0, 2).join(' ')}: ${reason(e)}`);
    return 70;
  }
}

/** The real process: stdout, stderr, the working directory and its repository. */
function processIo(): Io {
  const cwd = process.cwd();
  return {
    cwd,
    repoRoot: findRepoRoot(cwd),
    out: (line) => process.stdout.write(line + '\n'),
    err: (line) => process.stderr.write(line + '\n'),
  };
}

/** Runs one script call in `cwd` and keeps what it printed: how a hook calls a script. */
export function captured(argv: string[], cwd: string): ScriptResult {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(argv, { cwd, repoRoot: findRepoRoot(cwd), out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out, err };
}

/** Whether this file was run rather than imported: the script node was given is this file, links followed. */
function isMain(): boolean {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false; // argv[1] names no file: node -e, or a REPL
  }
}

const main = isMain();
const tooOld = main ? refuseOldNode(process.argv.slice(2), process.versions.node) : null;
if (tooOld) {
  process.stderr.write(tooOld.line + '\n');
  process.exitCode = tooOld.code;
}
// `sdlc.mjs hook <name>` runs a hook on the payload on stdin; anything else is a script call.
else if (main && process.argv[2] === 'hook') process.exitCode = hookMain(process.argv[3] ?? '', captured);
else if (main) process.exitCode = run(process.argv.slice(2), processIo());
