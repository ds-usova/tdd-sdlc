// Each session's own model calls, as a report reads them: the session's window from its mapping file, its usage
// summed per model from the transcript core/transcript.ts read, and that usage priced.

import type { Dollars, RecordedLine } from '../core/cost-line.ts';
import { isFileAt, nativePath } from '../core/paths.ts';
import { readMapping } from '../core/session-map-file.ts';
import { round6 } from './format.ts';
import type { Json, Obj } from '../core/json.ts';
import { compare, field, num, str } from '../core/json.ts';
import type { Priced, Rate } from './rates.ts';
import { price } from './rates.ts';
import type { Tokens } from '../core/transcript.ts';
import { contextOf, groupByMessage, tokenTotals, usageOf } from '../core/transcript.ts';

/** Every session the file names, sorted. */
export function sessionIds(lines: RecordedLine[]): string[] {
  const ids = new Set<string>();
  for (const line of lines) if (typeof line.session === 'string' && line.session !== '') ids.add(line.session);
  return [...ids].sort((a, b) => compare(a, b));
}

/** The latest end any line of the session recorded, or ''. */
function lastEnded(lines: RecordedLine[], session: string): string {
  const ends = lines.filter((l) => l.session === session && typeof l.ended === 'string').map((l) => l.ended as string);
  return ends.sort((a, b) => compare(a, b)).pop() ?? '';
}

/** A session's window: its transcript, its first framework call, its latest, and the offset then. */
export interface SessionWindow {
  transcript: string;
  from: string;
  to: string;
  offset: string;
}

/**
 * The session's window from its mapping file: the transcript, the first framework call, the latest (which the
 * report's own call refreshes) and the offset. null when the mapping or the transcript is gone, or an end is blank.
 */
export function sessionWindow(gitDir: string | null, session: string, lines: RecordedLine[]): SessionWindow | null {
  const map = gitDir === null ? null : readMapping(gitDir, session);
  if (map === null) return null;
  const transcript = nativePath(map.transcript);
  const from = map.first;
  const to = map.latest || lastEnded(lines, session);
  if (!isFileAt(transcript) || from === '' || to === '') return null;
  return { transcript, from, to, offset: map.offset };
}

/** One model's share of a session's own turns. */
export interface ModelUsage {
  model: string;
  tokens: Tokens;
  turns: number;
  peak: number;
  /** The dollars Copilot CLI recorded for every one of these calls; null off Copilot. */
  usd: { read: number | null; write: number | null; out: number | null } | null;
  window: string;
}

/** The sum of the numbers. Null only when every one is null or missing. */
function sumOrNull(values: (Json | undefined)[]): number | null {
  const present = values.filter((v) => v !== undefined && v !== null);
  return present.length ? present.reduce((s: number, v) => s + num(v), 0) : null;
}

/**
 * The session's own turns inside its window, grouped by message id as the hook groups them, one entry
 * per model the session answered with. A token-free synthetic message is left out.
 */
export function sessionUsage(rows: Obj[], from: string, to: string): ModelUsage[] {
  const lo = from.slice(0, 19);
  const hi = to.slice(0, 19);
  const inWindow = rows.filter((r) => {
    if (r.type !== 'assistant') return false;
    const t = str(r.timestamp).slice(0, 19);
    return t >= lo && t <= hi;
  });
  // One message is written as several lines; its last line carries its final usage.
  const messages = groupByMessage(inWindow)
    .sort((a, b) => compare(a.key, b.key))
    .map((x) => x.row)
    .filter((row) => contextOf(usageOf(row)) + num(usageOf(row).output_tokens) > 0);

  const byModel = new Map<string, Obj[]>();
  for (const row of messages) {
    const model = str(field(field(row, 'message'), 'model'));
    byModel.set(model, [...(byModel.get(model) ?? []), row]);
  }
  return [...byModel.keys()].sort((a, b) => compare(a, b)).map((model) => {
    const group = byModel.get(model)!;
    const usages = group.map(usageOf);
    const allPriced = group.every((r) => r.usd !== undefined && r.usd !== null);
    const windows = group.map((r) => r.window).filter((w) => w !== undefined && w !== null && w !== false);
    return {
      model,
      tokens: tokenTotals(usages),
      turns: group.length,
      peak: Math.max(0, ...usages.map(contextOf)),
      usd: allPriced
        ? {
          read: sumOrNull(group.map((r) => field(r.usd, 'read'))),
          write: sumOrNull(group.map((r) => field(r.usd, 'write'))),
          out: sumOrNull(group.map((r) => field(r.usd, 'out'))),
        }
        : null,
      window: windows.length ? str(windows[windows.length - 1]) : '',
    };
  });
}

/** A session's own turns, priced: one row of the report. */
export interface SessionCost {
  id: string;
  /** False when the mapping or the transcript is gone. */
  available: boolean;
  from: string;
  to: string;
  tokens: Tokens;
  turns: number;
  peak: number;
  offset: string;
  /** The priced part's dollars; null when nothing in the session could be priced. */
  usd: Dollars | null;
  /** The window of the model whose message carried the most context. */
  window: string;
  models: string[];
  /** The models whose token volume no table prices. */
  unpriced: string[];
}

/** Prices each model's share of the session at that model's rates, or at Copilot's recorded dollars. */
export function sessionCost(id: string, window: SessionWindow, usage: ModelUsage[], table: Map<string, Rate>): SessionCost {
  const total: Tokens = { input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0 };
  const usd: Dollars = { read: 0, write: 0, out: 0 };
  let pricedAny = false;
  let turns = 0;
  let peak = -1;
  let peakWindow = '';
  const models: string[] = [];
  const unpriced: string[] = [];
  for (const u of usage) {
    for (const k of Object.keys(total) as (keyof Tokens)[]) total[k] += u.tokens[k];
    turns += u.turns;
    if (u.model && !models.includes(u.model)) models.push(u.model);
    const priced: Priced | { read: number | null; write: number | null; out: number | null; window: string } | null =
      u.usd ? { ...u.usd, window: u.window } : price(table, u.model, u.tokens);
    if (!priced || priced.read === null) {
      if (u.model && !unpriced.includes(u.model)) unpriced.push(u.model);
    } else {
      pricedAny = true;
      usd.read = round6(usd.read + priced.read);
      usd.write = round6(usd.write + num(priced.write));
      usd.out = round6(usd.out + num(priced.out));
    }
    if (u.peak > peak) {
      peak = u.peak;
      peakWindow = priced?.window || u.window;
    }
  }
  return {
    id, available: true, from: window.from, to: window.to, tokens: total, turns, peak: Math.max(peak, 0),
    offset: window.offset, usd: pricedAny ? usd : null, window: peakWindow, models, unpriced,
  };
}

/** A session whose mapping or transcript is gone. */
export function unavailableSession(id: string): SessionCost {
  return {
    id, available: false, from: '', to: '', tokens: { input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0 },
    turns: 0, peak: 0, offset: '', usd: null, window: '', models: [], unpriced: [],
  };
}
