// The parts of one checklist line that steps and the log's records both read: a labelled line, and the second
// part of a header.

import { SEP, trim } from './text.ts';

/** "  - name: …" under a step or an attempt. */
export const FIELD = /^[ \t]+-[ \t]+[A-Za-z-]+:/;

/** "  - name: value" → its name and its trimmed value. */
export function labelled(text: string): { name: string; value: string } {
  const line = trim(text).replace(/^-[ \t]+/, '');
  const colon = line.indexOf(':');
  return { name: line.slice(0, colon), value: trim(line.slice(colon + 1)) };
}

/** The second part of "<head> · <part> · …", trimmed; empty when there is none. */
export function secondPart(line: string): string {
  const p1 = line.indexOf(SEP);
  if (p1 < 0) return '';
  const rest = line.slice(p1 + SEP.length);
  const p2 = rest.indexOf(SEP);
  return trim(p2 >= 0 ? rest.slice(0, p2) : rest);
}
