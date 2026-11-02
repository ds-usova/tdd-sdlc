// The one reader of transcripts. The stop hook sums an agent's model calls here; the cost report reads a session's
// transcript here, cut to what it uses, and sums each model's share. Both hosts are read: a Claude Code transcript
// and Copilot CLI's events.jsonl. core/transcript-events.ts says when the time went to what.
//
// A Claude Code transcript writes one line per content block, every line of one message carrying the whole
// message's usage. Copilot CLI's events.jsonl writes one session.usage_record per model call.

import { closeSync, openSync, readSync, statSync } from 'node:fs';
import type { Dollars } from './cost-line.ts';
import { linesOfFile } from './files.ts';
import type { Io } from './io.ts';
import type { Json, Obj } from './json.ts';
import { field, isObject, jsonObject, num, onlyString, or, parseJson, payloadText, toJson } from './json.ts';
import { resumes } from './transcript-events.ts';

// ---------------------------------------------------------------- which host wrote it

/** Copilot prices a call in nano-AIU: a hundred billion to the dollar. */
const NANO_AIU_PER_DOLLAR = 1e11;

/** Whether a transcript is Copilot CLI's events.jsonl, judged by its first line. */
function isCopilotLog(firstLine: string): boolean {
  return firstLine.includes('"producer":"copilot-agent"');
}

/**
 * Whether the file is Copilot CLI's events.jsonl. Only its first 64 KB are read: a session log can run to many
 * megabytes. readTranscript reads the whole first line instead.
 */
export function isCopilotFile(path: string): boolean {
  const buffer = Buffer.alloc(65536);
  let fd = -1;
  try {
    fd = openSync(path, 'r');
    return isCopilotLog(buffer.toString('utf8', 0, readSync(fd, buffer, 0, buffer.length, 0)).replace(/\n.*/s, ''));
  } catch {
    return false;
  } finally {
    if (fd >= 0) closeSync(fd);
  }
}

// ---------------------------------------------------------------- reading a session's transcript

/** One transcript, cut to what the report reads. */
export interface Transcript {
  rows: Obj[];
  /** True for a Copilot CLI events.jsonl: its rows carry the dollars Copilot priced each call at. */
  copilot: boolean;
}

/** Reads a session's transcript once, cut to the fields the report reads. */
export function readTranscript(io: Io, session: string, path: string): Transcript {
  io.err(`reading session ${session.slice(0, 8)}: ${Math.floor(statSync(path).size / 1048576)} MB`);
  let copilot: boolean | null = null;
  const rows: Obj[] = [];
  for (const line of linesOfFile(path)) {
    copilot ??= isCopilotLog(line);
    const v = parseJson(line);
    if (!isObject(v)) continue;
    const row = copilot ? copilotCall(v) : slimLine(v);
    if (row) rows.push(row);
  }
  return { rows, copilot: copilot ?? false };
}

/**
 * A transcript line with only the fields the report reads: type, timestamp, the message's id, model and
 * usage, and its content blocks that call or answer a tool. A string content is kept as ''. A line
 * without a string timestamp is dropped.
 */
function slimLine(v: Obj): Obj | null {
  if (typeof v.timestamp !== 'string') return null;
  const m = v.message;
  let message: Json = m ?? null;
  if (isObject(m)) {
    let content: Json = m.content ?? null;
    if (typeof content === 'string') content = '';
    else if (Array.isArray(content)) content = content.flatMap(slimBlock);
    message = { id: m.id ?? null, model: m.model ?? null, usage: m.usage ?? null, content };
  }
  return { type: v.type ?? null, timestamp: v.timestamp, message };
}

function slimBlock(b: Json): Json[] {
  if (!isObject(b)) return [b];
  if (b.type === 'tool_use') return [{ type: b.type, id: b.id ?? null, name: b.name ?? null, input: b.input ?? null }];
  if (b.type === 'tool_result') return [{ type: b.type, tool_use_id: b.tool_use_id ?? null }];
  return [];
}

/**
 * A Copilot CLI session's own model call, written as an assistant line with the usage fields the
 * readers take. Beside the message go the call's dollars, as Copilot priced them, and its context window.
 * null for any other event, and for an agent's call.
 */
function copilotCall(v: Obj): Obj | null {
  if (v.type !== 'session.usage_record' || (v.agentId !== undefined && v.agentId !== null)) return null;
  const u = copilotUsageOf(v);
  const details = field(u.copilotUsage, 'tokenDetails');
  return {
    type: 'assistant',
    timestamp: v.timestamp ?? null,
    window: u.maxPromptTokens ?? null,
    usd: details === undefined || details === null ? null : jsonObject(copilotDollars(u)),
    message: { id: v.id ?? null, model: u.model ?? null, usage: claudeUsage(copilotTokens(u)) },
  };
}

