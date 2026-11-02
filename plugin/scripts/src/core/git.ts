// Every git call the scripts make. Git's stderr is never shown. A call that fails is null, never an exception.

import { execFileSync } from 'node:child_process';
import { unlinkSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { nativeDir, slashed } from './paths.ts';

/** `git <args>` run in a directory: all it printed, or null when it failed or the directory is missing. */
function git(
  cwd: string, args: string[], options: { env?: NodeJS.ProcessEnv; maxBuffer?: number } = {},
): string | null {
  try {
    return execFileSync('git', args, {
      cwd: nativeDir(cwd), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...options,
    });
  } catch {
    return null;
  }
}

/** What git printed, without the line end after it. */
function line(out: string | null): string | null {
  return out === null ? null : out.replace(/\r?\n$/, '');
}

/** The repository's top directory, with forward slashes; cwd outside a repository. */
export function findRepoRoot(cwd: string): string {
  return git(cwd, ['rev-parse', '--show-toplevel'])?.trim() ?? slashed(cwd);
}

/** The repository's top directory seen from cwd; null outside a repository. */
export function topLevel(cwd: string): string | null {
  return line(git(cwd, ['rev-parse', '--show-toplevel']));
}

/** The repository's git directory seen from cwd, made absolute against it; null outside a repository. */
export function gitDir(cwd: string): string | null {
  const dir = line(git(cwd, ['rev-parse', '--git-dir']));
  if (dir === null || dir === '') return null;
  return isAbsolute(dir) || /^[A-Za-z]:/.test(dir) ? dir : slashed(join(nativeDir(cwd), dir));
}

/** A file's content at a commit, or null when the commit does not hold it. */
export function gitShow(root: string, commit: string, path: string): string | null {
  return git(root, ['show', `${commit}:${path}`], { maxBuffer: 64 * 1024 * 1024 });
}

/** Tracked and untracked-but-not-ignored files, outside docs/, sorted. Null outside a repository: no list exists. */
export function projectFiles(root: string): string[] | null {
  // -z: without it git prints a name outside ASCII quoted and escaped, "\320\242...", which opens nothing.
  const listing = git(root, ['ls-files', '-co', '--exclude-standard', '-z'], { maxBuffer: 256 * 1024 * 1024 });
  if (listing === null) return null;
  return listing.split('\0').filter((f) => f !== '' && !f.startsWith('docs/')).sort();
}

/**
 * A hash of the working tree under the paths, as git would store it: they are staged into a throwaway index and
 * write-tree prints the tree id. No commit, no ref, the real index untouched, ignored files left out.
 */
export function treeHash(root: string, paths: string[]): string | null {
  const dir = gitDir(root);
  if (dir === null) return null;
  // The index must not exist yet: git refuses an empty index file.
  const index = `${dir}/index.plan-tmp.${process.pid}`;
  const removeIndex = () => { try { unlinkSync(index); } catch { /* not there */ } };
  removeIndex();
  try {
    const env = { ...process.env, GIT_INDEX_FILE: index };
    if (git(root, ['add', '-A', '--', ...paths], { env }) === null) return null;
    return git(root, ['write-tree'], { env })?.trim() ?? null;
  } finally {
    removeIndex();
  }
}
