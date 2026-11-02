// When a Claude Code transcript's time went to what: model turns, tool calls and waits for a resume, cut to a
// window. The idle rule lives here too: the stop hook's idle windows and the activity page's resume gaps both
// read it.

import { reason } from './io.ts';
import type { Json, Obj } from './json.ts';
import { epoch, utcStamp } from './time.ts';
import { asText, field, isObject, or, sortBy, str, toJson, uniqueBy } from './json.ts';
import { firstChars } from './text.ts';

/**
 * Each resume, with the line before it: [the line before, the resuming line]. A resume is a user line whose
 * content is a string, after the first user line. docs/cost-recording.md, "Idle windows".
 */
export function resumes<T extends Obj>(timed: T[]): [T, T][] {
  const first = timed.findIndex((r) => r.type === 'user');
  if (first < 0) return [];
  const out: [T, T][] = [];
  timed.forEach((r, i) => {
    const before = timed[i - 1];
    if (i > first && before !== undefined && r.type === 'user' && typeof field(r.message, 'content') === 'string') {
      out.push([before, r]);
    }
  });
  return out;
}

/** A transcript timestamp that is not a UTC time: what transcriptEvents throws, and a caller may catch. */
export class NotUtc extends Error {}

/** Seconds since 1970 for an exact UTC timestamp. Anything else throws. */
function epochStrict(v: Json): number {
  const s = asText(v).replace(/\.[0-9]+Z$/, 'Z');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)) throw new NotUtc(`not a UTC timestamp: ${s}`);
  return epoch(s);
}

/** "2026-09-08T14:12:01Z" for seconds since 1970. */
function isoOf(seconds: number): string {
  return utcStamp(new Date(seconds * 1000));
}

/** A transcript row with a timestamp: the only rows that become intervals. */
type Timed = Obj & { timestamp: string };

/** What an interval was spent on. `unknown` is a tool call no later row answers. */
export type IntervalState = 'model' | 'paused' | 'tool' | 'waiting' | 'unknown';

/** One interval of a lane, as the activity page draws it. */
export interface Interval {
  lane: string;
  state: IntervalState;
  tool: string;
  summary: string;
  /** The tool call's id; only a tool call has one. */
  call?: string;
  started: string;
  ended: string;
  incomplete: boolean;
  /** Whole seconds, after the cut to the window. */
  seconds: number;
}

const SUMMARY_CHARS = 500;

/** Whitespace runs as one space, at most SUMMARY_CHARS characters. */
function cleanSummary(v: Json): string {
  return firstChars(asText(v).replace(/[\r\n\t ]+/g, ' '), SUMMARY_CHARS);
}

function contentBlocks(row: Obj): Obj[] {
  const content = field(row.message, 'content');
  return Array.isArray(content) ? content.filter(isObject) : [];
}

/** What a tool call was about: its command, path, description or prompt, else its input as JSON. */
function toolSummary(input: Json): string | null {
  const i = or(input, {});
  if (!isObject(i)) return null;
  for (const key of ['command', 'file_path', 'path', 'description', 'prompt']) {
    if (typeof i[key] === 'string') return cleanSummary(i[key]);
  }
  return cleanSummary(Object.keys(i).length > 0 ? toJson(i) : '');
}

/**
 * An interval cut to the window. null when nothing of it is left. The bounds compare as text, as the
 * script always has; the length is in whole seconds.
 */
function clipped(e: Omit<Interval, 'seconds'>, from: string, to: string): Interval | null {
  const started = e.started < from ? from : e.started;
  const ended = e.ended > to ? to : e.ended;
  const a = epochStrict(started);
  const b = epochStrict(ended);
  if (a >= b) return null;
  return { ...e, started, ended, seconds: b - a };
}

/**
 * The intervals of one transcript inside a window: model turns, tool calls and resume gaps. Throws when a
 * timestamp is not a UTC time; the session then gets no intervals.
 */
export function transcriptEvents(rows: Obj[], lane: string, from: string, to: string): Interval[] {
  const timed = rows.filter((r): r is Timed => typeof r.timestamp === 'string');
  const all = [
    ...modelTurns(timed, lane, from, to),
    ...toolCalls(timed, lane, from, to),
    ...resumeGaps(timed, lane, from, to),
  ];
  const unique = uniqueBy(all, (e) => [e.lane, e.state, e.tool, e.started, e.ended, e.summary]);
  return sortBy(unique, (e) => [e.started, e.ended, e.state, e.tool]);
}

