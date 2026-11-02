// review/activity.html: the template beside the script with the run's data embedded as base64 JSON. The
// page draws everything in the browser; this file only gathers the lanes and their intervals.
//
// An agent's intervals were recorded by the stop hook. A session's are read from its transcript at report
// time (core/transcript-events.ts), because the session is still running and no hook owns it.

import { readFileSync } from 'node:fs';
import { itemHeaders } from '../core/checklist.ts';
import { totalUsd } from '../core/cost-line.ts';
import { fixed } from './format.ts';
import type { Json, Obj } from '../core/json.ts';
import { RawNumber, field, isObject, jsonObject, or, sortBy, str, textOrder, toJson } from '../core/json.ts';
import { own } from '../core/lookup.ts';
import { firstChars } from '../core/text.ts';
import type { Interval } from '../core/transcript-events.ts';
import type { Agent } from './agents.ts';
import type { SessionWindow } from './sessions.ts';

/** The line of the template the data replaces. */
const PLACEHOLDER = '__TDD_SDLC_ACTIVITY_DATA_BASE64__';

/** One lane and the intervals drawn on it. */
export interface LaneRows {
  lane: Obj;
  events: Json[];
}

/** An agent's lane: its metadata and the bounded activity the stop hook captured. */
export function agentLane(a: Agent): LaneRows {
  const line = a.line;
  const cost = a.usd ? new RawNumber(fixed(totalUsd(a.usd), 6)) : null;
  return {
    lane: {
      id: line.id ?? null,
      label: `${str(or(line.agent, 'agent'))} #${firstChars(str(line.id), 8)}`,
      kind: 'agent',
      agent_type: or(line.agent, ''),
      model: or(line.model, ''),
      parent: or(line.parent, ''),
      plan: or(line.plan, ''),
      started: or(line.started, ''),
      ended: or(line.ended, ''),
      assignment: or(line.assignment, null),
      metrics: {
        turns: or(line.turns, 0),
        peak_ctx: or(line.peak_ctx, 0),
        active: or(line.active, 0),
        cost_usd: cost,
      },
    },
    events: Array.isArray(line.activity) ? line.activity : [],
  };
}

/** A session's lane, with the intervals read from its transcript. `why` names an error that left none read. */
export function sessionLane(session: string, window: SessionWindow, events: Interval[], why = ''): LaneRows {
  const label = `session ${session.slice(0, 8)}`;
  return {
    lane: {
      id: `session:${session}`, label: why === '' ? label : `${label} (activity not read: ${why})`,
      kind: 'session', agent_type: 'session',
      parent: '', started: window.from, ended: window.to,
    },
    events: events.map(jsonObject),
  };
}

// ---------------------------------------------------------------- the page

/**
 * The header line of every item in the work files the assignments name, 120 characters at most, per
 * work file and item ID. A work file the tree no longer holds at its recorded path is looked for under
 * the task directory, where an archived task keeps it.
 */
export function itemTitles(agents: Agent[], repoRoot: string, taskDir: string, taskName: string): Obj {
  const named = agents.map((a) => field(a.line.assignment, 'work_file'))
    .filter((f): f is string => typeof f === 'string' && f !== '');
  const files = [...new Set(named)].sort(textOrder);
  const titles: Obj = {};
  for (const wf of files) {
    let text = readText(`${repoRoot}/${wf}`);
    const marker = `/${taskName}/`;
    if (text === null && wf.includes(marker)) text = readText(`${taskDir}/${wf.slice(wf.indexOf(marker) + marker.length)}`);
    if (text === null) continue;
    for (const { id, title } of itemHeaders(text.split('\n').map((l) => l.replace(/\r/g, '')))) {
      const known = own(titles, wf);
      const items = isObject(known) ? known : (titles[wf] = {});
      (items as Obj)[id] = firstChars(title, 120);
    }
  }
  return titles;
}

function readText(path: string): string | null {
  try { return readFileSync(path, 'utf8'); } catch { return null; }
}

/** The JSON the page reads: lanes in start order, intervals in time order. */
export function pageData(task: string, offset: string, titles: Obj, lanes: LaneRows[]): Json {
  return {
    schema: 3,
    task,
    offset,
    item_titles: titles,
    lanes: sortBy(lanes.map((l) => l.lane), (l) => [l.started, l.id]),
    events: sortBy(lanes.flatMap((l) => l.events), (e) => {
      const o = isObject(e) ? e : {};
      return [o.started, o.ended, o.lane, o.state, o.tool, o.call];
    }),
  };
}

/** The offset of the agent that ended last, the page's clock; +0000 without one. */
export function pageOffset(agents: Agent[]): string {
  const last = sortBy(agents.filter((a) => str(a.line.offset) !== ''), (a) => [a.line.ended]).at(-1);
  return last ? str(last.line.offset) : '+0000';
}

/** The template with the data in place of its placeholder line; null when the template has none. */
export function fillTemplate(template: string, data: Json): string | null {
  const lines = template.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const at = lines.indexOf(PLACEHOLDER);
  if (at < 0) return null;
  lines[at] = Buffer.from(toJson(data), 'utf8').toString('base64');
  return lines.map((l) => l + '\n').join('');
}
