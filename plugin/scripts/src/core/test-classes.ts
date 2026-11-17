// Whether a test a work file names exists in the repository.
//
// A reference is "TestClass#method". The class is looked for among the files git tracks or would track
// (untracked but not ignored), outside docs/: first a file named after it, then any text file that names
// it as a whole word. A test may sit in a file named unlike its class, as Python and JavaScript allow.
// Outside a git repository there is no such list, and a command that needs one says so instead.
// ClassFiles answers the other way round: which file a test class lives in.

import { readFileSync } from 'node:fs';
import { projectFiles } from './git.ts';
import type { Io } from './io.ts';
import { die } from './io.ts';
import { baseName, slashed } from './paths.ts';

/** Said instead of a verdict on a class when no list of the project's files exists. */
export const UNLISTED = 'not a git repository - test classes cannot be listed';

/** The files a test class is looked for in. Outside a git repository: exit 3, the check could not run. */
export function testFiles(io: Io): string[] {
  return projectFiles(io.repoRoot) ?? die(UNLISTED, 3);
}

/** The class a reference names: "pkg.FooTest$Inner#m" → "FooTest". */
export function testClassOf(ref: string): string {
  const qualified = ref.replace(/#.*/s, '');
  const simple = qualified.slice(qualified.lastIndexOf('.') + 1);
  return simple.replace(/\$.*/s, '');
}

export function testClassExists(io: Io, files: string[], ref: string): boolean {
  const cls = testClassOf(ref);
  // A file named after the class: FooTest.java, FooTest.kt, FooTest.
  if (files.some((f) => { const b = baseName(f); return b === cls || b.startsWith(cls + '.'); })) return true;
  if (cls === '') return false;
  return files.some((f) => namesWord(io, f, cls));
}


/** True when a text file holds `word` with no letter, digit or underscore either side. Binary files never do. */
export function namesWord(io: Io, file: string, word: string): boolean {
  const text = textOf(io, file);
  return text !== null && holdsWord(text, word);
}

/** A file's text; null for a binary file, and for one git lists but the disk no longer holds. */
function textOf(io: Io, file: string): string | null {
  let bytes: Buffer;
  try {
    bytes = readFileSync(`${io.repoRoot}/${file}`);
  } catch {
    return null;
  }
  return bytes.includes(0) ? null : bytes.toString('utf8');
}

function holdsWord(text: string, word: string): boolean {
  const isWordChar = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9_]/.test(c);
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    if (!isWordChar(text[i - 1]) && !isWordChar(text[i + word.length])) return true;
  }
  return false;
}

/**
 * Finds the file a test class lives in, among the files git tracks or would track, outside docs/. Build output
 * and dependencies are left to .gitignore.
 */
export class ClassFiles {
  private readonly io: Io;
  private listing: string[] | null;

  /** `listing` is the project's files where the caller has listed them already. */
  constructor(io: Io, listing: string[] | null = null) {
    this.io = io;
    this.listing = listing;
  }

  /** Listed once, at the first class looked for. Outside a git repository: exit 3. */
  private files(): string[] {
    this.listing ??= testFiles(this.io);
    return this.listing;
  }

  /**
   * The file, relative to the repository's top, or ''. A class with a path matches the end of a file's path, with
   * or without an extension. A bare class matches a file's name, as written or by its simple name: `pkg.FooTest`
   * is `FooTest`. Otherwise the first file whose text names the simple name is used: a pytest class or a Go test
   * function may live in a file named otherwise.
   */
  find(name: string): string {
    let cls = slashed(name);
    if (cls.startsWith('./')) cls = cls.slice(2);
    if (cls.includes('/')) return this.files().find((f) => endsWithPath(f, withoutExtension(cls))) ?? '';
    const simple = testClassOf(cls);
    const isNamed = (f: string, c: string): boolean => baseName(f) === c || baseName(f).startsWith(c + '.');
    const named = this.files().find((f) => isNamed(f, cls) || isNamed(f, simple));
    if (named) return named;
    return this.files().find((f) => namesWord(this.io, f, simple)) ?? '';
  }

  /** Every file whose text names a word as a whole word, per word. Each file is read once for all of them. */
  naming(words: string[]): Map<string, string[]> {
    const holders = new Map<string, string[]>(words.map((w) => [w, []]));
    if (words.length === 0) return holders;
    for (const file of this.files()) {
      const text = textOf(this.io, file);
      if (text === null) continue;
      for (const [word, files] of holders) if (holdsWord(text, word)) files.push(file);
    }
    return holders;
  }
}

function withoutExtension(path: string): string {
  return path.replace(/\.[^/.]+$/, '');
}

/** Whether a file's path without its extension ends with `stem` at a directory boundary. */
function endsWithPath(file: string, stem: string): boolean {
  const normalized = withoutExtension(file);
  if (!normalized.endsWith(stem)) return false;
  const before = normalized.length - stem.length - 1;
  return before < 0 || normalized[before] === '/';
}
