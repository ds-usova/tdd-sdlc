// Reads a review's review/findings.md: its title, the line counting what is open, and up to five sections in a
// fixed order. Critical and Bug hold blocks: a bold heading, then labelled bullets. Refactoring candidate,
// Deferred change and Performance hold tables whose rows carry an RX, DX or PX number.

import { clean } from '../core/lines.ts';
import { pad2, trim } from '../core/text.ts';

/** A section that holds a table: its name, the prefix its rows are numbered with, and its columns. */
export interface TableSection {
  name: string;
  prefix: string;
  /** The command that adds a row; each column after module is filled from the flag of its name. */
  command: string;
  /** The columns after #, Status and module. */
  columns: string[];
  header: string;
  separator: string;
  /** The cells a row holds. */
  width: number;
  /** The opening count's tally an open row adds to. */
  tally: 'refactoring' | 'deferred' | 'performance';
}

function tableSection(
  name: string, prefix: string, command: string, columns: string[], tally: TableSection['tally'],
): TableSection {
  const all = ['#', 'Status', 'module', ...columns];
  return {
    name, prefix, command, columns, tally,
    header: `| ${all.join(' | ')} |`,
    separator: `|${all.map((c) => '-'.repeat(c.length + 2)).join('|')}|`,
    width: all.length,
  };
}

export const TABLE_SECTIONS: readonly TableSection[] = [
  tableSection('Refactoring candidate', 'RX', 'add-refactoring', ['what', 'why'], 'refactoring'),
  tableSection('Deferred change', 'DX', 'add-deferred', ['what', 'why'], 'deferred'),
  tableSection('Performance', 'PX', 'add-performance', ['test', 'threshold', 'figure'], 'performance'),
];

export const tableSectionNamed = (section: string): TableSection | undefined =>
  TABLE_SECTIONS.find((t) => t.name === section);

const SECTIONS = ['Critical', 'Bug', ...TABLE_SECTIONS.map((t) => t.name)];
/** A section's place in the fixed order, from 1; 0 for a name that is not a section. */
export const rankOf = (section: string): number => SECTIONS.indexOf(section) + 1;

/** The ID prefixes of the table sections' rows, in section order. */
export const ID_PREFIXES = TABLE_SECTIONS.map((t) => t.prefix);

/** A Critical or Bug block is closed as done or withdrawn; a table row may also be closed as wontfix. */
export const BLOCK_CLOSINGS: readonly string[] = ['done', 'withdrawn'];
export const ROW_CLOSINGS: readonly string[] = [...BLOCK_CLOSINGS, 'wontfix'];

