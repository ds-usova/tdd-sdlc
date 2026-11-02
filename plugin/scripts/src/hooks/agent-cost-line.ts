// Building the cost line for a stopped agent's run, as docs/cost-recording.md, "One line per agent", describes it.

import type { CostLine } from '../core/cost-line.ts';
import { firstChars } from '../core/text.ts';
import { active, span } from '../core/time.ts';
import type { Usage } from '../core/transcript.ts';
import { chars } from './agent-brief.ts';
import type { Run } from './agent-run.ts';

/** `warn` says why the activity is missing. */
export function costLine(run: Run, usage: Usage, brief: number, offset: string, warn: (what: string) => void): CostLine {
  const activity = run.host.activity(run.rows, run.id, usage, warn);

  const seconds = span(usage.started, usage.ended);
  // The fields are written in this order; an empty optional one is left out.
  const line: CostLine = {
    id: run.id,
    ...(run.parent !== '' ? { parent: run.parent } : {}),
    started: usage.started, ended: usage.ended, session: run.session, agent: run.agent,
    model: usage.model || run.metaModel, turns: usage.turns,
    tokens: {
      input: usage.input, output: usage.output, cache_read: usage.cacheRead,
      cache_create_5m: usage.cacheCreate5m, cache_create_1h: usage.cacheCreate1h,
    },
    peak_ctx: usage.peakCtx, seconds, active: active(seconds, usage.idle), idle: usage.idle, activity, offset,
    ...(run.plan !== '' ? { plan: run.plan } : {}),
    ...(usage.usd !== null ? { usd: usage.usd } : {}),
    ...(usage.window !== null ? { window: usage.window } : {}),
  };
  const a = run.header;
  if (a.workflow !== '') {
    line.assignment = {
      workflow: a.workflow, work_file: a.workFile,
      items: a.items === 'none' || a.items === '' ? [] : a.items.split(' '),
      basis: a.basis, prompt_chars: chars(run.prompt), brief_chars: brief,
      prompt_preview: firstChars(run.prompt, 1000).replace(/\n+$/, ''),
      ...(a.reason !== '' ? { reason: firstChars(a.reason, 300) } : {}),
    };
  }
  return line;
}
