// What the plan log's Suite Runs and Snapshots entries share: the paths a tree is hashed under, as given and as
// an entry lists them, the repository that holds them, and the place a new entry goes.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { absolutePath, exists, recordedPath } from '../core/files.ts';
import type { Placed } from '../core/git.ts';
import { isIgnored, repoAt, treeHash } from '../core/git.ts';
import { clean } from '../core/lines.ts';
import { below, dirOf, slashed } from '../core/paths.ts';
import { sectionRange } from '../core/sections.ts';

/**
 * The paths as an entry records them, relative to the repository's top. A usage error: one that does not exist;
 * one holding a comma, which the entry's list could not hold; one git ignores, whose tree would never move.
 */
export function entryPaths(io: Io, paths: string[]): string[] {
  return paths.map((f) => {
    if (!exists(io, f)) die(`no such path: ${f}`);
    const rel = recordedPath(io, f);
    if (rel.includes(',')) die(`a path holding a comma cannot be recorded: ${f}`);
    const placed = repoAt(rel === '.' ? io.repoRoot : `${io.repoRoot}/${rel}`);
    if (placed !== null && isIgnored(placed.top, placed.rel)) die(`git ignores ${f} - its tree cannot be recorded`);
    return rel;
  });
}

/**
 * The log's directory as a repository places it: what no hash takes in. The run writes its plan and its log
 * there, so a tree holding them would read as moved by the entry that records it. Nothing where the repository
 * does not hold the directory, or is the directory.
 */
export function besideLog(io: Io, log: string, top: string): string[] {
  const rel = below(top, absolutePath(io, dirOf(slashed(log))));
  return rel === null || rel === '' ? [] : [rel];
}

/** An entry's "paths: a,b" list as paths. An empty item is dropped. */
export function pathList(list: string): string[] {
  return list.split(',').map((p) => p.trim()).filter((p) => p);
}

/**
 * Puts an entry after the last written line of the section the heading starts, in a file's raw lines. The first
 * entry has one empty line between it and the heading, and an entry has one before a heading that follows. A
 * section that is absent is added at the file's end first.
 */
export function addEntry(raw: string[], heading: string, entry: string): void {
  if (!sectionRange(raw.map(clean), heading)) raw.push('', heading);
  const [start, end] = sectionRange(raw.map(clean), heading)!;
  let last = end;
  while (last > start && clean(raw[last] ?? '') === '') last -= 1;
  const first = last === start;
  // Under a heading with no entry yet, the empty lines there make way for one.
  raw.splice(last + 1, first ? end - start : 0, ...(first ? ['', entry] : [entry]));
  const next = last + (first ? 3 : 2);
  if (next < raw.length && clean(raw[next] ?? '') !== '') raw.splice(next, 0, '');
}

/** A path as it was given under the root, and where its repository puts it. */
export type PlacedPath = Placed & { path: string };

/** Paths under one root, grouped by the repository that holds them; `outside` are those no repository holds. */
export function byRepo(root: string, rels: string[]): { repos: Map<string, PlacedPath[]>; outside: string[] } {
  const repos = new Map<string, PlacedPath[]>();
  const outside: string[] = [];
  for (const path of rels) {
    const placed = repoAt(path === '.' ? root : `${root}/${path}`);
    if (placed === null) outside.push(path);
    else repos.set(placed.top, [...(repos.get(placed.top) ?? []), { ...placed, path }]);
  }
  return { repos, outside };
}

/** The one repository that holds every path of an entry. A string says why there is none. */
export function oneRepo(root: string, rels: string[]): { top: string; placed: PlacedPath[] } | string {
  const { repos, outside } = byRepo(root, rels);
  if (outside.length > 0) return `no git repository holds ${outside.join(', ')}`;
  const first = [...repos][0];
  if (repos.size !== 1 || first === undefined) {
    return `the paths lie in ${repos.size} repositories - hash each one's paths on their own`;
  }
  return { top: first[0], placed: first[1] };
}

/**
 * The tree hash of an entry's paths, taken in the repository that holds them, the log's directory left out. A
 * string says why there is none.
 */
export function treeHashUnder(io: Io, log: string, rels: string[]): { top: string; hash: string } | string {
  const repo = oneRepo(io.repoRoot, rels);
  if (typeof repo === 'string') return repo;
  const hash = treeHash(repo.top, repo.placed.map((p) => p.rel), besideLog(io, log, repo.top));
  return hash === null ? `could not hash the tree in ${repo.top}` : { top: repo.top, hash };
}
