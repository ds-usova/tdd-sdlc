// The moved command: whether a copy step's files hold, in order, the lines its "from:" names at the Baseline
// commit. Also the "from:" range itself, which validate checks too.

import type { Session } from '../core/checklist-cli.ts';
import { field } from '../core/checklist.ts';
import { absolutePath, exists, isFile, readLines, readRawLines } from '../core/files.ts';
import { gitShow } from '../core/git.ts';
import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { clean } from '../core/lines.ts';
import { baseName, below, dirOf } from '../core/paths.ts';
import { SEP, bare, trim } from '../core/text.ts';

export interface FromRange {
  path: string;
  first: number;
  last: number;
}

/** "`src/E.java` · 120-188" → its path and range; null without a range. */
export function parseFrom(value: string): FromRange | null {
  const [, path, first, last] = new RegExp(`^(.*?) *${SEP} *([0-9]+)-([0-9]+) *$`).exec(value) ?? [];
  return path === undefined ? null : { path: bare(path), first: Number(first), last: Number(last) };
}

/** What is wrong with a range a "from:" names: a line 0, or an end before its start. null when it is sound. */
export function rangeProblem(r: FromRange): string | null {
  if (r.first < 1) return `starts at line ${r.first} - lines count from 1`;
  if (r.first > r.last) return 'ends before it starts';
  return null;
}

/** The commit rework.md's **Baseline:** names: the first hex word after the label. */
function baselineCommit(s: Session): string {
  // The Baseline is a commit of this repository, and the copy's files are read from it, so the file has to be in it.
  const rel = below(s.io.repoRoot, absolutePath(s.io, s.file));
  if (!rel) die(`${s.file} is outside the repository`, 3);
  let top = s.file;
  if (baseName(top) !== 'rework.md') {
    // A module's steps file sits at any depth under the rework's directory. The walk follows its path inside
    // the repository, whatever the working directory or the spelling, so a rework.md above it is never read.
    let dir = dirOf(rel);
    while (dir !== '.' && !isFile(s.io, `${s.io.repoRoot}/${dir}/rework.md`)) dir = dirOf(dir);
    top = dir === '.' ? `${s.io.repoRoot}/rework.md` : `${s.io.repoRoot}/${dir}/rework.md`;
  }
  if (!isFile(s.io, top)) die(`no rework.md above ${s.file} to read the Baseline from`, 3);
  const line = readLines(s.io, top).find((l) => l.startsWith('**Baseline:**'));
  const commit = line ? /\b[0-9a-f]{6,40}\b/.exec(line.slice('**Baseline:**'.length).replace(/`/g, ''))?.[0] : undefined;
  if (!commit) die('rework.md names no **Baseline:** commit', 3);
  return commit;
}

/**
 * A copy step's body is checked against its source, not trusted. Each source line, trimmed, has to appear in the
 * copy's files in the same order. Lines the copy added around them - a declaration, an import - are not looked at.
 */
export function moved(s: Session, args: string[]): number {
  const [id] = args;
  if (id === undefined || args.length !== 1) die('moved takes one step ID');
  const step = s.parsed().byId.get(id);
  if (!step) die(`no such step: ${id}`, 1);
  if (step.kind !== 'copy') die(`${id} is not a copy step`, 1);
  const fromFields = step.fields.filter((f) => f.name === 'from');
  if (fromFields.length === 0) die(`${id} names no from: line`, 1);
  const ranges = fromFields.map((f) => parseFrom(f.value) ?? die(`${id}: from: ${f.value} names no line range`, 1));
  for (const r of ranges) {
    const problem = rangeProblem(r);
    if (problem) die(`${id}'s "from:" range ${problem}`, 1);
  }
  const commit = baselineCommit(s);
  const files = field(step, 'files')?.items.map(bare) ?? [];
  if (files.length === 0) die(`${id} names no files`, 1);

  const norm = (l: string) => l.replace(/^[ \t\r]+|[ \t\r]+$/g, '');
  const have: string[] = [];
  for (const f of files) {
    const path = `${s.io.repoRoot}/${f}`;
    if (!exists(s.io, path)) die(`no such file: ${f}`, 3);
    for (const l of readRawLines(s.io, path)) {
      const line = norm(clean(l));
      if (line !== '') have.push(line);
    }
  }

  let ok = true;
  for (const r of ranges) {
    const source = gitShow(s.io.repoRoot, commit, r.path);
    if (source === null) die(`${r.path} is not in the Baseline commit ${commit}`, 3);
    const text = source.replace(/\n+$/, '');
    const m = matchRange(text === '' ? [] : text.split('\n'), r, have);
    printRange(s.io, id, r, m);
    if (!m.found) ok = false;
  }
  return ok ? 0 : 1;
}

/** How a "from:" range's lines stand in the copy's lines. */
export interface RangeMatch {
  /** The range's lines that are not blank. */
  total: number;
  /** The lines not found in order, each with its line number in the source. */
  missing: { n: number; line: string }[];
  /** The source's length when the range ends past it, null when it does not. */
  pastEnd: number | null;
  /** Every line found in order, and the range inside the source. */
  found: boolean;
}

/**
 * Whether each line of `range` in `lines`, trimmed, appears in `have` after the one before it. Blank lines are not
 * looked for. A range running past the source is matched as far as the source goes.
 */
export function matchRange(lines: string[], range: FromRange, have: string[]): RangeMatch {
  let at = -1;
  let total = 0;
  const missing: { n: number; line: string }[] = [];
  for (const [i, text] of lines.slice(range.first - 1, range.last).entries()) {
    const n = range.first + i;
    const line = trim(clean(text));
    if (line === '') continue;
    total++;
    const k = have.indexOf(line, at + 1);
    if (k >= 0) at = k;
    else missing.push({ n, line });
  }
  const pastEnd = range.last > lines.length ? lines.length : null;
  return { total, missing, pastEnd, found: pastEnd === null && missing.length === 0 };
}

/** The lines not found, then one verdict line: the range ran past the source, lines are missing, or all are found. */
function printRange(io: Io, id: string, r: FromRange, m: RangeMatch): void {
  for (const { n, line } of m.missing) io.out(`  ${r.path}:${n}: ${line}`);
  if (m.pastEnd !== null) {
    io.out(`${id}: ${r.path} has ${m.pastEnd} lines at the Baseline, and the range ends at ${r.last}`);
  } else if (m.missing.length) {
    io.out(`${id}: ${m.missing.length} of ${m.total} lines not found in order`);
  } else {
    io.out(`${id}: all ${m.total} lines of ${r.path} ${r.first}-${r.last} found in order`);
  }
}
