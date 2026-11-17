// Every git call the scripts make. Git's stderr is never shown. A call that fails is null, never an exception.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { below, canonical, dirOf, isDirAt, nativeDir, nativePath, realPath, slashed, under } from './paths.ts';

/**
 * `git <args>` run in a directory: all it printed, or null when it failed or the directory is missing. The
 * repository is the one the directory lies in: a GIT_DIR or work tree inherited from a git hook is dropped.
 */
function git(
  cwd: string, args: string[], options: { index?: string; maxBuffer?: number } = {},
): string | null {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  if (options.index !== undefined) env.GIT_INDEX_FILE = options.index;
  try {
    return execFileSync('git', args, {
      cwd: nativeDir(cwd), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env, maxBuffer: options.maxBuffer,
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

/**
 * Tracked and untracked-but-not-ignored files, outside docs/, sorted. A repository nested in this one adds its
 * own files under its directory, its docs/ left out too: a module may be a repository of its own. It is nested
 * as a directory git does not track, one it ignores, or a submodule. A linked worktree of this repository is not
 * one. Null outside a repository: no list exists.
 */
export function projectFiles(root: string): string[] | null {
  // -z: without it git prints a name outside ASCII quoted and escaped, "\320\242...", which opens nothing.
  const listing = git(root, ['ls-files', '-co', '--exclude-standard', '-z'], { maxBuffer: 256 * 1024 * 1024 });
  if (listing === null) return null;
  const listed = listing.split('\0').filter((f) => f !== '');
  // Git prints an untracked repository as its directory with a slash after it, and never looks inside.
  const untracked = listed.filter((f) => f.endsWith('/')).map((f) => f.slice(0, -1));
  const nested = [...new Set([...untracked, ...gitlinks(root), ...ignoredRepos(root)])];
  const files = listed.filter((f) => !f.endsWith('/') && !f.startsWith('docs/') && !nested.includes(f));
  const own = commonDir(root);
  for (const dir of nested) {
    const at = `${root}/${dir}`;
    // A linked worktree of this repository holds the same classes a second time: it is no module.
    const inside = isRepoTop(at) && commonDir(at) !== own ? projectFiles(at) : null;
    for (const f of inside ?? []) files.push(`${dir}/${f}`);
  }
  return files.sort();
}

/** The directories the repository records as another repository's commit: a submodule, with a .gitmodules or not. */
function gitlinks(root: string): string[] {
  const staged = git(root, ['ls-files', '-s', '-z'], { maxBuffer: 256 * 1024 * 1024 }) ?? '';
  // "<mode> <object> <stage>\t<path>": a submodule's mode is 160000.
  return staged.split('\0').filter((l) => l.startsWith('160000 ')).map((l) => l.slice(l.indexOf('\t') + 1));
}

/** The directories the repository ignores that hold a repository of their own. A build folder holds none. */
function ignoredRepos(root: string): string[] {
  const ignored = git(root, ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z'],
    { maxBuffer: 256 * 1024 * 1024 }) ?? '';
  return ignored.split('\0').filter((f) => f.endsWith('/')).map((f) => f.slice(0, -1))
    .filter((dir) => existsSync(join(nativeDir(root), dir, '.git')));
}

/** The git directory a repository shares with its linked worktrees, in one spelling; null outside a repository. */
function commonDir(cwd: string): string | null {
  const dir = line(git(cwd, ['rev-parse', '--git-common-dir']));
  if (dir === null || dir === '') return null;
  return canonical(isAbsolute(dir) || /^[A-Za-z]:/.test(dir) ? dir : join(nativeDir(cwd), dir));
}

/** Whether a directory is the top of a repository of its own, not a folder inside one. */
function isRepoTop(dir: string): boolean {
  return isDirAt(nativePath(dir)) && git(dir, ['rev-parse', '--show-prefix'])?.trim() === '';
}

/** Whether git ignores a path of the repository, tracked or not. */
export function isIgnored(root: string, path: string): boolean {
  return git(root, ['check-ignore', '-q', '--no-index', '--', path]) !== null;
}

/**
 * A hash of the working tree under the paths, as git would store it: they are staged into a throwaway index and
 * write-tree prints the tree id. No commit, no ref, the real index untouched, ignored files left out. A path that
 * is gone or ignored adds nothing: git refuses to stage one, and what a gone path held reads as deleted. What lies
 * under a path of `without` is left out wherever it sits.
 */
export function treeHash(root: string, paths: string[], without: string[] = []): string | null {
  const dir = gitDir(root);
  if (dir === null) return null;
  // The index must not exist yet: git refuses an empty index file.
  const index = `${dir}/index.plan-tmp.${process.pid}.${randomUUID()}`;
  const removeIndex = () => { try { unlinkSync(index); } catch { /* not there */ } };
  removeIndex();
  try {
    const staged = paths.filter((p) => existsSync(join(nativeDir(root), p)) && !isIgnored(root, p));
    // safecrlf=true would refuse a file whose line ends git converts.
    const add = ['-c', 'core.safecrlf=false', 'add', '-A', '--', ...staged, ...without.map((p) => `:(exclude)${p}`)];
    if (staged.length > 0 && git(root, add, { index }) === null) return null;
    return git(root, ['write-tree'], { index })?.trim() ?? null;
  } finally {
    removeIndex();
  }
}

/** A path's repository and its place in it: "." for the top itself. */
export interface Placed {
  top: string;
  rel: string;
}

/**
 * The repository an absolute path lies in, found from the path and never from the working directory: modules
 * opened from one folder may each be a repository of their own. A path that does not exist is placed by its
 * nearest existing directory. Null outside every repository.
 */
export function repoAt(path: string): Placed | null {
  let dir = path;
  while (!isDirAt(nativePath(dir))) {
    const up = dirOf(dir);
    if (up === dir || up === '.') return null;
    dir = up;
  }
  const found = topLevel(dir);
  if (found === null) return null;
  const top = slashed(found);
  // A folder that is a link into another repository lies below that repository only by its real path.
  const rel = below(top, path) ?? below(top, realPath(path));
  return rel === null ? null : { top, rel: rel === '' ? '.' : rel };
}

const KEPT = 'refs/tdd-sdlc';

/**
 * Names a tree with a ref of its own, so `git gc` never prunes it. No branch, no commit: `git log` shows nothing.
 * The owner is part of the name, so two owners keeping the same tree each hold a ref.
 */
export function keepTree(top: string, owner: string, hash: string): boolean {
  return git(top, ['update-ref', `${KEPT}/${owner}/${hash}`, hash]) !== null;
}

/** Whether git still holds a tree: one no ref keeps is pruned in time. */
export function hasTree(top: string, hash: string): boolean {
  return git(top, ['cat-file', '-e', `${hash}^{tree}`]) !== null;
}

/** Removes the ref keepTree wrote. A ref already gone is no failure. */
export function dropTree(top: string, owner: string, hash: string): void {
  git(top, ['update-ref', '-d', `${KEPT}/${owner}/${hash}`]);
}

export interface Change {
  kind: 'added' | 'modified' | 'deleted' | 'renamed';
  path: string;
  /** A renamed file's earlier path. */
  from?: string;
}

/**
 * What differs between two trees under the paths, a rename read as one. A file renamed into the paths or out of
 * them is a rename too: the trees are compared whole, and a change is kept when either side of it lies under a
 * path. Git given the paths would pair no rename across their edge. Null when a tree is gone.
 */
export function treeChanges(top: string, from: string, to: string, paths: string[]): Change[] | null {
  const out = git(top, ['diff-tree', '-r', '-M', '--name-status', '-z', from, to], { maxBuffer: 256 * 1024 * 1024 });
  if (out === null) return null;
  const inPaths = (file: string): boolean => paths.some((p) => under(p, file));
  return allChanges(out).filter((c) => inPaths(c.path) || (c.from !== undefined && inPaths(c.from)));
}

/** `diff-tree --name-status -z` output as changes. */
function allChanges(out: string): Change[] {
  const words = out.split('\0');
  const changes: Change[] = [];
  for (let i = 0; i + 1 < words.length; i += 2) {
    const status = (words[i] ?? '')[0];
    const path = words[i + 1] ?? '';
    if (status === 'R' || status === 'C') {
      const now = words[i + 2] ?? '';
      changes.push(status === 'R' ? { kind: 'renamed', path: now, from: path } : { kind: 'added', path: now });
      i += 1;
    } else {
      changes.push({ kind: status === 'A' ? 'added' : status === 'D' ? 'deleted' : 'modified', path });
    }
  }
  return changes;
}

/**
 * The same difference as a patch, each file named below `prefix`: '' when nothing differs. Both sides of a rename
 * are compared, so a line the renamed file lost is printed as removed. Null when a tree is gone.
 */
export function treePatch(top: string, from: string, to: string, paths: string[], prefix = ''): string | null {
  const changes = treeChanges(top, from, to, paths);
  if (changes === null) return null;
  const below = prefix === '' ? '' : `${prefix}/`;
  const shape = ['-r', '-M', '-p', '--no-color', `--src-prefix=a/${below}`, `--dst-prefix=b/${below}`];
  let text = '';
  // Each changed file is named as it is, never as a pattern: git pairs a rename only when it is given both sides.
  for (const files of batches(changes.map((c) => (c.from === undefined ? [c.path] : [c.from, c.path])))) {
    const diff = ['-c', 'core.quotepath=false', '--literal-pathspecs', 'diff-tree', ...shape, from, to, '--', ...files];
    const out = git(top, diff, { maxBuffer: 256 * 1024 * 1024 });
    if (out === null) return null;
    text += out;
  }
  return text;
}

/** Windows refuses a command line of some 32,000 characters. One call names fewer than half of that. */
const ARGUMENTS = 16000;

/** The groups in order, as lists one git call can name. A group is never split: a rename keeps both its sides. */
export function batches(groups: string[][]): string[][] {
  const all: string[][] = [];
  let size = 0;
  for (const group of groups) {
    const length = group.reduce((n, file) => n + file.length + 3, 0);
    const last = all[all.length - 1];
    if (last === undefined || size + length > ARGUMENTS) {
      all.push([...group]);
      size = length;
    } else {
      last.push(...group);
      size += length;
    }
  }
  return all;
}