// ---------------------------------------------------------------- Claude Code usage

/** The usage of a Claude Code line's message; {} when it has none. */
export function usageOf(row: Obj): Obj {
  const u = field(field(row, 'message'), 'usage');
  return isObject(u) ? u : {};
}

/**
 * Tokens a Claude Code message wrote to the cache, per TTL. The split field wins. A message without it
 * counts its single total at the 5-minute TTL.
 */
function cacheWrites(u: Obj): { cache5m: number; cache1h: number } {
  const cc = u.cache_creation;
  return { cache5m: cacheWrite5m(u, cc), cache1h: num(field(cc, 'ephemeral_1h_input_tokens')) };
}

function cacheWrite5m(u: Obj, cc: Json | undefined): number {
  const split = field(cc, 'ephemeral_5m_input_tokens');
  if (or(split, null) !== null) return num(split);
  return isObject(cc) ? 0 : num(u.cache_creation_input_tokens);
}

/** The context one Claude Code message carried: input, cache writes and cache reads. */
export function contextOf(u: Obj): number {
  const w = cacheWrites(u);
  return num(u.input_tokens) + w.cache5m + w.cache1h + num(u.cache_read_input_tokens);
}

/**
 * One row per message: the last line of each, in the order the messages first appear. A line without a
 * message id is a message of its own, keyed `line-<index>`.
 */
export function groupByMessage(rows: Obj[]): { key: Json; row: Obj }[] {
  const byMessage = new Map<string, { key: Json; row: Obj }>();
  rows.forEach((row, i) => {
    const id = or(field(field(row, 'message'), 'id'), null);
    byMessage.set(id === null ? `line-${i}` : `id-${toJson(id)}`, { key: id ?? `line-${i}`, row });
  });
  return [...byMessage.values()];
}

/** The four token counts, each priced on its own. */
export interface Tokens {
  input: number;
  output: number;
  cache5m: number;
  cache1h: number;
  cacheRead: number;
}

/** The token counts of Claude Code usages, summed in the order given. */
export function tokenTotals(usages: Obj[]): Tokens {
  const sum = (f: (u: Obj) => number): number => usages.reduce((s, u) => s + f(u), 0);
  return {
    input: sum((u) => num(u.input_tokens)),
    output: sum((u) => num(u.output_tokens)),
    cache5m: sum((u) => cacheWrites(u).cache5m),
    cache1h: sum((u) => cacheWrites(u).cache1h),
    cacheRead: sum((u) => num(u.cache_read_input_tokens)),
  };
}

// ---------------------------------------------------------------- Copilot CLI usage

/** A usage record's data.usage; {} when it has none. */
function copilotUsageOf(row: Obj): Obj {
  const u = field(row.data, 'usage');
  return isObject(u) ? u : {};
}

/**
 * The tokens of one Copilot usage record. Its inputTokens include the cache read and write. A write cached
 * for an hour or more counts at the 1-hour TTL, any other at 5 minutes.
 */
function copilotTokens(u: Obj): { input: number; output: number; cacheRead: number; cacheWrite: number; long: boolean } {
  const cacheRead = num(u.cacheReadTokens);
  const cacheWrite = num(u.cacheWriteTokens);
  return {
    input: Math.max(num(u.inputTokens) - cacheRead - cacheWrite, 0),
    output: num(u.outputTokens),
    cacheRead,
    cacheWrite,
    long: num(or(u.cacheTtlSeconds, 300)) >= 3600,
  };
}

/** A Copilot call's tokens as a Claude Code message's usage, its cache write under its TTL. */
function claudeUsage(t: ReturnType<typeof copilotTokens>): Obj {
  const ttl = t.long ? 'ephemeral_1h_input_tokens' : 'ephemeral_5m_input_tokens';
  return {
    input_tokens: t.input,
    output_tokens: t.output,
    cache_read_input_tokens: t.cacheRead,
    cache_creation: { [ttl]: t.cacheWrite },
  };
}

