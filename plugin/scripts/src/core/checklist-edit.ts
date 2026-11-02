// What every checklist format does to its files: ticks boxes, appends a run-log entry, prints step blocks.

import type { Io } from './io.ts';
import { isRunLogHeading } from './checklist.ts';
import { readRawLines, writeLines } from './files.ts';
import { clean } from './lines.ts';
import { pad2 } from './text.ts';

/**
 * Prints each ID's block as the file writes it, a blank line between them. `range` gives the block's first and
 * last line, 1-based, or refuses the ID; the blocks before a refused one are already printed.
 */
export function printBlocks(
  io: Io, lines: string[], ids: string[], range: (id: string) => { start: number; end: number },
): void {
  ids.forEach((id, i) => {
    const { start, end } = range(id);
    if (i > 0) io.out('');
    for (const line of lines.slice(start - 1, end)) io.out(line);
  });
}

/**
 * Ticks the checkbox at the head of each line given, 1-based, and writes the file once. Returns its lines as
 * written, carriage returns kept. Anchored to the head of the line: a "[ ]" in the prose is left alone.
 */
export function tickBoxes(io: Io, file: string, lineNumbers: number[]): string[] {
  const raw = readRawLines(io, file).map((line, i) => (
    lineNumbers.includes(i + 1) ? line.replace(/^-[ \t]+\[ \]/, '- [x]') : line
  ));
  writeLines(io, file, raw);
  return raw;
}

/**
 * Appends "- **RL<n> (<id>):** <note>" and an empty "Resolved:" line as the last entry of the log's Run Log, which
 * is created at the end of the log when absent. The number follows `lastEntry`. Returns the entry's label.
 */
export function appendRunLogEntry(io: Io, log: string, id: string, note: string, lastEntry: number): string {
  const raw = readRawLines(io, log);
  let start = raw.findIndex((l) => isRunLogHeading(clean(l)));
  if (start < 0) {
    raw.push('', '## Run Log');
    start = raw.length - 1;
  }
  let next = raw.findIndex((l, i) => i > start && clean(l).startsWith('## '));
  if (next < 0) next = raw.length;
  let insertAfter = start;
  for (const [i, line] of raw.entries()) if (i > start && i < next && clean(line).trim() !== '') insertAfter = i;
  const label = `RL${pad2(lastEntry + 1)}`;
  raw.splice(insertAfter + 1, 0, '', `- **${label} (${id}):** ${note}`, '  - Resolved:');
  writeLines(io, log, raw);
  return label;
}