/**
 * The intervals `read` gives, or none when it throws. A timestamp that is not a UTC time only empties the
 * timeline. Any other error empties it too, and `why` says what it was; null when there is nothing to say.
 */
export function eventsOrNone(read: () => Interval[]): { events: Interval[]; why: string | null } {
  try {
    return { events: read(), why: null };
  } catch (e) {
    return { events: [], why: e instanceof NotUtc ? null : reason(e) };
  }
}

const PAUSE_AFTER_SECONDS = 10 * 60;

/**
 * A model turn is the first assistant row after a user row: the last user row is its input. A turn
 * longer than PAUSE_AFTER_SECONDS is a pause: model work was not observed.
 */
function modelTurns(rows: Timed[], lane: string, from: string, to: string): Interval[] {
  const out: Interval[] = [];
  let input: Timed | null = null;
  let answered = true;
  for (const row of rows) {
    if (row.type === 'user') {
      input = row;
      answered = false;
      continue;
    }
    if (row.type !== 'assistant') continue;
    const turn = answered ? null : input;
    answered = true;
    if (turn === null) continue;
    const e = clipped({
      lane, state: 'model', tool: '', summary: cleanSummary(or(field(row.message, 'model'), 'model turn')),
      started: turn.timestamp, ended: row.timestamp, incomplete: false,
    }, from, to);
    if (!e) continue;
    if (e.seconds > PAUSE_AFTER_SECONDS) {
      e.state = 'paused';
      e.summary = 'Long gap between input and response; model activity was not observed';
    }
    out.push(e);
  }
  return out;
}

/**
 * Every tool call, paired with the first later row that answers it. Without an answer it is unknown and
 * drawn as a one-second marker. A delegated call is waiting, not tool work.
 */
function toolCalls(rows: Timed[], lane: string, from: string, to: string): Interval[] {
  // Every row that answers a tool call, per tool_use_id, in transcript order.
  const answers = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const ids = new Set(contentBlocks(row).filter((b) => b.type === 'tool_result' && typeof b.tool_use_id === 'string')
      .map((b) => b.tool_use_id as string));
    for (const id of ids) answers.set(id, [...(answers.get(id) ?? []), i]);
  });
  const out: Interval[] = [];
  rows.forEach((row, i) => {
    for (const tool of contentBlocks(row)) {
      if (tool.type !== 'tool_use' || typeof tool.id !== 'string') continue;
      const summary = toolSummary(tool.input ?? null);
      // An input that is not an object has no summary; the call is left out.
      if (summary === null) continue;
      const at = (answers.get(tool.id) ?? []).find((k) => k > i);
      const answer = at === undefined ? undefined : rows[at];
      const complete = answer !== undefined && epochStrict(answer.timestamp) > epochStrict(row.timestamp);
      const name = str(tool.name);
      const e = clipped({
        lane,
        state: toolState(complete, name),
        tool: cleanSummary(or(tool.name, 'Unknown tool')),
        summary,
        call: tool.id,
        started: row.timestamp,
        ended: complete ? answer.timestamp : isoOf(epochStrict(row.timestamp) + 1),
        incomplete: !complete,
      }, from, to);
      if (e) out.push(e);
    }
  });
  return uniqueBy(out, (e) => [e.call]);
}

/** The tools that hand work to another agent. */
const DELEGATING_TOOL = /^(Agent|Task|TaskOutput)$/;

function toolState(complete: boolean, name: string): IntervalState {
  if (!complete) return 'unknown';
  return DELEGATING_TOOL.test(name) ? 'waiting' : 'tool';
}

/** Each wait for a resume, as a pause cut to the window. */
function resumeGaps(rows: Timed[], lane: string, from: string, to: string): Interval[] {
  const out: Interval[] = [];
  for (const [before, resume] of resumes(rows)) {
    // A line stamped '' would clip to the window's start: it opens no gap.
    if (before.timestamp === '') continue;
    const e = clipped({
      lane, state: 'paused', tool: '', summary: 'waiting for resume', started: before.timestamp, ended: resume.timestamp,
      incomplete: false,
    }, from, to);
    if (e) out.push(e);
  }
  return out;
}