/** What Copilot priced one call at, in nano-AIU: read (input and cache read), write and output. */
export function copilotNano(u: Obj): Dollars {
  const details = field(u.copilotUsage, 'tokenDetails');
  const of = (types: string[]): number => {
    let sum = 0;
    for (const d of Array.isArray(details) ? details : []) {
      if (!types.includes(onlyString(field(d, 'tokenType')))) continue;
      // A detail without a batch size, or with a count JSON read as Infinity, prices nothing: never $NaN.
      const size = num(field(d, 'batchSize'));
      const nano = size > 0 ? num(field(d, 'tokenCount')) * num(field(d, 'costPerBatch')) / size : 0;
      if (Number.isFinite(nano)) sum += nano;
    }
    return sum;
  };
  return { read: of(['input', 'cache_read']), write: of(['cache_write']), out: of(['output']) };
}

function copilotDollars(u: Obj): Dollars {
  const n = copilotNano(u);
  return { read: n.read / NANO_AIU_PER_DOLLAR, write: n.write / NANO_AIU_PER_DOLLAR, out: n.out / NANO_AIU_PER_DOLLAR };
}

// ---------------------------------------------------------------- an agent's usage, as the stop hook records it

/** What an agent's model calls added up to. */
export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate5m: number;
  cacheCreate1h: number;
  turns: number;
  peakCtx: number;
  model: string;
  started: string;
  ended: string;
  /** Each wait for a resume: [the line before, the resuming line]. */
  idle: [string, string][];
  /** Copilot's own dollars; null unless every call carries them. */
  usd: Dollars | null;
  /** Copilot's prompt limit at the last call. */
  window: Json | null;
}

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
/** The largest of the numbers, 0 for none. A long list is never spread into arguments. */
const peak = (xs: number[]): number => xs.reduce((a, b) => Math.max(a, b), 0);
const timestamps = (rows: Obj[]): Obj[] => rows.filter((r) => or(r.timestamp, null) !== null);
const stamp = (r: Obj | undefined): string => payloadText(r?.timestamp);

/** What a Claude Code agent's model calls added up to: each message once, its last line. */
export function agentUsage(rows: Obj[]): Usage {
  const assistant = rows.filter((r) => r.type === 'assistant');
  const messages = groupByMessage(assistant).map((m) => usageOf(m.row));
  const tokens = tokenTotals(messages);
  const timed = timestamps(rows);
  return {
    input: tokens.input,
    output: tokens.output,
    cacheRead: tokens.cacheRead,
    cacheCreate5m: tokens.cache5m,
    cacheCreate1h: tokens.cache1h,
    turns: messages.length,
    peakCtx: peak(messages.map(contextOf)),
    model: payloadText(field(assistant[assistant.length - 1]?.message, 'model')),
    started: stamp(timed[0]),
    ended: stamp(timed[timed.length - 1]),
    // The pairs are kept as found, an empty or reversed one too; `active` counts only a forward one.
    idle: resumes(timed).map(([before, resume]) => [stamp(before), stamp(resume)]),
    usd: null,
    window: null,
  };
}

/**
 * A Copilot CLI agent: one session.usage_record per model call carries the agent's id. Every call counts, an
 * id seen twice too. The dollars are kept only when every call carries Copilot's own price.
 */
export function copilotUsage(rows: Obj[], id: string): Usage {
  const own = rows.filter((r) => r.agentId === id);
  const calls = own.filter((r) => r.type === 'session.usage_record').map(copilotUsageOf);
  const tokens = tokenTotals(calls.map((u) => claudeUsage(copilotTokens(u))));
  const nano = calls.map(copilotNano);
  const priced = calls.length > 0 && calls.every((u) => or(field(u.copilotUsage, 'tokenDetails'), null) !== null);
  const timed = timestamps(own);
  const last = calls[calls.length - 1];
  return {
    input: tokens.input,
    output: tokens.output,
    cacheRead: tokens.cacheRead,
    cacheCreate5m: tokens.cache5m,
    cacheCreate1h: tokens.cache1h,
    turns: calls.length,
    // inputTokens holds the cache read and write; the report's contextOf counts them apart.
    peakCtx: peak(calls.map((u) => num(u.inputTokens))),
    model: payloadText(last?.model),
    started: stamp(timed[0]),
    ended: stamp(timed[timed.length - 1]),
    idle: [],
    // Summed in nano-AIU and divided once; the report divides each call.
    usd: priced ? {
      read: sum(nano.map((d) => d.read)) / NANO_AIU_PER_DOLLAR,
      write: sum(nano.map((d) => d.write)) / NANO_AIU_PER_DOLLAR,
      out: sum(nano.map((d) => d.out)) / NANO_AIU_PER_DOLLAR,
    } : null,
    window: last ? or(last.maxPromptTokens, null) : null,
  };
}
