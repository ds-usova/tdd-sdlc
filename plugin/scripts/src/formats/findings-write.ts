// Changing review/findings.md: a change starts from a valid file, and its result is checked the same way, with
// the opening count recomputed, before it is written. Also the Markdown a new block or row is written as.
// findings-check.ts holds the check.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { readRawLines, writeLines } from '../core/files.ts';
import { clean } from '../core/lines.ts';
import { UNLISTED } from '../core/test-classes.ts';
import { pad2 } from '../core/text.ts';
import { checkLines } from './findings-check.ts';
import type { ClosableBlock } from './findings-parse.ts';
import { parseFindings, rankOf, tableSectionNamed } from './findings-parse.ts';

/** Writes the changed lines once their opening count is recomputed and they pass the same check. */
export function commit(io: Io, file: string, lines: string[]): void {
  const refused = `generated findings are invalid; ${file} was not changed`;
  const parsed = parseFindings(file, lines);
  // The count line is the only problem a change may leave behind: it is rewritten here.
  if (parsed.problems.length > (parsed.staleCount ? 1 : 0)) die(refused, 1);
  const at = lines.findIndex((l) => l.startsWith('**'));
  if (at >= 0) lines[at] = parsed.expectedSummary;
  const { report, ok, unlisted } = checkLines(io, file, lines);
  if (!ok) {
    for (const l of report) io.err(l);
    die(refused, 1);
  }
  if (unlisted) die(UNLISTED, 3);
  writeLines(io, file, lines);
}

/**
 * Adds a fragment to a section, or creates the section before the first one that follows it in the fixed
 * order. A table fragment is one row; a new table section gets its header first.
 */
export function insertFragment(lines: string[], section: string, fragment: string[]): string[] {
  const table = tableSectionNamed(section);
  const out: string[] = [];
  let inside = false;
  let done = false;
  const newSection = (): void => {
    out.push('', `## ${section}`, '');
    if (table) out.push(table.header, table.separator);
    out.push(...fragment);
    done = true;
  };
  // At the end of the target section: a block follows a blank line; a row joins its table.
  const appendToSection = (): void => {
    if (table) {
      let last = -1;
      for (const [i, l] of out.entries()) if (clean(l).startsWith('|')) last = i;
      out.splice(last + 1, 0, ...fragment);
    } else {
      out.push('', ...fragment);
    }
    done = true;
  };
  for (const line of lines) {
    if (clean(line).startsWith('## ')) {
      const heading = clean(line).slice(3);
      if (inside && !done) appendToSection();
      inside = heading === section;
      if (!done && !inside && rankOf(heading) > rankOf(section)) newSection();
    }
    out.push(line);
  }
  if (inside && !done) appendToSection();
  if (!done) newSection();
  return out;
}

/** The next number for a table prefix, past the highest in the file: "RX03". */
export function nextId(lines: string[], prefix: string): string {
  let max = 0;
  for (const line of lines) {
    const m = new RegExp(`^\\|\\s*${prefix}([0-9]+)\\s*\\|`).exec(line);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${pad2(max + 1)}`;
}

/**
 * Adds "- **Status** <status>" under the Fix line of the block `pick` returns, which refuses what it cannot pick.
 * A closed block is refused with `closedMessage`. No block, or one with no Fix line, writes the file as it was.
 */
export function closeBlock(
  io: Io, file: string, pick: (blocks: ClosableBlock[], raw: string[]) => ClosableBlock | undefined, status: string,
  closedMessage: string,
): void {
  const raw = readRawLines(io, file);
  const block = pick(parseFindings(file, raw).blocks, raw);
  if (block?.closed) die(closedMessage, 1);
  if (block && block.fix > 0) raw.splice(block.fix, 0, `- **Status** ${status}`);
  commit(io, file, raw);
}

/** A Bug or Critical block's heading. close-critical finds its block by it. */
export function blockHeading(module: string, summary: string): string {
  return `**\`${module}\` — ${summary}**`;
}

/** A block's reproduction line. close-bug finds its block by it. */
export function testLine(ref: string): string {
  return `- **Test** \`${ref}\`, disabled`;
}

function fixLine(fix: string, target: string): string {
  return `- **Fix** ${fix} · \`${target}\``;
}

export interface NewBug {
  module: string;
  summary: string;
  given: string;
  when: string;
  then: string;
  actual: string;
  test: string;
  fix: string;
  target: string;
}

export function bugBlock(b: NewBug): string[] {
  return [
    blockHeading(b.module, b.summary),
    '',
    `- **Given** ${b.given}`,
    `- **When** ${b.when}`,
    `- **Then** ${b.then}`,
    `- **Actual** ${b.actual}`,
    testLine(b.test),
    fixLine(b.fix, b.target),
  ];
}

export interface NewCritical {
  module: string;
  summary: string;
  /** As the file writes it: "bug", "deferred change", "refactoring candidate". */
  kind: string;
  measured: string;
  growsBecause: string;
  breaksAs: string;
  /** Written only for a bug: only a critical bug names a reproduction. */
  test: string;
  fix: string;
  target: string;
}

export function criticalBlock(c: NewCritical): string[] {
  return [
    blockHeading(c.module, c.summary),
    '',
    `- **Kind** ${c.kind}`,
    `- **Measured** ${c.measured}`,
    `- **Grows because** ${c.growsBecause}`,
    `- **Breaks as** ${c.breaksAs}`,
    ...(c.kind === 'bug' ? [testLine(c.test)] : []),
    fixLine(c.fix, c.target),
  ];
}

/** A table cell's text: a pipe would end the cell, so it is escaped. */
export const escapeCell = (s: string): string => s.replace(/\|/g, '\\|');

/** A new table row: its ID, open, the module in backticks, then its cells. */
export function openRow(id: string, module: string, cells: string[]): string {
  const row = [id, 'open', `\`${escapeCell(module)}\``, ...cells.map(escapeCell)];
  return `| ${row.join(' | ')} |`;
}
