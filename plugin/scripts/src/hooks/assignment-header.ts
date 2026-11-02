// The assignment header the validate-agent-assignment hook prepends to an implementation agent's prompt, and
// the stop hook reads back. Four lines - workflow, work file, assigned items, basis - and a relaunch's Reason
// line right after them.

import { slashed } from '../core/paths.ts';

export type Workflow = 'implement-plan' | 'fix-bug' | 'rework' | 'upgrade-deps' | 'small-change';

export interface Header {
  /** As read back: whatever the prompt's Workflow line holds, '' without one. The hook writes only a Workflow. */
  workflow: string;
  workFile: string;
  /** The item IDs, space-separated; 'none' for a reproduction brief. */
  items: string;
  basis: string;
  /** '' when the launch is no relaunch. */
  reason: string;
}

/** The header's fixed lines, before any Reason line. */
const FIXED_LINES = 4;

export function formatHeader(h: Header & { workflow: Workflow }): string {
  const lines = [`Workflow: ${h.workflow}`, `Work file: ${h.workFile}`, `Assigned items: ${h.items}`, `Assignment basis: ${h.basis}`];
  if (h.reason) lines.push(`Reason: ${h.reason}`);
  return lines.join('\n');
}

/** The header a prompt starts with. A prompt without one reads as every field ''. */
export function parseHeader(prompt: string): Header {
  const lines = prompt.split('\n');
  const after = (label: string): string => lines.find((l) => l.startsWith(label))?.slice(label.length) ?? '';
  const reason = lines[FIXED_LINES] ?? '';
  return {
    workflow: after('Workflow: '),
    workFile: slashed(after('Work file: ')),
    items: after('Assigned items: '),
    basis: after('Assignment basis: '),
    reason: reason.startsWith('Reason: ') ? reason.slice('Reason: '.length) : '',
  };
}
