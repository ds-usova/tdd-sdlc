// Interval arithmetic on an agent's times, as seconds since 1970: its idle windows merged, and the time a group
// of agents was running, overlapping minutes counted once.

import { epoch } from '../core/time.ts';
import type { Agent } from './agents.ts';

/** An agent with its times as seconds since 1970, -1 where unreadable. */
export interface TimedAgent {
  a: Agent;
  start: number;
  end: number;
  /** The dollars, null when unpriced. */
  usd: number | null;
  /** The idle windows, sorted and merged so that no two touch or overlap. */
  idle: [number, number][];
}

/** Sorts windows by start and merges the ones that touch or overlap. */
function merge(windows: [number, number][]): [number, number][] {
  const sorted = [...windows].sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function idleOf(a: Agent): [number, number][] {
  const windows: [number, number][] = [];
  for (const [from, to] of a.idle) {
    const x = epoch(from);
    const y = epoch(to);
    if (x >= 0 && y >= 0 && y > x) windows.push([x, y]);
  }
  return merge(windows);
}

/** An agent's active windows: its span less its idle windows. */
function activeWindows(r: TimedAgent): [number, number][] {
  const out: [number, number][] = [];
  let cur = r.start;
  for (const [a, b] of r.idle) {
    if (a > cur) out.push([cur, a]);
    if (b > cur) cur = b;
  }
  if (r.end > cur) out.push([cur, r.end]);
  return out;
}

/** The seconds the agents were running, overlapping minutes counted once. */
export function runningTime(runs: TimedAgent[]): number {
  return merge(runs.flatMap(activeWindows)).reduce((s, [a, b]) => s + (b - a), 0);
}
