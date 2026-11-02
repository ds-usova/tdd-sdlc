// The agent lines the stop hook appended to review/cost.jsonl, as a report reads them: the latest per agent,
// whether a line is current, and each one priced.

import type { CostLine, Dollars, RecordedLine } from '../core/cost-line.ts';
import type { Json } from '../core/json.ts';
import { asText, compare, field, num, or, str } from '../core/json.ts';
import type { Tokens } from '../core/transcript.ts';
import type { Rate } from './rates.ts';
import { price } from './rates.ts';

/** The last line per agent id, in start order. A line without an id is no agent's. */
export function latestPerAgent(lines: RecordedLine[]): RecordedLine[] {
  const byId = new Map<string, RecordedLine>();
  for (const line of lines) {
    if (or(line.id, null) === null) continue;
    byId.set(asText(line.id), line);
  }
  return [...byId.values()]
    .map((line) => ({ line, started: line.started }))
    .sort((a, b) => compare(a.started, b.started))
    .map((x) => x.line);
}

/**
 * Whether a line carries the fields the hook writes since the format change: turns, both cache-write
 * counts, peak context and offset. An older line is skipped and counted.
 */
export function isCurrent(line: RecordedLine): boolean {
  const tokens = line.tokens;
  return [line.turns, tokenField(tokens, 'cache_create_5m'), tokenField(tokens, 'cache_create_1h'), line.peak_ctx, line.offset]
    .every((v) => v !== undefined && v !== null);
}

// The key of a recorded line's nested field is checked against CostLine; the value is read as found.
function tokenField(tokens: Json | undefined, key: keyof CostLine['tokens']): Json | undefined {
  return field(tokens, key);
}

function dollarField(usd: Json | undefined, key: keyof Dollars): Json | undefined {
  return field(usd, key);
}

/** One recorded agent, priced. */
export interface Agent {
  line: RecordedLine;
  id: string;
  started: string;
  ended: string;
  agent: string;
  model: string;
  tokens: Tokens;
  turns: number;
  peak: number;
  offset: string;
  /** Dollars read, written and output; null when no table prices the model. */
  usd: Dollars | null;
  window: string;
  seconds: number;
  plan: string;
  active: number;
  /** The windows the agent waited, as [from, to] timestamps. */
  idle: [string, string][];
}

function tokensOf(line: RecordedLine): Tokens {
  const t = line.tokens;
  return {
    input: num(tokenField(t, 'input')),
    output: num(tokenField(t, 'output')),
    cache5m: num(tokenField(t, 'cache_create_5m')),
    cache1h: num(tokenField(t, 'cache_create_1h')),
    cacheRead: num(tokenField(t, 'cache_read')),
  };
}

/** Dollars Copilot CLI recorded are taken as they are; only the rest are priced at the rates. */
export function agentOf(line: RecordedLine, table: Map<string, Rate>): Agent {
  const tokens = tokensOf(line);
  const model = str(line.model);
  const lineWindow = str(line.window);
  let usd: Agent['usd'] = null;
  let window: string;
  const host = line.usd;
  if (host !== undefined && host !== null) {
    const read = dollarField(host, 'read');
    if (read !== undefined && read !== null) usd = { read: num(read), write: num(dollarField(host, 'write')), out: num(dollarField(host, 'out')) };
    window = lineWindow;
  } else {
    const priced = price(table, model, tokens);
    if (priced) usd = { read: priced.read, write: priced.write, out: priced.out };
    // A window the rates lack is taken from the line, as Copilot CLI recorded it.
    window = priced?.window || lineWindow;
  }
  const idle = Array.isArray(line.idle) ? line.idle : [];
  return {
    line,
    id: str(line.id),
    started: str(line.started),
    ended: str(line.ended),
    agent: str(line.agent),
    model,
    tokens,
    turns: num(line.turns),
    peak: num(line.peak_ctx),
    offset: str(line.offset),
    usd,
    window,
    seconds: num(line.seconds),
    plan: str(line.plan),
    active: num(or(line.active, or(line.seconds, 0))),
    idle: idle.filter((w): w is [string, string] => Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === 'string')),
  };
}
