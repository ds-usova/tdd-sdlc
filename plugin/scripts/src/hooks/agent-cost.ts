// SubagentStop hook: appends one line to the task's review/cost.jsonl for a framework agent that stopped.
// docs/cost-recording.md says what the line holds and how the task is found.

import { appendFileSync, mkdirSync } from 'node:fs';
import type { CostLine } from '../core/cost-line.ts';
import type { Obj } from '../core/json.ts';
import { jsonObject, toJson } from '../core/json.ts';
import { isDirAt } from '../core/paths.ts';
import { briefChars } from './agent-brief.ts';
import { costLine } from './agent-cost-line.ts';
import { locateRun } from './agent-run.ts';
import type { HookEnv } from './hook.ts';

export function recordAgentCost(input: Obj, env: HookEnv): string | null {
  const run = locateRun(input, env);
  if (run === null) return null;
  const brief = briefChars(run, env);
  // A task the tree does not hold is a path the prompt only mentioned. Nothing is created for it.
  if (!isDirAt(`${run.root}/${run.task}`)) return null;
  const outDir = `${run.root}/${run.task}/review`;
  try { mkdirSync(outDir, { recursive: true }); } catch { return null; }

  const usage = run.host.usage(run.rows, run.id);
  if (usage === null) return null;
  appendCostLine(outDir, costLine(run, usage, brief, env.offset(), env.warn));
  return null;
}

/** Appends one line to the review directory's cost.jsonl. Agents of one wave stop close together; each writes one line. */
function appendCostLine(dir: string, line: CostLine): void {
  try { appendFileSync(`${dir}/cost.jsonl`, `${toJson(jsonObject(line))}\n`); } catch { /* nothing to record into */ }
}