/** "TestClass#method": the shape a disabled reproduction is named in. */
export const TEST_REF = /^[A-Za-z_][A-Za-z0-9_.$]*#[A-Za-z_][A-Za-z0-9_$]*$/;
/** A block heading: **`module` — summary**. */
const BLOCK_HEADING = /^\*\*`[^`]+` — .+\*\*$/;
/** Where a block starts for the close commands: looser than BLOCK_HEADING, which also wants the closing "**". */
const CLOSE_HEADING = /^\*\*`[^`]+` — /;
/** "- **Test** `<ref>`, disabled", the ref captured. */
const TEST_LINE = /^- \*\*Test\*\* `(.*)`, disabled$/;
/** The start of a block field, "- **Label** ", with the space a field needs after its label. */
const BLOCK_FIELD_START = /^- \*\*[^*]+\*\* /;
/** A block field: - **Label** value. */
const BLOCK_FIELD = /^- \*\*([^*]+)\*\*[ \t]*(.*)$/;
/** The end of a Fix field: " · `target`". */
const FIX_TARGET = / · `[^`]+`$/;
/** A Test field's value: "`TestClass#method`" and what follows it. */
const TEST_FIELD = /^`([^`]*)`(.*)$/;
/** A table's header line, "| # |", whatever columns follow. */
const ANY_TABLE_HEADER = /^\|[ \t]*#[ \t]*\|/;
/** A table's separator line, dashes between pipes. */
const ANY_TABLE_SEPARATOR = /^\|[- |]+\|[ \t]*$/;

/** A closed entry's status: one of `closings`, then " · <why>". */
function isClosedStatus(status: string, closings: readonly string[]): boolean {
  return new RegExp(`^(${closings.join('|')}) · .+$`).test(status);
}

/** An open bug's reproduction, to be looked up in the repository. */
interface TestRef {
  ref: string;
  line: number;
}

interface Findings {
  /** "file:line: what is wrong", in file order. */
  problems: string[];
  /** The opening count as the open entries make it. */
  expectedSummary: string;
  /** The opening count as written is not that one; one of `problems` says so. */
  staleCount: boolean;
  /** The opening count as written: the first line that starts with "**". */
  summary: string;
  /** The tests the open defect blocks name. */
  openTests: TestRef[];
  blocks: ClosableBlock[];
}

/**
 * A block as close-critical and close-bug find it: from a Critical heading, or from a Test line anywhere in the
 * file, to the next line CLOSE_HEADING matches. One from a heading also ends at the next section. The lines that
 * end it are looser than the ones validation reads: a "- **Status**" or "- **Fix**" line need not be a field.
 */
export interface ClosableBlock {
  /** The Critical heading it starts at; empty for one that starts at a Test line. */
  heading: string;
  /** The ref its Test line names; empty for one that starts at a heading. */
  test: string;
  /** The first "- **Fix**" line in it, which a Status goes under; 0 when there is none. */
  fix: number;
  /** A "- **Status**" line stands in it. */
  closed: boolean;
}

interface Block {
  line: number;
  fields: Map<string, { value: string; line: number }>;
  order: string[];
}

/** A block field's value; empty when the block has no such field. */
function valueOf(block: Block, label: string): string {
  return block.fields.get(label)?.value ?? '';
}

/** The open entries of each kind: what the opening count counts. */
interface OpenCounts {
  critical: number;
  bug: number;
  refactoring: number;
  deferred: number;
  performance: number;
}

/** Reads a findings file. `name` is what problem lines start with. */
export function parseFindings(name: string, lines: string[]): Findings {
  const reader = new FindingsReader(name);
  lines.forEach((raw, i) => reader.line(clean(raw), i + 1));
  return reader.finish();
}

/** Reads a findings file line by line, checking each section as it closes. */
class FindingsReader {
  private readonly name: string;
  private readonly problems: string[] = [];
  private readonly open: OpenCounts = { critical: 0, bug: 0, refactoring: 0, deferred: 0, performance: 0 };
  private readonly openTests: TestRef[] = [];
  /** The line of the block that names each test. */
  private readonly testLines = new Map<string, number>();
  /** The line of each Critical heading. */
  private readonly criticalHeadings = new Map<string, number>();
  /** The number each table prefix expects next. */
  private readonly nextId = new Map<string, number>(ID_PREFIXES.map((p) => [p, 1]));
  private readonly seenSections = new Set<string>();
  /** The opening count as written: the first line that starts with "**". */
  private summary = '';
  private readonly blocks: ClosableBlock[] = [];
  /** The closable blocks the line being read still belongs to. */
  private reaching: ClosableBlock[] = [];

  // Where the reader is.
  private lineNo = 0;
  private section = '';
  /** The section's table, null when it holds blocks or is unknown. */
  private table: TableSection | null = null;
  /** The rank of the last section read, so the next one comes after it. */
  private lastRank = 0;
  /** The blocks or rows the section holds so far. */
  private entries = 0;
  private header = false;
  private separator = false;
  private block: Block | null = null;

  constructor(name: string) {
    this.name = name;
  }

  /** One line, without its line end, handed to the reader of the section it sits in. */
  line(line: string, n: number): void {
    this.lineNo = n;
    if (n === 1 && !/^# Review: .+/.test(line)) this.problem("first line must be '# Review: <name>'");
    if (this.summary === '' && line.startsWith('**')) this.summary = line;
    if (line.startsWith('## ')) this.sectionHeading(line.slice(3));
    else if (this.section === 'Bug' || this.section === 'Critical') this.blockLine(line);
    else if (this.table && line.startsWith('|')) this.tableLine(this.table, line);
    this.closableLine(line);
  }

  private closableLine(line: string): void {
    const test = TEST_LINE.exec(line)?.[1];
    if (line.startsWith('## ')) {
      this.reaching = this.reaching.filter((b) => b.heading === '');
    } else if (CLOSE_HEADING.test(line)) {
      this.reaching = [];
      if (this.section === 'Critical') this.startClosable(line, '');
    } else if (line.startsWith('- **Status**')) {
      for (const b of this.reaching) b.closed = true;
    } else if (line.startsWith('- **Fix**')) {
      for (const b of this.reaching) if (b.fix === 0) b.fix = this.lineNo;
    } else if (test !== undefined) {
      this.startClosable('', test);
    }
  }

  private startClosable(heading: string, test: string): void {
    const block = { heading, test, fix: 0, closed: false };
    this.blocks.push(block);
    this.reaching.push(block);
  }

  /** Closes the last section, then checks the opening count against the open entries. */
  finish(): Findings {
    this.finishSection();
    const summary = this.summary;
    if (summary === '') this.problem('no opening count line');
    const expectedSummary = openingCount(this.open);
    const nothingOpen = Object.values(this.open).every((c) => c === 0);
    const staleCount = nothingOpen ? !summary.startsWith('**Nothing open.**') : summary !== expectedSummary;
    if (staleCount) this.problem(`opening count is stale; expected ${expectedSummary}`);
    return {
      problems: this.problems, expectedSummary, staleCount, summary, openTests: this.openTests, blocks: this.blocks,
    };
  }

  private problem(msg: string): void {
    this.problems.push(`${this.name}:${this.lineNo}: ${msg}`);
  }

  /** "## <section>" names a known section, once, after the ones before it in the fixed order. */
  private sectionHeading(next: string): void {
    this.finishSection();
    if (!rankOf(next)) {
      this.problem(`unknown section '${next}'`);
      this.section = '';
      this.table = null;
      return;
    }
    if (this.seenSections.has(next)) this.problem(`duplicate section '${next}'`);
    if (rankOf(next) <= this.lastRank) this.problem(`section '${next}' is out of order`);
    this.seenSections.add(next);
    this.lastRank = rankOf(next);
    this.section = next;
    this.table = tableSectionNamed(next) ?? null;
    this.entries = 0;
    this.header = false;
    this.separator = false;
  }

  /** A section holds at least one entry; a table section holds its header and separator. */
  private finishSection(): void {
    this.finishBlock();
    const section = this.section;
    if (section === '') return;
    if (this.entries === 0) this.problem(`section '${section}' has no entries`);
    if (this.table) {
      if (!this.header) this.problem(`section '${section}' has no table header`);
      if (!this.separator) this.problem(`section '${section}' has no table separator`);
    }
  }

  /** In Critical and Bug, a block heading starts a block. A field belongs to the block above it, once. */
  private blockLine(line: string): void {
    if (BLOCK_HEADING.test(line)) {
      this.blockHeading(line);
      return;
    }
    const [, label, value] = (BLOCK_FIELD_START.test(line) ? BLOCK_FIELD.exec(line) : null) ?? [];
    if (label === undefined || value === undefined) return;
    if (!this.block) {
      this.problem(`a field appears before a ${this.section} heading`);
      return;
    }
    if (this.block.fields.has(label)) this.problem(`${this.section} block repeats ${label}`);
    this.block.fields.set(label, { value, line: this.lineNo });
    this.block.order.push(label);
  }

  /** "**`module` — summary**" starts a block. A Critical block is closed by its heading: two must not share one. */
  private blockHeading(line: string): void {
    this.finishBlock();
    if (this.section === 'Critical') {
      const first = this.criticalHeadings.get(line);
      if (first !== undefined) this.problem(`Critical heading is already used by the block at line ${first}`);
      else this.criticalHeadings.set(line, this.lineNo);
    }
    this.block = { line: this.lineNo, fields: new Map(), order: [] };
    this.entries++;
  }

  /** A block is checked whole, once its last field is read. */
  private finishBlock(): void {
    const b = this.block;
    if (!b) return;
    this.block = null;
    if (this.section === 'Bug') this.bugBlock(b);
    else this.criticalBlock(b);
  }

  /** A Bug block carries Given, When, Then, Actual, Test and Fix in that order, then a Status once closed. */
  private bugBlock(b: Block): void {
    for (const label of ['Given', 'When', 'Then', 'Actual', 'Test', 'Fix']) this.requireField(b, label);
    const status = valueOf(b, 'Status');
    if (b.fields.has('Test') && !this.takeTestRef(valueOf(b, 'Test'), b.fields.get('Test')!.line, status === '')) {
      this.problem(`Bug block beginning at line ${b.line} has Test '${valueOf(b, 'Test')}'; `
        + 'expected `TestClass#method`, disabled');
    }
    if (b.fields.has('Fix') && !FIX_TARGET.test(valueOf(b, 'Fix'))) {
      this.problem(`Bug block beginning at line ${b.line} has no \`target\` after Fix`);
    }
    if (status === '') this.open.bug++;
    else if (!isClosedStatus(status, BLOCK_CLOSINGS)) this.problem(`Bug block has invalid Status '${status}'`);
    this.checkOrder(b, 'Bug', 'Given|When|Then|Actual|Test|Fix');
  }

  /** A Critical block names its kind. Only a bug carries a Test. Its fields come in order, then a Status. */
  private criticalBlock(b: Block): void {
    for (const label of ['Kind', 'Measured', 'Grows because', 'Breaks as', 'Fix']) this.requireField(b, label);
    const status = valueOf(b, 'Status');
    const kind = valueOf(b, 'Kind');
    if (kind !== 'bug' && kind !== 'deferred change' && kind !== 'refactoring candidate') {
      this.problem(`Critical block has invalid Kind '${kind}'`);
    }
    if (kind === 'bug') {
      this.requireField(b, 'Test');
      if (b.fields.has('Test') && !this.takeTestRef(valueOf(b, 'Test'), b.fields.get('Test')!.line, status === '')) {
        this.problem(`Critical bug block beginning at line ${b.line} has Test '${valueOf(b, 'Test')}'; `
          + 'expected `TestClass#method`, disabled');
      }
    } else if (b.fields.has('Test')) {
      this.problem(`Critical ${kind} block beginning at line ${b.line} must not have a Test field`);
    }
    if (b.fields.has('Fix') && !FIX_TARGET.test(valueOf(b, 'Fix'))) {
      this.problem(`Critical block beginning at line ${b.line} has no \`target\` after Fix`);
    }
    if (status === '') this.open.critical++;
    else if (!isClosedStatus(status, BLOCK_CLOSINGS)) this.problem(`Critical block has invalid Status '${status}'`);
    const test = kind === 'bug' ? '|Test' : '';
    this.checkOrder(b, 'Critical', `Kind|Measured|Grows because|Breaks as${test}|Fix`);
  }

  private requireField(b: Block, label: string): void {
    if (!b.fields.has(label)) this.problem(`${this.section} block beginning at line ${b.line} has no ${label} field`);
  }

  /** The block's fields are exactly `expected`, in order, with a Status after them or not. */
  private checkOrder(b: Block, kind: string, expected: string): void {
    const order = b.order.join('|');
    if (order !== expected && order !== expected + '|Status') {
      this.problem(`${kind} block beginning at line ${b.line} has fields out of order`);
    }
  }

  /**
   * "`TestClass#method`, disabled", named by one block only. An open block's test is kept to be looked up; a
   * closed one's class may be gone. False when the value has another shape.
   */
  private takeTestRef(value: string, line: number, open: boolean): boolean {
    const [, ref, rest] = TEST_FIELD.exec(value) ?? [];
    if (ref === undefined || rest !== ', disabled' || !TEST_REF.test(ref)) return false;
    const first = this.testLines.get(ref);
    if (first === undefined) this.testLines.set(ref, line);
    else this.problem(`Test reference '${ref}' is already used by the defect block at line ${first}`);
    if (open) this.openTests.push({ ref, line });
    return true;
  }

  /** In a table section: the header and the separator, each exactly as the section's table writes it, or a row. */
  private tableLine(table: TableSection, line: string): void {
    if (ANY_TABLE_HEADER.test(line)) {
      if (line !== table.header) this.problem(`section '${table.name}' has the wrong table header`);
      this.header = true;
    } else if (ANY_TABLE_SEPARATOR.test(line)) {
      if (line !== table.separator) this.problem(`section '${table.name}' has the wrong table separator`);
      this.separator = true;
    } else {
      this.row(table, line);
      this.entries++;
    }
  }

  /** A row fills every cell, names its module in backticks, and is numbered from 01 per prefix with no gaps. */
  private row(table: TableSection, line: string): void {
    const { name: section, prefix, width } = table;
    const cells = splitRow(line);
    const [id, status, module] = cells;
    if (cells.length !== width || id === undefined || status === undefined || module === undefined) {
      this.problem(`${section} row has ${cells.length} cells; expected ${width}`);
      return;
    }
    for (const c of cells) if (c === '') this.problem(`${section} row has an empty cell`);
    if (!/^`[^`]+`$/.test(module)) this.problem(`${section} row has module '${module}'; expected \`module\``);
    if (!new RegExp(`^${prefix}[0-9][0-9]+$`).test(id)) {
      this.problem(`${section} row has invalid ID '${id}'`);
    } else {
      const num = Number(id.slice(prefix.length));
      const want = this.nextId.get(prefix)!;
      if (num !== want) this.problem(`${id} is out of sequence; expected ${prefix}${pad2(want)}`);
      this.nextId.set(prefix, num + 1);
    }
    if (status !== 'open' && !isClosedStatus(status, ROW_CLOSINGS)) this.problem(`${id} has invalid Status '${status}'`);
    if (status === 'open') this.open[table.tally]++;
  }
}

/** A table row's cells, trimmed. An escaped pipe, "\|", stays inside its cell. */
export function splitRow(line: string): string[] {
  let s = trim(line);
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '|' && s[i - 1] !== '\\') {
      cells.push(trim(cell));
      cell = '';
    } else {
      cell += s[i];
    }
  }
  cells.push(trim(cell));
  return cells;
}

/** "**1 critical finding, 2 bugs open.**", or "**Nothing open.**". */
function openingCount(open: OpenCounts): string {
  const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  if (open.critical) parts.push(count(open.critical, 'critical finding', 'critical findings'));
  if (open.bug) parts.push(count(open.bug, 'bug', 'bugs'));
  if (open.refactoring) parts.push(count(open.refactoring, 'refactoring candidate', 'refactoring candidates'));
  if (open.deferred) parts.push(count(open.deferred, 'deferred change', 'deferred changes'));
  if (open.performance) parts.push(count(open.performance, 'performance finding', 'performance findings'));
  return parts.length ? `**${parts.join(', ')} open.**` : '**Nothing open.**';
}
