// The two hosts a stop payload can come from, Claude Code and Copilot CLI, and what each does its own way: where
// the agent's events are, its parent, its prompt, its usage and its activity.

import { readFileSync } from 'node:fs';
import type { Obj } from '../core/json.ts';
import { field, isObject, or, parseJson, payloadText } from '../core/json.ts';
import { dirOf, isFileAt, nativePath } from '../core/paths.ts';
import type { Usage } from '../core/transcript.ts';
import { agentUsage, copilotUsage, isCopilotFile } from '../core/transcript.ts';
import type { Interval } from '../core/transcript-events.ts';
import { eventsOrNone, transcriptEvents } from '../core/transcript-events.ts';
import { trimmed } from './hook.ts';

export interface Host {
  /** The file the agent's events are read from, of the agent transcript and the session log the payload names. */
  transcript(agentTranscript: string, sessionLog: string): string;
  /** The agent's parent, '' when it is no agent's child, and the model the host's metadata names, '' for none. */
  parent(input: Obj, transcript: string, id: string, session: string): { parent: string; metaModel: string };
  prompt(rows: Obj[], id: string): string;
  /** null when the agent has nothing to record. */
  usage(rows: Obj[], id: string): Usage | null;
  /** The bounded activity intervals; `warn` says why they are missing. */
  activity(rows: Obj[], id: string, usage: Usage, warn: (what: string) => void): Interval[];
}

export const claudeCode: Host = {
  transcript: (agentTranscript) => agentTranscript,
  parent(_input, transcript, id) {
    const meta = parseJson(readOr(`${dirOf(transcript)}/agent-${id}.meta.json`));
    return { parent: payloadText(field(meta, 'parentAgentId')), metaModel: payloadText(field(meta, 'model')) };
  },
  prompt: (rows) => agentPrompt(rows),
  usage: (rows) => agentUsage(rows),
  activity(rows, id, usage, warn) {
    // Keep the bounded activity intervals with the cost line. The report can then be regenerated after Claude Code
    // has removed the agent transcript. A timestamp that is not a UTC time degrades to an empty timeline. Any other
    // error does too, said on stderr: the cost line matters more than its timeline.
    if (usage.started === '' || usage.ended === '') return [];
    const read = eventsOrNone(() => transcriptEvents(rows, id, usage.started, usage.ended));
    if (read.why !== null) warn(`wrote the cost line without activity: agent ${id}: ${read.why}`);
    return read.events;
  },
};

// Copilot CLI hands over no agent transcript. Its session's events.jsonl holds every agent's events, each carrying
// the agent's id, and is read instead.
export const copilot: Host = {
  transcript: (_agentTranscript, sessionLog) => sessionLog,
  parent(input, _transcript, _id, session) {
    // A child of the session names the session as its parent; only an agent's child has a parent.
    const p = trimmed(payloadText(input.parent_agent_id));
    return { parent: p !== session ? p : '', metaModel: '' };
  },
  prompt: (rows, id) => copilotPrompt(rows, id),
  usage(rows, id) {
    const usage = copilotUsage(rows, id);
    // An agent with no call of its own in the log has nothing to record.
    return usage.turns === 0 ? null : usage;
  },
  activity: () => [],
};

/** Copilot CLI when no agent transcript exists and the session log is Copilot's; else Claude Code. */
export function detectHost(agentTranscript: string, sessionLog: string): Host {
  return !isFileAt(agentTranscript) && isFileAt(sessionLog) && isCopilotFile(sessionLog) ? copilot : claudeCode;
}

function readOr(path: string): string {
  try { return readFileSync(nativePath(path), 'utf8'); } catch { return ''; }
}

/** The prompt of a Claude Code agent: the first user line's content, a string or its first text block's text. */
export function agentPrompt(rows: Obj[]): string {
  const user = rows.find((r) => r.type === 'user');
  const content = field(user?.message, 'content');
  if (typeof content === 'string') return payloadText(content);
  if (Array.isArray(content)) {
    const block = content.find((b) => isObject(b) && or(b.text, null) !== null);
    return payloadText(isObject(block) ? block.text : '');
  }
  return '';
}

/** The prompt of a Copilot CLI agent: its first user.message. */
function copilotPrompt(rows: Obj[], id: string): string {
  const event = rows.find((r) => r.agentId === id && r.type === 'user.message');
  return payloadText(field(event?.data, 'content'));
}
