// The sums review/cost.md prints: one row per agent type, one per plan, and the task's total.

import { totalUsd } from '../core/cost-line.ts';
import { epoch } from '../core/time.ts';
import type { TimedAgent } from './intervals.ts';
import type { SessionCost } from './sessions.ts';

/** One agent type across the task. */
export interface TypeRow {
  type: string;
  runs: TimedAgent[];
  readUsd: number;
  writeUsd: number;
  outUsd: number;
  priced: boolean;
  unpriced: boolean;
  tokens: { input: number; output: number; write: number; read: number };
  turns: number;
  peak: number;
  window: string;
  first: number;
  models: string[];
}

/** The agents of one plan. */
export interface PlanSum {
  n: number;
  usd: number;
  priced: boolean;
  unpriced: boolean;
  first: number;
  last: number;
}

/** The task's total over the priced agents and sessions, and what it leaves out. */
export interface TaskTotal {
  usd: number;
  unpricedRows: number;
  /** The unpriced models, comma-separated. */
  unpricedModels: string;
  /** The first agent or session start, -1 when there is none. */
  first: number;
}

function addModel(list: string[], model: string): void {
  if (model !== '' && !list.includes(model)) list.push(model);
}

function addToList(list: string, models: string): string {
  if (models === '' || `,${list},`.includes(`,${models},`)) return list;
  return list === '' ? models : `${list},${models}`;
}

export function sessionUsd(s: SessionCost): number | null {
  return s.usd ? totalUsd(s.usd) : null;
}

/** Sorted by each type's first start. */
export function typeRows(runs: TimedAgent[]): TypeRow[] {
  const rows = new Map<string, TypeRow>();
  for (const r of runs) {
    let t = rows.get(r.a.agent);
    if (!t) {
      t = {
        type: r.a.agent, runs: [], readUsd: 0, writeUsd: 0, outUsd: 0, priced: false, unpriced: false,
        tokens: { input: 0, output: 0, write: 0, read: 0 }, turns: 0, peak: 0, window: '', first: r.start, models: [],
      };
      rows.set(r.a.agent, t);
    }
    t.runs.push(r);
    if (r.a.usd) {
      t.readUsd += r.a.usd.read;
      t.writeUsd += r.a.usd.write;
      t.outUsd += r.a.usd.out;
      t.priced = true;
    } else {
      t.unpriced = true;
    }
    t.tokens.input += r.a.tokens.input;
    t.tokens.output += r.a.tokens.output;
    t.tokens.write += r.a.tokens.cache5m + r.a.tokens.cache1h;
    t.tokens.read += r.a.tokens.cacheRead;
    t.turns += r.a.turns;
    // A type's peak is its largest agent's, and the window is that agent's.
    if (r.a.peak >= t.peak) {
      t.peak = r.a.peak;
      t.window = r.a.window;
    }
    if (r.start < t.first) t.first = r.start;
    addModel(t.models, r.a.model);
  }
  return [...rows.values()].sort((x, y) => x.first - y.first);
}

/** `ok` holds the sessions whose transcript was read. */
export function taskTotal(runs: TimedAgent[], ok: SessionCost[]): TaskTotal {
  let total = 0;
  let unpricedRows = 0;
  let unpricedModels = '';
  for (const r of runs) {
    if (r.usd !== null) total += r.usd;
    else { unpricedRows++; unpricedModels = addToList(unpricedModels, r.a.model); }
  }
  for (const s of ok) {
    const u = sessionUsd(s);
    if (u !== null) total += u;
    if (s.unpriced.length) { unpricedRows++; unpricedModels = addToList(unpricedModels, s.unpriced.join(',')); }
  }
  let first = -1;
  for (const r of runs) if (first < 0 || r.start < first) first = r.start;
  for (const s of ok) if (first < 0 || epoch(s.from) < first) first = epoch(s.from);
  return { usd: total, unpricedRows, unpricedModels, first };
}

/** One entry per plan the agents ran under, by first start; empty when none names a plan. */
export function planSums(runs: TimedAgent[]): [string, PlanSum][] {
  const plans = new Map<string, PlanSum>();
  for (const r of runs) {
    if (r.a.plan === '') continue;
    let p = plans.get(r.a.plan);
    if (!p) {
      p = { n: 0, usd: 0, priced: false, unpriced: false, first: r.start, last: r.end };
      plans.set(r.a.plan, p);
    }
    p.n++;
    if (r.usd !== null) { p.usd += r.usd; p.priced = true; } else p.unpriced = true;
    if (r.start < p.first) p.first = r.start;
    if (r.end > p.last) p.last = r.end;
  }
  return [...plans.entries()].sort((x, y) => x[1].first - y[1].first);
}
