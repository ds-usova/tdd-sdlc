// The plan log's Snapshots section. A snapshot is the tree under a module's paths at a named moment, kept by a
// ref so a later check can ask what changed since. No commit is made and the user's own index is untouched.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { createHash } from 'node:crypto';
import { absolutePath, fromRoot, readLines, readRawLines, recordedPath, writeLines } from '../core/files.ts';
import { dropTree, hasTree, keepTree, treeChanges, treeHash, treePatch } from '../core/git.ts';
import { below, canonical, dirOf, under } from '../core/paths.ts';
import { clean } from '../core/lines.ts';
import { sectionRange } from '../core/sections.ts';
import type { PlacedPath } from './plan-log-entries.ts';
import { addEntry, besideLog, byRepo, entryPaths, oneRepo, pathList } from './plan-log-entries.ts';

const SNAPSHOTS = '## Snapshots';

/** A Snapshots entry as `snapshot take` writes it. */
const ENTRY = /^- ([a-z][a-z0-9-]*) · tree ([0-9a-f]+) · paths: (.*)$/;

interface Snapshot {
  name: string;
  hash: string;
  /** Relative to the directory the command reads paths against, as given to `take`. */
  paths: string[];
}

/** The log's Snapshots entries that read; a line in another shape is not one. */
function snapshots(io: Io, log: string): Snapshot[] {
  const lines = readLines(io, log);
  const range = sectionRange(lines, SNAPSHOTS);
  if (!range) return [];
  return lines.slice(range[0], range[1] + 1).flatMap((line) => {
    const m = ENTRY.exec(line);
    if (!m) return [];
    const [, name = '', hash = '', paths = ''] = m;
    return [{ name, hash, paths: pathList(paths) }];
  });
}

function checkName(name: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) die('a snapshot name is lower-case letters, digits and dashes: start, seam');
}

/** The one repository a snapshot's paths lie in, or null once it cannot be found. */
function repoOf(io: Io, s: Snapshot): { top: string; placed: PlacedPath[] } | null {
  const repo = oneRepo(io.repoRoot, s.paths);
  return typeof repo === 'string' ? null : repo;
}

/**
 * The log's name in a ref: its directory from the top in lower-case letters, digits and dashes, then a few digits
 * of a hash of where it is. The hash tells apart two directories whose names differ only in what the first part
 * drops, and is the same however the path was typed.
 */
