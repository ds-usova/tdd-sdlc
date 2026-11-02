// The questions about a whole bug rather than one fix file: finding the bug directory, whether every fix it holds
// is finished (`task`), and which attempts its logs hold (`attempts`).
//
// A bug owns one directory directly under docs/ - or under docs/implemented/ once archived - and its fix files sit
// in it or one level deeper.

import type { Cli } from '../core/checklist-cli.ts';
import { Session } from '../core/checklist-cli.ts';
import { oneInFlight, progressLine, workDirFrom, workDirOf, workFiles } from '../core/in-flight.ts';
import { absolutePath, fromRoot } from '../core/files.ts';
import { below, dirOf } from '../core/paths.ts';
import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { SEP, pad2 } from '../core/text.ts';

/** fix.sh's command line. Its depth under docs/ is always given: a per-module fix sits one level lower. */
export type FixCli = Cli<string> & { mainDepth: number };

/** The path with `dir` and its slash taken off, or the path as it is outside `dir`. */
function relative(dir: string, path: string): string {
  return below(dir, path) || path;
}

// ---------------------------------------------------------------------------------------------- the bug

/**
 * The bug directory a file belongs to: the directory right under docs/ or docs/implemented/ that holds it. Walking
 * up to that level is exact, where looking for a sibling bug.md is not.
 */
function bugDirOf(io: Io, path: string): string {
  const work = workDirOf(io, dirOf(absolutePath(io, path)));
  // Outside docs/, the repository root would report every fix.md as this bug's.
  if (!work.inDocs) die(`${path} is not inside a bug directory under docs/`);
  return work.dir;
}

/** The bug directory a command was pointed at: a directory, or a file inside one. */
function bugDirFrom(io: Io, target: string): string {
  return workDirFrom(io, target, 'fix file or bug directory', (file) => bugDirOf(io, file));
}

/** The one bug with a fix in flight under docs/. */
function bugInFlight(io: Io, fix: FixCli): string {
  return oneInFlight(io, {
    file: fix.mainFile,
    depth: fix.mainDepth,
    noun: 'bug',
    owner: (file) => bugDirOf(io, file),
    none: 'no bug directory under docs/ holds a fix - name one',
    several: (count, noun) => `docs/ holds ${count} ${noun}s in flight - name one:`,
    item: (dir) => `  ${fromRoot(io, dir)}`,
  });
}

// ---------------------------------------------------------------------------------------------- task

/** Every fix file of the bug, its done/total, and whether all are finished. An abandoned step counts as closed. */
export function task(io: Io, fix: FixCli, target: string): number {
  const bugDir = target ? bugDirFrom(io, target) : bugInFlight(io, fix);
  const fixes = workFiles(io, bugDir, ['fix.md']);
  io.out(fromRoot(io, bugDir));
  let open = 0;
  for (const f of fixes) {
    const { steps } = new Session(io, fix, f, '').parsed();
    const done = steps.filter((s) => s.ticked).length;
    const abandoned = steps.filter((s) => !s.ticked && s.abandoned).length;
    let state = 'open';
    if (steps.length > 0 && done + abandoned === steps.length) {
      state = abandoned ? `complete, ${abandoned} abandoned` : 'complete';
    } else {
      open++;
    }
    io.out(progressLine(relative(bugDir, f), done, steps.length, state));
  }
  if (open > 0) {
    io.out(`${open} of ${fixes.length} still open`);
    return 1;
  }
  io.out('every fix complete - nothing is open in this bug');
  return 0;
}

// ---------------------------------------------------------------------------------------------- attempts

/** "AT01–AT03" when the IDs run 1..n without a gap, the list otherwise, "—" for none. */
function attemptRange(ids: string[]): string {
  const [first] = ids;
  const last = ids.at(-1);
  if (first === undefined || last === undefined) return '—';
  if (ids.length === 1) return first;
  const contiguous = ids.every((id, i) => id === `AT${pad2(i + 1)}`);
  return contiguous ? `${first}–${last}` : ids.join(',');
}

/** The attempt IDs every log of the bug holds, as one line. */
export function attempts(io: Io, fix: FixCli, target: string): number {
  if (!target) die('attempts needs a bug directory or a fix inside one');
  const bugDir = bugDirFrom(io, target);
  const files = workFiles(io, bugDir, ['bug.md', 'fix.md']);
  const parts = files.map((f) => {
    const s = new Session(io, fix, f, '');
    return `${relative(bugDir, s.logPath())} ${SEP} ${attemptRange(s.parsed().attempts.map((a) => a.id))}`;
  });
  io.out(parts.join(', '));
  return 0;
}
