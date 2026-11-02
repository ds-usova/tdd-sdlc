// The spec's approval: "**Approved:** <who>, <date>, <hash>" under its Format line. The hash covers the spec from
// its first "## " heading, so a later edit makes the approval stale.

import { createHash } from 'node:crypto';
import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { readRawLines, writeLines } from '../core/files.ts';
import { clean } from '../core/lines.ts';
import { pad2 } from '../core/text.ts';

/**
 * The approval hash: the spec from its first "## " heading to the end, carriage returns dropped, hashed the
 * way `git hash-object` hashes a file, first 12 hex digits. The header above - title, Format, Approved - is
 * not part of what was approved.
 */
export function specHash(rawLines: string[]): string {
  const first = rawLines.findIndex((l) => l.startsWith('## '));
  const body = first < 0 ? [] : rawLines.slice(first);
  const content = Buffer.from(body.map((l) => clean(l) + '\n').join(''), 'utf8');
  const blob = Buffer.concat([Buffer.from(`blob ${content.length}\0`), content]);
  return createHash('sha1').update(blob).digest('hex').slice(0, 12);
}

/** What follows "**Approved:**": "<who>, <date>, <hash>". Empty when the spec carries no such line. */
function approvedLine(lines: string[]): string {
  for (const line of lines) {
    const approved = /^\*\*Approved:\*\*[ \t\v\f\r]*(.*[^ \t\v\f\r])[ \t\v\f\r]*$/.exec(line)?.[1];
    if (approved !== undefined) return approved;
  }
  return '';
}

/** "a, b, c" → ["a, b", "c"]: everything before the last ", " and what follows it. */
function splitLast(s: string): [string, string] {
  const i = s.lastIndexOf(', ');
  return i < 0 ? [s, s] : [s.slice(0, i), s.slice(i + 2)];
}

/** Today in the local time zone, as YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** `approved`: exit 0 when the Approved line carries the hash of the spec as it stands. */
export function checkApproved(io: Io, spec: string): number {
  const raw = readRawLines(io, spec);
  const line = approvedLine(raw.map(clean));
  if (!line) {
    die('not approved - the spec carries no **Approved:** line; plan-task writes it when started on the spec', 1);
  }
  const [who, recorded] = splitLast(line);
  if (recorded !== specHash(raw)) {
    die('approval predates an edit - the spec changed since **Approved:** was written; run plan-task on it again', 1);
  }
  io.out(`approved by ${who}`);
  return 0;
}

/** `approve`: writes "**Approved:** <who>, <date>, <hash>" over any Approved line there is, else under the Format line. */
export function approveSpec(io: Io, spec: string, who: string): number {
  const raw = readRawLines(io, spec);
  const line = `**Approved:** ${who}, ${today()}, ${specHash(raw)}`;
  const isApproved = (l: string): boolean => l.startsWith('**Approved:**');
  const isFormat = (l: string): boolean => l.startsWith('**Format:**');
  let out: string[];
  if (raw.some(isApproved)) out = raw.map((l) => (isApproved(l) ? line : l));
  else if (raw.some(isFormat)) out = raw.flatMap((l) => (isFormat(l) ? [l, line] : [l]));
  else die('the spec has no **Format:** line to write the approval under');
  writeLines(io, spec, out);
  io.out(line);
  return 0;
}