function owner(io: Io, log: string): string {
  const dir = dirOf(log);
  const words = fromRoot(io, dir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan';
  const where = createHash('sha1').update(canonical(absolutePath(io, dir)).toLowerCase()).digest('hex').slice(0, 8);
  return `${words}-${where}`;
}

/**
 * Writes "- <name> · tree <hash> · paths: a,b" to Snapshots, one entry per repository the paths lie in. An entry
 * of that name in the same repository is kept as it is: a resumed run must not move its starting point. One whose
 * tree git no longer holds answers nothing, so it is taken again in its place.
 */
export function snapshotTake(io: Io, log: string, name: string, paths: string[]): number {
  checkName(name);
  if (paths.length < 1) die('take needs at least one path');
  const { repos, outside } = byRepo(io.repoRoot, entryPaths(io, paths));
  for (const path of outside) io.err(`${path} is in no git repository - left out of the snapshot`);
  if (repos.size === 0) die('no path is in a git repository - no snapshot taken', 1);
  const have = snapshots(io, log);
  const raw = readRawLines(io, log);
  for (const [top, placed] of repos) {
    const kept = have.find((s) => s.name === name && repoOf(io, s)?.top === top);
    if (kept && hasTree(top, kept.hash)) {
      // `snapshot drop` may have removed the ref while the tree is still there.
      keepTree(top, owner(io, log), kept.hash);
      io.out(`kept: ${name} · tree ${kept.hash.slice(0, 12)} · paths: ${kept.paths.join(',')}`);
      continue;
    }
    const hash = treeHash(top, placed.map((p) => p.rel), besideLog(io, log, top));
    if (hash === null) die(`could not hash the tree in ${top}`);
    if (!keepTree(top, owner(io, log), hash)) die(`could not keep the tree in ${top}`);
    const given = placed.map((p) => p.path).join(',');
    const entry = `- ${name} · tree ${hash} · paths: ${given}`;
    const isGone = (l: string): boolean => {
      const [, itsName, itsHash] = ENTRY.exec(clean(l)) ?? [];
      return kept !== undefined && itsName === name && itsHash === kept.hash;
    };
    const gone = raw.findIndex(isGone);
    if (gone >= 0) raw[gone] = entry;
    else addEntry(raw, SNAPSHOTS, entry);
    io.out(`taken: ${name} · tree ${hash.slice(0, 12)} · paths: ${given}`);
  }
  writeLines(io, log, raw);
  return 0;
}

/**
 * The snapshot's paths the paths asked for leave. One asked for below a snapshot path narrows it; a snapshot path
 * below one asked for is taken whole. With none asked for, all of them.
 */
function scopeOf(s: Snapshot, asked: string[]): string[] {
  if (asked.length === 0) return s.paths;
  return [
    ...asked.filter((a) => s.paths.some((p) => under(p, a))),
    ...s.paths.filter((p) => asked.some((a) => a !== p && under(a, p))),
  ];
}

/** A snapshot's tree and the tree under its paths now, with the paths to compare as their repository places them. */
interface Compared {
  top: string;
  then: string;
  now: string;
  paths: string[];
}

/**
 * Hashes the snapshot's paths again. Null where none of the paths to compare lies in the snapshot's repository: a
 * path inside a repository nested below a snapshot path is another repository's to answer. Exit 1 once the
 * snapshot's repository cannot be found.
 */
function compared(io: Io, log: string, s: Snapshot, scope: string[]): Compared | null {
  const repo = repoOf(io, s);
  if (repo === null) die(`the repository holding ${s.paths.join(', ')} is gone - nothing to compare`, 1);
  const paths = byRepo(io.repoRoot, scope).repos.get(repo.top)?.map((p) => p.rel) ?? [];
  if (paths.length === 0) return null;
  const now = treeHash(repo.top, repo.placed.map((p) => p.rel), besideLog(io, log, repo.top));
  if (now === null) die(`could not hash the tree in ${repo.top}`);
  return { top: repo.top, then: s.hash, now, paths };
}

/** Exit 1: git no longer holds the snapshot's tree. */
function treeGone(s: Snapshot, top: string): never {
  die(`snapshot ${s.name} (tree ${s.hash.slice(0, 12)}) is gone from ${top} - nothing to compare`, 1);
}

/** Prints the difference as a patch. Returns 1 when there was one to print, 0 when nothing differs. */
function printPatch(io: Io, s: Snapshot, c: Compared): number {
  const text = treePatch(c.top, c.then, c.now, c.paths, below(io.repoRoot, c.top) ?? '');
  if (text === null) treeGone(s, c.top);
  if (text.trim() === '') return 0;
  io.out(text.replace(/\n$/, ''));
  return 1;
}

/** Prints "added a/B.java" for each file that differs. Returns how many it printed. */
function printChanges(io: Io, s: Snapshot, c: Compared): number {
  const changes = treeChanges(c.top, c.then, c.now, c.paths);
  if (changes === null) treeGone(s, c.top);
  // A file is printed as the caller would open it: from the directory paths are read against.
  const prefix = below(io.repoRoot, c.top);
  const shown = (file: string): string => (prefix ? `${prefix}/${file}` : file);
  for (const { kind, path, from } of changes) {
    io.out(kind === 'renamed' ? `renamed ${shown(from ?? '')} -> ${shown(path)}` : `${kind} ${shown(path)}`);
  }
  return changes.length;
}

/**
 * Every file under the paths that differs from the named snapshot, untracked files included: "added a/B.java".
 * With no path, everything the snapshot holds. Exit 1 when no snapshot answers: the caller has another way.
 */
export function snapshotChanged(io: Io, log: string, name: string, paths: string[], patch: boolean): number {
  checkName(name);
  const named = snapshots(io, log).filter((s) => s.name === name);
  if (named.length === 0) die(`no snapshot named ${name} in ${fromRoot(io, log)}`, 1);
  const asked = paths.map((f) => recordedPath(io, f));
  let answered = 0;
  let printed = 0;
  for (const s of named) {
    const scope = scopeOf(s, asked);
    if (scope.length === 0) continue;
    const c = compared(io, log, s, scope);
    if (c === null) continue;
    answered += 1;
    printed += patch ? printPatch(io, s, c) : printChanges(io, s, c);
  }
  if (answered === 0) die(`snapshot ${name} holds none of: ${asked.join(', ')}`, 1);
  if (printed === 0) io.out(`nothing changed since ${name}`);
  return 0;
}

/** Removes the ref of every snapshot the log names. The entries stay as the run's history. */
export function snapshotDrop(io: Io, log: string): number {
  let dropped = 0;
  for (const s of snapshots(io, log)) {
    const repo = repoOf(io, s);
    if (repo === null) continue;
    dropTree(repo.top, owner(io, log), s.hash);
    dropped += 1;
  }
  io.out(`dropped: ${dropped} snapshot${dropped === 1 ? '' : 's'}`);
  return 0;
}
