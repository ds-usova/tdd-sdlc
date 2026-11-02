// Shared by tests/ts/cases/{cost,rework,upgrade,fix}.test.ts: what a run printed, read as a shell pipe would,
// and a hook run in-process as its shim would run it.

import { join } from 'node:path';
import { offsetOf } from '../../../plugin/scripts/src/core/time.ts';
import type { HookEnv } from '../../../plugin/scripts/src/hooks/hook.ts';
import { runHook } from '../../../plugin/scripts/src/hooks/run.ts';
import { captured } from '../../../plugin/scripts/src/main.ts';
import { ROOT } from '../helpers.ts';

export const PLUGIN = join(ROOT, 'plugin').replace(/\\/g, '/');

/** The last line printed, as `| tail -1` gives it. */
export function lastLine(text: string): string {
  return text.split('\n').at(-1) ?? '';
}

/** How many lines hold something, as `grep -c .` counts them. */
export function nonEmptyLines(text: string): number {
  return text.split('\n').filter((l) => l !== '').length;
}

/** Runs a hook on a payload, as its shim would with these environment variables, at the machine's offset. */
export function hook(name: string, payload: unknown, vars: { [name: string]: string } = {}, now = new Date()): void {
  const env: HookEnv = {
    pluginRoot: PLUGIN, vars, now: () => now, offset: () => offsetOf(new Date()), script: captured, warn: () => {},
  };
  runHook(name, typeof payload === 'string' ? payload : JSON.stringify(payload), env);
}
