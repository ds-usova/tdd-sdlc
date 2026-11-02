// Reading a script's command line: whether it asks for the usage, the walk over its words and flags, and the path
// --log names.

import type { Io } from './io.ts';
import { die } from './io.ts';
import { isDir } from './files.ts';
import { own } from './lookup.ts';
import { slashed } from './paths.ts';

/**
 * Prints the usage when the command line asks for it before any flag is read: no command, exit 2, or --help or
 * -h as the command, exit 0. null for any other command.
 */
export function usageAsked(io: Io, command: string, usage: string): number | null {
  if (command === '') {
    io.out(usage);
    return 2;
  }
  if (command === '--help' || command === '-h') {
    io.out(usage);
    return 0;
  }
  return null;
}

/**
 * Walks the words after the command, in order. A flag `values` names takes the word after it; with none left it
 * is refused: "<flag> needs a <what>". Every other word goes to `word`. False on --help or -h: the caller prints
 * its usage.
 */
export function takeFlags(
  argv: string[], values: Record<string, string>,
  flag: (name: string, value: string) => void, word: (word: string) => void,
): boolean {
  const words = [...argv];
  for (let a = words.shift(); a !== undefined; a = words.shift()) {
    const what = own(values, a);
    if (what !== undefined) {
      const value = words.shift();
      if (value === undefined) die(`${a} needs a ${what}`);
      flag(a, value);
    } else if (a === '--help' || a === '-h') {
      return false;
    } else {
      word(a);
    }
  }
  return true;
}

/** The path --log names: one file, never a directory. */
export function logFile(io: Io, path: string): string {
  if (isDir(io, path)) die('--log takes one file');
  return slashed(path);
}
