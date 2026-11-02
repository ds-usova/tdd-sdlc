// The line the stop hook appends to review/cost.jsonl, and the dollars a cost is split into. The hook writes a
// CostLine; the cost report reads one back as a RecordedLine. docs/cost-recording.md, "One line per agent".

import type { Json } from './json.ts';
import type { Interval } from './transcript-events.ts';

/** Dollars split by what was priced: input and cache reads, cache writes, output. */
export interface Dollars {
  read: number;
  write: number;
  out: number;
}

export function totalUsd(d: Dollars): number {
  return d.read + d.write + d.out;
}

/** One agent's line. An optional field is left out of the line when empty, never written as null. */
export interface CostLine {
  id: string;
  /** Absent when the session spawned the agent. */
  parent?: string;
  started: string;
  ended: string;
  session: string;
  agent: string;
  model: string;
  turns: number;
  tokens: {
    input: number;
    output: number;
    cache_read: number;
    cache_create_5m: number;
    cache_create_1h: number;
  };
  peak_ctx: number;
  seconds: number;
  active: number;
  idle: [string, string][];
  activity: Interval[];
  /** The machine's UTC offset when the hook fired, as +HHMM. */
  offset: string;
  plan?: string;
  /** Copilot CLI's own dollars; absent when a call is unpriced. */
  usd?: Dollars;
  /** Copilot CLI's prompt limit, as Copilot wrote it. */
  window?: Json;
  assignment?: {
    workflow: string;
    work_file: string;
    items: string[];
    basis: string;
    prompt_chars: number;
    brief_chars: number;
    prompt_preview: string;
    reason?: string;
  };
}

/**
 * A cost line as read back: CostLine's fields, each any JSON value or missing. A line an older hook wrote, or one
 * edited by hand, is not trusted to match CostLine; every reader applies its own default.
 */
export type RecordedLine = { [K in keyof CostLine]?: Json };
