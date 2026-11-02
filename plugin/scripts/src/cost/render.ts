// review/cost.md: the cost and volume tables, per agent type and per plan, and the task total. It prints what
// summary.ts sums and does no pricing: every agent and session arrives priced, with null dollars where nothing in
// the row was priced.

import { totalUsd } from '../core/cost-line.ts';
import { clockStamp, fixed, hhmm } from './format.ts';
import { epoch } from '../core/time.ts';
import type { Agent } from './agents.ts';
import type { TimedAgent } from './intervals.ts';
import { idleOf, runningTime } from './intervals.ts';
import type { SessionCost } from './sessions.ts';
import type { TaskTotal, TypeRow } from './summary.ts';
import { planSums, sessionUsd, taskTotal, typeRows } from './summary.ts';
import { DASH } from '../core/text.ts';

interface ReportInput {
  task: string;
  /** The moment of the run, as a UTC timestamp. */
  now: string;
  agents: Agent[];
  sessions: SessionCost[];
  /** Lines recorded before the hook wrote the newer fields. */
  skipped: number;
  /** The sentence naming where the rates came from. */
  rates: string;
  pricedBy: PricedBy;
}

/** Who priced the rows: the rates, Copilot CLI, or some each. */
export type PricedBy = 'rates' | 'copilot' | 'mixed';

// ---------------------------------------------------------------- formatting

// The first count the k form would print as "1000k"; from here it is "1.0M".
const ROUNDS_TO_MILLION = 999500;

/** "12k", "1.5M", "640". */
function tokens(t: number): string {
  if (t >= ROUNDS_TO_MILLION) return `${fixed(t / 1000000, 1)}M`;
  if (t >= 1000) return `${Math.trunc(t / 1000 + 0.5)}k`;
  return `${Math.trunc(t)}`;
}

/** "$10.88"; an unpriced amount is a dash. A sum that leaves an unpriced agent out is starred. */
function dollars(u: number | null, starred = false): string {
  return u === null ? DASH : `$${fixed(u, 2)}${starred ? '*' : ''}`;
}

function percent(u: number | null, total: number): string {
  if (u === null || total <= 0) return DASH;
  return `${Math.trunc(u / total * 100 + 0.5)}%`;
}

/** Peak context against the window: "31%", or a dash without a window. */
function ofWindow(peak: number, window: string): string {
  const w = Number(window);
  if (window === '' || !(w > 0)) return DASH;
  return `${Math.trunc(peak / w * 100 + 0.5)}%`;
}

/** "25m" above a minute, "20s" below it. */
function duration(seconds: number): string {
  const d = Math.max(seconds, 0);
  if (d < 60) return `${Math.trunc(d)}s`;
  return `${Math.trunc(d / 60 + 0.5)}m`;
}

function spanText(from: number, to: number): string {
  return from < 0 || to < 0 ? '0s' : duration(to - from);
}

/** The plan as the task names it: module-a/plan.md. */
function planName(plan: string): string {
  return plan.replace(/^docs\/[0-9]+-[^/]+\//, '');
}

/** "+0200" → 7200; null for anything else. */
function offsetSeconds(o: string): number | null {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(o);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60);
}

/** "session (own turns)", with the session named when the task saw more than one. */
function sessionLabel(s: SessionCost, count: number): string {
  return count === 1 ? 'session (own turns)' : `session ${s.id.slice(0, 8)} (own turns)`;
}

// ---------------------------------------------------------------- the report

export function renderReport(input: ReportInput): string[] {
  const runs: TimedAgent[] = input.agents.map((a) => ({
    a,
    start: epoch(a.started),
    end: epoch(a.ended),
    usd: a.usd ? totalUsd(a.usd) : null,
    idle: idleOf(a),
  }));
  const sessions = input.sessions;
  const ok = sessions.filter((s) => s.available);
  const offset = pickOffset(runs, ok);
  const types = typeRows(runs);
  const total = taskTotal(runs, ok);

  const out: string[] = [];
  const now = epoch(input.now);
  out.push(`# Cost · ${input.task}`, '');
  const zone = offset ? `${offset.name}, the latest record's offset` : 'UTC, no offset recorded';
  out.push(`Written by \`scripts/cost/cost.sh report\` at ${clockStamp(now, offset?.seconds ?? 0)} (${zone}).`);
  out.push('Re-run the script rather than edit this file.');
  if (input.rates) out.push(input.rates);
  if (input.skipped > 0) {
    const one = input.skipped === 1;
    out.push(`${input.skipped} line${one ? '' : 's'} recorded before the format change ${one ? 'is' : 'are'} skipped.`);
  }
  costTable(out, input, sessions, types, total.usd);
  volumeTable(out, sessions, types);
  planTable(out, runs);
  totalTable(out, total, now, offset?.seconds ?? 0);
  return out;
}

/**
 * One offset per report: the session with the latest window end, since the report's own call has just
 * rewritten its mapping; else the agent with the latest end; else none, and times are UTC.
 */
function pickOffset(runs: TimedAgent[], ok: SessionCost[]): { seconds: number; name: string } | null {
  let best = -1;
  let pick = '';
  for (const s of ok) {
    if (offsetSeconds(s.offset) === null) continue;
    if (epoch(s.to) > best) { best = epoch(s.to); pick = s.offset; }
  }
  if (pick === '') {
    best = -1;
    for (const r of runs) {
      if (offsetSeconds(r.a.offset) === null) continue;
      if (r.end > best) { best = r.end; pick = r.a.offset; }
    }
  }
  if (pick === '') return null;
  return { seconds: offsetSeconds(pick)!, name: `UTC${pick.slice(0, 3)}:${pick.slice(3, 5)}` };
}

