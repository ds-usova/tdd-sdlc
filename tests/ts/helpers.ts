// Shared by the node:test files: run a script in a temp copy of a fixture and read what it printed.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../../plugin/scripts/src/main.ts';

export { fixture } from './support/repo.ts';

export const TESTS = dirname(dirname(fileURLToPath(import.meta.url)));
export const ROOT = dirname(TESTS);

/** The bash a test spawns: on Windows the one Git for Windows ships, never WSL's; elsewhere `bash` from PATH. */
export const BASH = process.platform === 'win32' ? gitBash() : 'bash';

function gitBash(): string {
  try {
    // <git root>/<mingw64 or similar>/libexec/git-core
    const root = dirname(dirname(dirname(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim())));
    for (const p of ['bin/bash.exe', 'usr/bin/bash.exe']) if (existsSync(join(root, p))) return join(root, p);
  } catch { /* no git on PATH: fall back */ }
  return 'bash';
}

export interface Result {
  code: number;
  /** stdout alone. */
  out: string;
  /** stderr alone. */
  err: string;
  /** stdout and stderr in the order they were printed, as `2>&1` gives them. */
  all: string;
}

/** Runs `<script> <args>` in `dir`, which stands in for the repository's top directory. */
export function sdlc(dir: string, ...argv: string[]): Result {
  const out: string[] = [];
  const err: string[] = [];
  const all: string[] = [];
  const code = run(argv, {
    cwd: dir,
    repoRoot: dir,
    out: (l) => { out.push(l); all.push(l); },
    err: (l) => { err.push(l); all.push(l); },
  });
  return { code, out: out.join('\n'), err: err.join('\n'), all: all.join('\n') };
}
