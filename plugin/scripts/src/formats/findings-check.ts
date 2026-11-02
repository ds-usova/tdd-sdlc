// Checking review/findings.md: every problem the parser finds, and every open test whose class is missing. The
// read-only `check` command prints it. findings-write.ts runs it before and after a change.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { isFile, readLines } from '../core/files.ts';
import { projectFiles } from '../core/git.ts';
import { UNLISTED, testClassExists } from '../core/test-classes.ts';
import { parseFindings } from './findings-parse.ts';

/** What is said after the field that named a test whose class does not exist. */
export function noSuchClass(ref: string): string {
  return `names '${ref}', but no non-ignored ${ref.split('#')[0]} class exists outside docs/`;
}

/** What `check` prints, whether it found nothing, and whether open tests' classes went unchecked: no repository. */
interface Checked {
  report: string[];
  ok: boolean;
  unlisted: boolean;
}

/**
 * Every problem in the file, and the open tests whose class is missing, as `check` prints them. The last line
 * says the file is valid when the parser found nothing; a missing class is still reported after it. Classes are
 * looked for only when a test is open, so a file with none is checked outside a repository too.
 */
export function checkLines(io: Io, name: string, lines: string[]): Checked {
  const parsed = parseFindings(name, lines);
  const report = [...parsed.problems];
  if (report.length === 0) report.push(`${name}: findings are valid`);
  let ok = parsed.problems.length === 0;
  const files = parsed.openTests.length === 0 ? [] : projectFiles(io.repoRoot);
  if (files === null) return { report, ok, unlisted: true };
  for (const t of parsed.openTests) {
    if (!testClassExists(io, files, t.ref)) {
      report.push(`${name}:${t.line}: Test ${noSuchClass(t.ref)}`);
      ok = false;
    }
  }
  return { report, ok, unlisted: false };
}

export function checkFile(io: Io, file: string): Checked {
  if (!isFile(io, file)) die(`no findings file at ${file}`, 1);
  return checkLines(io, file, readLines(io, file));
}

/**
 * A change starts from a valid file: otherwise the problems go to stderr and nothing is written. A file whose
 * open tests could not be looked for is not known to be valid, and is not written either.
 */
export function requireValid(io: Io, file: string): void {
  const { report, ok, unlisted } = checkFile(io, file);
  if (ok && !unlisted) return;
  if (ok) die(UNLISTED, 3);
  for (const l of report) io.err(l);
  die('', 1);
}
