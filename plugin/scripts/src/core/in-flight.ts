// Finding the one piece of work in flight under docs/ when a command is not told which.
// Also the piece of work a directory belongs to, the one a command names and the files it holds, and the line a
// progress table prints per file.

import { absolutePath, fromRoot, isDir, isFile } from './files.ts';
import type { Io } from './io.ts';
import { Exit, die } from './io.ts';
import { baseName, canonical, dirOf } from './paths.ts';
import { findFiles } from './search.ts';

/** What to look for, and what to say when there is not exactly one. */
interface InFlightSearch {
  /** The file a piece of work in flight holds: "plan.md", or "review/cost.jsonl" with the directory it sits in. */
  file: string;
  /** How many directories below docs/ it may sit: 2 is docs/<task>/plan.md. */
  depth: number;
  /** What the piece of work is called in messages: "task", "plan". */
  noun: string;
  /** The piece of work a found file belongs to, such as its task directory. Defaults to the file itself. */
  owner?(path: string): string;
  /** The message when none is found. */
  none: string;
  /** The exit code for none. Defaults to 2. */
  noneCode?: number;
  /** The first line when several are found. Each one found follows on a line of its own. */
  several(count: number, noun: string): string;
  /** How each one found is printed under that line. */
  item(owner: string): string;
}

/**
 * Every `file` under docs/, inside a task directory there, at most `depth` deep. Files under
 * docs/implemented/ are archived and left out. Only the part below docs/ is matched, so a repository that
 * itself sits under a directory named "implemented" still finds its work.
 */
function inFlight(io: Io, file: string, depth: number): string[] {
  const docs = `${io.repoRoot}/docs`;
  return findFiles(io, docs, [baseName(file)], depth).filter((p) => {
    const below = p.slice(docs.length + 1);
    return below.includes('/') && `/${below}`.endsWith(`/${file}`) && !below.startsWith('implemented/');
  });
}

/** The one piece of work in flight. None, or several, stops the command with the search's messages. */
export function oneInFlight(io: Io, search: InFlightSearch): string {
  const owner = search.owner ?? ((p: string) => p);
  const found = [...new Set(inFlight(io, search.file, search.depth).map(owner))];
  const [one, ...others] = found;
  if (one === undefined) die(search.none, search.noneCode ?? 2);
  if (others.length > 0) {
    io.err(search.several(found.length, search.noun));
    for (const f of found) io.err(search.item(f));
    throw new Exit(2);
  }
  return one;
}

/**
 * The piece of work an absolute directory belongs to: the directory right under docs/ or docs/implemented/ that
 * holds it. Walking up to that level is exact, where looking for a sibling file is not. Outside docs/, `inDocs`
 * is false and `dir` is where the walk stopped: the repository's top, or the file system's.
 */
export function workDirOf(io: Io, start: string): { dir: string; inDocs: boolean } {
  // Compared in canonical form: `start` may spell the repository otherwise than git prints it.
  const root = canonical(io.repoRoot);
  const docs = `${root}/docs`;
  let dir = start;
  while (dir !== '/' && canonical(dir) !== root) {
    const parent = dirOf(dir);
    // "C:" or "." is no directory of the walk: read as a path, it would be the working directory.
    if (parent === dir || !parent.includes('/')) break;
    const there = canonical(parent);
    if (there === docs || there === `${docs}/implemented`) return { dir, inDocs: true };
    dir = parent;
  }
  return { dir, inDocs: false };
}

/**
 * The piece of work a command names: a directory as given, or the one `ownerOf` finds for a file in it. Neither
 * stops the command with "no such <what>".
 */
export function workDirFrom(io: Io, target: string, what: string, ownerOf: (file: string) => string): string {
  if (isDir(io, target)) return absolutePath(io, target);
  if (!isFile(io, target)) die(`no such ${what}: ${target}`);
  return ownerOf(target);
}

/** The files of these names a piece of work holds, in its directory or one level down. */
export function filesOfWork(io: Io, dir: string, names: string[]): string[] {
  return findFiles(io, dir, names, 2);
}

/** As filesOfWork, but none stops the command. */
export function workFiles(io: Io, dir: string, names: string[]): string[] {
  const files = filesOfWork(io, dir, names);
  if (files.length === 0) die(`${fromRoot(io, dir)} holds no ${names.join(' or ')}`, 1);
  return files;
}

const NAME_WIDTH = 34;
const COUNT_WIDTH = 3;

/** One file's line of a progress table: its name, done/total, and its state. */
export function progressLine(name: string, done: number, total: number, state: string): string {
  const counts = `${String(done).padStart(COUNT_WIDTH)}/${String(total).padEnd(COUNT_WIDTH)}`;
  return `  ${name.padEnd(NAME_WIDTH)} ${counts}  ${state}`;
}
