// What status and next print for a plan: done/total per group, and the items that can start now.

import type { Item, Plan } from './plan-parse.ts';

const GROUP_WIDTH = 28;
const COUNT_WIDTH = 3;
const ID_WIDTH = 6;

// ---------------------------------------------------------------------------------------------- status

/** Done/total per group, the open IDs beside it, and the total. */
export function statusLines(plan: Plan): string[] {
  const groups = new Map<string, { done: number; total: number; open: string[] }>();
  for (const item of plan.items) {
    const name = item.group || '(ungrouped)';
    const g = groups.get(name) ?? { done: 0, total: 0, open: [] };
    groups.set(name, g);
    g.total++;
    if (item.done) g.done++;
    else g.open.push(item.id);
  }
  const lines: string[] = [];
  for (const [name, g] of groups) {
    const counts = `${String(g.done).padStart(COUNT_WIDTH)}/`;
    lines.push(g.open.length === 0
      ? `${name.padEnd(GROUP_WIDTH)} ${counts}${g.total}`
      : `${name.padEnd(GROUP_WIDTH)} ${counts}${String(g.total).padEnd(COUNT_WIDTH + 1)} open: ${g.open.join(', ')}`);
  }
  const done = plan.items.filter((i) => i.done).length;
  lines.push(`${'TOTAL'.padEnd(GROUP_WIDTH)} ${String(done).padStart(COUNT_WIDTH)}/${plan.items.length}`);
  return lines;
}

// ---------------------------------------------------------------------------------------------- next

/** The part of the plan a run covers. Both match any part of a heading, case-insensitively. */
interface Scope {
  group: string;
  /** Section names, any of which an item's section may match. */
  sections: string[];
}

function has(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

export function inScope(item: Item, scope: Scope): boolean {
  if (scope.group !== '' && !has(item.group, scope.group)) return false;
  if (scope.sections.length === 0) return true;
  return scope.sections.some((s) => s !== '' && has(item.section, s));
}

/** Refuses a scope that names no group, more than one, or no item. The message is the reason. */
export function scopeProblem(plan: Plan, scope: Scope): string | null {
  if (scope.group !== '') {
    const matching = [...new Set(plan.items.map((i) => i.group).filter((g) => has(g, scope.group)))];
    if (matching.length === 0) return `no group matching '${scope.group}' in this plan`;
    if (matching.length > 1) return `'${scope.group}' matches ${matching.length} groups - narrow it: ${matching.join(', ')}`;
  }
  if (!plan.items.some((i) => inScope(i, scope))) return 'no item is in scope';
  return null;
}

/**
 * The items that can start now, longest remaining chain first, then the items that may ride with them; with
 * `all`, also what waits and on what. Groups run in the order the plan lists them, so only the earliest group
 * with open work in scope is offered.
 */
export function nextLines(plan: Plan, scope: Scope, all: boolean): string[] {
  const first = plan.items.find((i) => !i.done && inScope(i, scope));
  if (!first) return ['every item in scope is ticked'];
  const stage = first.group;
  const lines = [`group: ${stage || '(ungrouped)'}`];

  const eligible: Item[] = [];
  const waiting = new Map<string, string[]>();
  for (const item of plan.items) {
    if (item.done || item.group !== stage || !inScope(item, scope)) continue;
    const blockers = item.deps.filter((d) => !plan.byId.get(d)?.done);
    if (blockers.length === 0) eligible.push(item);
    else waiting.set(item.id, blockers);
  }
  if (eligible.length === 0) lines.push('nothing eligible - every open item in this group waits on another');

  // Longest remaining chain first: under a parallelism cap, starting a short branch ahead of the critical path
  // costs a whole wave. Ties: each place, in plan order, swaps with every later item whose chain is longer.
  // So equal chains do not keep plan order, but always come out in the same order.
  const rank = chainLength(plan);
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [a, b] = [eligible[i], eligible[j]];
      if (a !== undefined && b !== undefined && rank(b.id) > rank(a.id)) [eligible[i], eligible[j]] = [b, a];
    }
  }
  for (const item of eligible) {
    lines.push(`${item.id.padEnd(ID_WIDTH)} ${item.header}`);
  }
  const riding = chained(plan, eligible, waiting);
  for (const item of riding) {
    const on = (waiting.get(item.id) ?? []).join(', ');
    lines.push(`  (chain) ${item.id.padEnd(ID_WIDTH)} after ${on}  ${item.header}`);
  }
  if (all) {
    for (const item of plan.items) {
      const on = waiting.get(item.id);
      if (on && !riding.includes(item)) lines.push(`  (waiting) ${item.id.padEnd(ID_WIDTH)} after ${on.join(', ')}`);
    }
  }
  return lines;
}

/**
 * The waiting items one agent can take together with what they wait on: every open dependency is eligible or
 * chained itself, and sits in the item's own section, so the same agent type implements both. In plan order.
 */
function chained(plan: Plan, eligible: Item[], waiting: Map<string, string[]>): Item[] {
  const startable = new Map(eligible.map((i) => [i.id, i.section]));
  const found: Item[] = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const item of plan.items) {
      const on = waiting.get(item.id);
      if (!on || startable.has(item.id) || !on.every((d) => startable.get(d) === item.section)) continue;
      startable.set(item.id, item.section);
      found.push(item);
      grew = true;
    }
  }
  return plan.items.filter((i) => found.includes(i));
}

/** The longest chain of open work that starts at an item, the item counted. A cycle counts once. */
function chainLength(plan: Plan): (id: string) => number {
  const memo = new Map<string, number>();
  const rank = (id: string): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    memo.set(id, 1);
    let best = 0;
    for (const item of plan.items) {
      if (!item.done && item.deps.includes(id)) best = Math.max(best, rank(item.id));
    }
    memo.set(id, best + 1);
    return best + 1;
  };
  return rank;
}
