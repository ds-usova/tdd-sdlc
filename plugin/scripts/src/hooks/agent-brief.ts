// Measuring the brief an agent was assigned: the length its items show as through the work file's script.

import { own } from '../core/lookup.ts';
import { isFileAt } from '../core/paths.ts';
import type { Run } from './agent-run.ts';
import type { HookEnv } from './hook.ts';

/** How each workflow's work file is shown, as `<script> show <IDs> <file>` takes it. */
const SHOW: { [workflow: string]: (ids: string[], file: string) => string[] } = {
  'implement-plan': (ids, file) => ['plan', 'show', ...ids, file],
  'fix-bug': (ids, file) => ['fix', 'show', ...ids, '--file', file],
  rework: (ids, file) => ['rework', 'show', ...ids, '--file', file],
  'upgrade-deps': (ids, file) => ['upgrade', 'show', ...ids, '--file', file],
};

/** The length of the brief the assigned items show as, in characters; 0 when it cannot be read. */
export function briefChars(run: Run, env: HookEnv): number {
  const a = run.header;
  if (!a.workflow || a.items === '' || a.items === 'none' || !isFileAt(`${run.root}/${a.workFile}`)) return 0;
  const show = own(SHOW, a.workflow);
  if (!show) return 0;
  const ids = a.items.split(/[ \t\n]+/).filter((w) => w !== '');
  const shown = env.script(show(ids, `${run.root}/${a.workFile}`), run.root);
  // A show that failed or crashed may have printed part of the brief. A crash is code 70, never a throw.
  if (shown.code !== 0) return 0;
  return chars(shown.out.join('\n').replace(/\n+$/, ''));
}

/** The number of characters, counted by code point: an emoji is one. */
export function chars(s: string): number {
  return Array.from(s).length;
}
