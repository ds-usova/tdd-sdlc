// Paths as strings: their spelling, and what sits at one. Nothing here reads a path against a working
// directory; core/files.ts does that for a command.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Backslashes as slashes. Windows hands paths over with backslashes; every path is matched as a POSIX one. */
export function slashed(s: string): string {
  return s.replace(/\\/g, '/');
}

/**
 * A path as Node can open it. On Windows a mapping file may hold a Git Bash path: /c/x for C:\x, or
 * /tmp/x, which only cygpath can place.
 */
export function nativePath(p: string): string {
  const path = slashed(p);
  if (process.platform !== 'win32' || !path.startsWith('/')) return path;
  const drive = /^\/([a-zA-Z])\//.exec(path)?.[1];
  if (drive) return `${drive.toUpperCase()}:/${path.slice(3)}`;
  try {
    return execFileSync('cygpath', ['-m', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return path;
  }
}

/** A directory as Node opens it: a Git Bash path such as /c/x or /tmp made native; '' stays '.'. */
export function nativeDir(dir: string): string {
  return dir === '' ? '.' : nativePath(dir);
}

/**
 * A path in one spelling, for comparing two paths only: never printed, never written. Links and junctions are
 * resolved, and on Windows the whole path is in lower case, so C:/X, c:/x, /c/x and a junction to it compare
 * equal. A part that does not exist yet is kept, after its nearest existing parent's canonical form.
 */
export function canonical(path: string): string {
  const resolved = (p: string): string => {
    try {
      return slashed(realpathSync.native(p));
    } catch {
      const parent = dirname(p);
      return parent === p ? slashed(p) : `${resolved(parent).replace(/\/$/, '')}/${basename(p)}`;
    }
  };
  const real = resolved(nativePath(path));
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

/** Whether a relative path is a relative directory or lies below it, by spelling alone; "." holds everything. */
export function under(dir: string, path: string): boolean {
  return dir === '.' || path === dir || path.startsWith(`${dir}/`);
}

/** A path with every link resolved, with forward slashes; as given where it does not exist. */
export function realPath(path: string): string {
  try { return slashed(realpathSync.native(nativePath(path))); } catch { return path; }
}

/**
 * The part of an absolute path below an absolute directory, in the path's own spelling: '' for the directory
 * itself, null outside it or when either is relative. The two are compared in their canonical forms.
 */
export function below(dir: string, path: string): string | null {
  if (path === dir) return '';
  if (path.startsWith(`${dir}/`)) return path.slice(dir.length + 1);
  if (!isAbsolute(nativePath(dir)) || !isAbsolute(nativePath(path))) return null;
  const target = canonical(dir);
  for (let p = path; ; p = slashed(dirname(p))) {
    if (canonical(p) === target) return path.slice(p.length).replace(/^\//, '');
    if (slashed(dirname(p)) === p) return null;
  }
}

/**
 * A path below a directory, each part spelled as the directory lists it. Where the disk ignores case or the form
 * of an accented letter, "SRC" and "src" open the same folder and must compare equal. A part that does not exist
 * stays as given, with everything after it.
 */
export function asOnDisk(dir: string, rel: string): string {
  const same = (a: string, b: string): boolean => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
  const parts = rel.split('/');
  let at = nativePath(dir);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    if (part === '.' || part === '') continue;
    if (!existsSync(`${at}/${part}`)) break;
    let listed: string[];
    try { listed = readdirSync(at); } catch { break; }
    const found = listed.includes(part) ? part : listed.find((name) => same(name, part)) ?? part;
    // macOS may list a name decomposed; git records it composed.
    parts[i] = process.platform === 'darwin' ? found.normalize('NFC') : found;
    at = `${at}/${found}`;
  }
  return parts.join('/');
}

/** The directory part of a path written with forward slashes. "a/b/c.md" → "a/b"; "c.md" → ".". */
export function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  if (i < 0) return '.';
  if (i === 0) return '/';
  return path.slice(0, i);
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Whether a file sits at a path Node can open as given. */
export function isFileAt(path: string): boolean {
  try { return statSync(path).isFile(); } catch { return false; }
}

/** Whether a directory sits at a path Node can open as given. */
export function isDirAt(path: string): boolean {
  try { return statSync(path).isDirectory(); } catch { return false; }
}

/** scripts/: the nearest directory of that name above this file, whether it runs built (dist/) or from source. */
export function scriptsDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (basename(dir) !== 'scripts' && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

/** The plugin's root, with forward slashes: the directory above scripts/. agents/ is under it. */
export function pluginRoot(): string {
  return slashed(dirname(scriptsDir()));
}
