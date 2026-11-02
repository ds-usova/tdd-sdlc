// Searches of a directory tree: for files by name, and for strings in text files.

import { readFileSync, readdirSync } from 'node:fs';
import { resolvePath } from './files.ts';
import type { Io } from './io.ts';

/**
 * Which of the strings some text file under `root` holds. The directories and file names given are skipped
 * wherever they are. Binary files and symbolic links are not read.
 */
export function findInTree(root: string, wanted: Set<string>, skipDirs: string[], skipFiles: string[]): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string): void => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (found.size === wanted.size) return;
      const path = `${dir}/${e.name}`;
      if (e.isDirectory() && !skipDirs.includes(e.name)) walk(path);
      else if (e.isFile() && !skipFiles.includes(e.name)) searchFile(path, wanted, found);
    }
  };
  walk(root);
  return found;
}

function searchFile(path: string, wanted: Set<string>, found: Set<string>): void {
  let bytes: Buffer;
  try { bytes = readFileSync(path); } catch { return; }
  if (bytes.includes(0)) return;
  const text = bytes.toString('utf8');
  for (const w of wanted) if (!found.has(w) && text.includes(w)) found.add(w);
}

/** The files named one of `names`, at most `depth` directories below `dir`, sorted. Paths start with `dir`. */
export function findFiles(io: Io, dir: string, names: string[], depth: number): string[] {
  const found: string[] = [];
  const walk = (rel: string, level: number): void => {
    let entries;
    try { entries = readdirSync(resolvePath(io, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = `${rel}/${e.name}`;
      if (e.isFile() && names.includes(e.name)) found.push(p);
      else if (e.isDirectory() && level < depth) walk(p, level + 1);
    }
  };
  walk(dir.replace(/\/+$/, ''), 1);
  return found.sort();
}