function costTable(out: string[], input: ReportInput, sessions: SessionCost[], types: TypeRow[], total: number): void {
  out.push('', '## Cost', '');
  out.push('| agent | n | $ | % | read $ | write $ | out $ | time | model |');
  out.push('|-------|---|---|---|--------|---------|-------|------|-------|');
  for (const s of sessions) {
    const label = sessionLabel(s, sessions.length);
    if (!s.available) {
      out.push(`| ${label} | 1 | unavailable | | | | | unavailable | |`);
      continue;
    }
    const star = s.unpriced.length > 0;
    const u = sessionUsd(s);
    out.push(`| ${label} | 1 | ${dollars(u, star)} | ${percent(u, total)} | ${dollars(s.usd?.read ?? null, star)} | `
      + `${dollars(s.usd?.write ?? null, star)} | ${dollars(s.usd?.out ?? null, star)} | `
      + `${spanText(epoch(s.from), epoch(s.to))} | ${s.models.join(', ')} |`);
  }
  for (const t of types) {
    const p = (x: number): number | null => (t.priced ? x : null);
    const star = t.unpriced && t.priced;
    const u = p(t.readUsd + t.writeUsd + t.outUsd);
    out.push(`| ${t.type} | ${t.runs.length} | ${dollars(u, star)} | ${percent(u, total)} | ${dollars(p(t.readUsd), star)} | `
      + `${dollars(p(t.writeUsd), star)} | ${dollars(p(t.outUsd), star)} | ${duration(runningTime(t.runs))} | ${t.models.join(', ')} |`);
  }
  out.push('');
  if (input.pricedBy === 'copilot') {
    out.push('- `$`: what Copilot CLI priced the calls at. It is not the bill: Copilot charges premium requests.');
    out.push('- `read $`, `write $`, `out $`: input and cache reads, cache writes, and output, at Copilot\'s');
    out.push('  per-token prices.');
  } else {
    out.push('- `$`: what the run would cost at API rates. On a subscription plan it is not a bill.');
    out.push('- `read $`: cache reads at the read multiplier (a tenth of the input rate, or less on some models),');
    out.push('  plus input at the input rate.');
    out.push('- `write $`: cache writes at 1.25× the input rate for the 5-minute TTL and 2× for the 1-hour one.');
    out.push('- `out $`: output at the output rate.');
    if (input.pricedBy === 'mixed') out.push('- A row run on Copilot CLI carries the price Copilot recorded for its calls, not API rates.');
  }
  out.push('- `%`: the share of the task\'s total.');
  out.push('- `—`: a row priced nowhere. `*`: a sum that leaves out an unpriced agent.');
}

function volumeTable(out: string[], sessions: SessionCost[], types: TypeRow[]): void {
  out.push('', '## Volume', '');
  out.push('| agent | turns | input | output | cache write | cache read | peak ctx | of window |');
  out.push('|-------|-------|-------|--------|-------------|------------|----------|-----------|');
  for (const s of sessions) {
    const label = sessionLabel(s, sessions.length);
    if (!s.available) {
      out.push(`| ${label} | unavailable | | | | | | |`);
      continue;
    }
    const t = s.tokens;
    out.push(`| ${label} | ${s.turns} | ${tokens(t.input)} | ${tokens(t.output)} | ${tokens(t.cache5m + t.cache1h)} | `
      + `${tokens(t.cacheRead)} | ${tokens(s.peak)} | ${ofWindow(s.peak, s.window)} |`);
  }
  for (const t of types) {
    out.push(`| ${t.type} | ${t.turns} | ${tokens(t.tokens.input)} | ${tokens(t.tokens.output)} | ${tokens(t.tokens.write)} | `
      + `${tokens(t.tokens.read)} | ${tokens(t.peak)} | ${ofWindow(t.peak, t.window)} |`);
  }
  out.push('');
  out.push('- `cache read`: the conversation prefix, re-read from cache on each turn, not new tokens. It grows');
  out.push('  with roughly the square of the turn count.');
  out.push('- `peak ctx`: the largest one message\'s input + cache write + cache read, the most context the');
  out.push('  agent carried at once. A type\'s is its largest agent\'s.');
  out.push('- `of window`: `peak ctx` against the model\'s context window.');
}

/** One row per plan the agents ran under; no table when none names a plan. */
function planTable(out: string[], runs: TimedAgent[]): void {
  const sorted = planSums(runs);
  if (sorted.length === 0) return;
  out.push('', '| plan | agents | $ | time |', '|------|--------|---|------|');
  for (const [plan, p] of sorted) {
    out.push(`| \`${planName(plan)}\` | ${p.n} | ${dollars(p.priced ? p.usd : null, p.unpriced && p.priced)} | ${spanText(p.first, p.last)} |`);
  }
}

function totalTable(out: string[], total: TaskTotal, now: number, offset: number): void {
  // The span runs from the first agent or session start to now.
  const first = total.first < 0 ? now : total.first;
  const { unpricedRows, unpricedModels } = total;
  out.push('', '## Task total', '', '| $ | span |', '|---|------|');
  out.push(`| ${dollars(total.usd, unpricedRows > 0)} | ${spanText(first, now)} (${hhmm(first, offset)} → ${hhmm(now, offset)}) |`);
  if (unpricedRows > 0) {
    out.push('', `* excludes ${unpricedRows} unpriced agent${unpricedRows === 1 ? '' : 's'} (${unpricedModels.replace(/,/g, ', ')})`);
  }
}
