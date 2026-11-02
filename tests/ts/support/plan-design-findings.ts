// Shared by tests/ts/cases/plan, design and findings: a run from a directory inside the repository, a run
// through the bash shim for the checks that the shim itself works, and sed-like edits of a fixture.

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { captured } from '../../../plugin/scripts/src/main.ts';
import type { Result } from '../helpers.ts';
import { BASH, ROOT } from '../helpers.ts';
import { read } from './repo.ts';

/** What a run printed, stdout and stderr apart. */
type Printed = Omit<Result, 'all'>;

/** Runs a script from `cwd`, with the repository found from there as the real process finds it. */
export function runIn(cwd: string, ...argv: string[]): Printed {
  const r = captured(argv, cwd);
  return { code: r.code, out: r.out.join('\n'), err: r.err.join('\n') };
}

/** Runs plugin/scripts/<script>/<script>.sh through bash, from `cwd`. */
export function shim(cwd: string, script: string, ...args: string[]): Printed {
  const r = spawnSync(BASH, [`${ROOT}/plugin/scripts/${script}/${script}.sh`, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status ?? -1, out: r.stdout.trimEnd(), err: r.stderr.trimEnd() };
}

/** Stdout and stderr together, as `2>&1` reads them. */
export function both(r: Printed): string {
  return `${r.out}\n${r.err}`;
}

/** `sed 's/re/by/' from > to`: the first match on each line replaced. In place unless `to` is given. */
export function sed(from: string, re: RegExp, by: string, to = from): void {
  const before = read(from);
  const after = before.split('\n').map((l) => l.replace(re, by)).join('\n');
  assert.notEqual(after, before, `the edit of ${from} by ${re} matched nothing`);
  writeFileSync(to, after);
}

/** The file with `added` inserted after every line `at` matches. */
export function insertAfter(text: string, at: RegExp, added: string[]): string {
  return text.split('\n').flatMap((l) => (at.test(l) ? [l, ...added] : [l])).join('\n');
}
