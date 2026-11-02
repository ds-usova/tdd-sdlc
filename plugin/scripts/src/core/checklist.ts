// Reads a checklist work file and the log beside it.
//
// A step is "- [ ] <ID> · <kind> · <text>" at the left margin. Its block runs to the last line indented
// under it. A labelled line under it - "  - files:", "  - needs: WK01" - is a field. A field whose value is
// a list of bullets under it ("files:", "test-files:") collects them as items. Either file may hold open
// questions, each owing an answer.
//
// Steps are read from the work file only. The log's records - run-log entries and attempts - are read from the
// log only, by checklist-log.ts.
//
// The parser is shared by every checklist format. What differs - the kinds, which fields each kind takes and
// owes, extra checks - comes from a FormatSpec.

import type { Attempt, LogContext, LogEntry, LogRules, Place } from './checklist-log.ts';
import { LogRecords, checkAttempts, isRecordHeader } from './checklist-log.ts';
import { FIELD, labelled, secondPart } from './checklist-line.ts';
import { Fences } from './fences.ts';
import { own } from './lookup.ts';
import { baseName } from './paths.ts';
import { DASH, SEP, isPlaceholder, pad2, trim, withArticle } from './text.ts';

export { entryOrderProblem, isRunLogHeading } from './checklist-log.ts';

export interface Field {
  name: string;
  value: string;
  line: number;
  /** The bullets under a label whose value is a list, without their "- ". */
  items: string[];
}

export interface Step {
  id: string;
  kind: string;
  ticked: boolean;
  /** Its line says "abandoned —". */
  abandoned: boolean;
  /** Its line says "kept back —". */
  keptBack: boolean;
  /** First and last line of the step's block, 1-based. */
  start: number;
  end: number;
  fields: Field[];
}

/**
 * Every item header among the lines, indented or not: "- [ ] RU01 · <title>" gives RU01 and its title. A line
 * keeps any carriage return it has; strip them first.
 */
export function itemHeaders(lines: string[]): { id: string; title: string }[] {
  return lines.flatMap((l) => {
    const [, id, title] = /^[ \t]*- \[[ xX]\] ([A-Z]+[0-9]+) · (.*)$/.exec(l) ?? [];
    return id !== undefined && title !== undefined ? [{ id, title }] : [];
  });
}

/** A heading the work file must not hold, because the log owns what goes under it. */
interface LogHeading {
  pattern: RegExp;
  /** How the message names it: "'## Kept back'". */
  name: string;
  /** What the log owns: "the run log". */
  owns: string;
}

/** Reports a problem at the line being read. */
type Report = (text: string) => void;

export interface FormatSpec extends LogRules {
  /** The pattern every step ID starts with, e.g. "WK". */
  idPrefix: string;
  kinds: string[];
  /** Every field a step may carry, and the kinds that take it. "*" means every kind. */
  takes: Record<string, string[] | '*'>;
  /** The fields each kind cannot be written without. */
  requires: Record<string, string[]>;
  /** Fields whose value is a list of bullets under the label. */
  listsBelow: string[];
  /** Fields whose step IDs must name a step this file defines. */
  referenceFields: string[];
  /** A value the author left unfilled. Defaults to text.ts's isPlaceholder. */
  placeholder?(value: string): boolean;
  /** Headings beyond Run Log and Attempts that the work file must not hold. */
  logHeadings?: LogHeading[];
  /** Checks one field beyond what takes, requires and placeholders cover. */
  checkField?(step: Step, field: Field, report: Report): void;
  /** Checks one step once the file is read, after its required fields. */
  checkStep?(step: Step, report: Report): void;
  /**
   * Checks across steps once the file is read. `report` takes the line in the work file. `hadDuplicate` says
   * a step ID was written twice, so the second one is missing from `steps`.
   */
  checkSteps?(steps: Step[], report: (line: number, text: string) => void, hadDuplicate: boolean): void;
  /** Checks one run-log entry once both files are read. */
  checkEntry?(entry: LogEntry, report: Report): void;
  /** Problems about the work file as a whole, reported last and without a line. */
  checkFile?(steps: Step[], workFile: string): string[];
}

export interface Parsed {
  steps: Step[];
  byId: Map<string, Step>;
  /** Problems in the order they were found, each "<file>:<line>: <text>". */
  problems: string[];
  /** Where an unclosed fence opened, if one did. Everything below it went unread. */
  unclosedFence: string | null;
  entries: LogEntry[];
  /** The highest run-log number in the log, 0 when there is none. */
  lastEntry: number;
  /** The log's attempts in order. Empty for a format that keeps none. */
  attempts: Attempt[];
}

interface Source {
  name: string;
  lines: string[];
}

const CHECKBOX = /^-[ \t]+\[[ xX]\][ \t]+/;
const BULLET = /^[ \t]+-[ \t]+[^ \t]/;

/** Reads the work file and, where it exists, its log. Lines must already be free of carriage returns. */
export function parseChecklist(spec: FormatSpec, work: Source, log: Source | null): Parsed {
  const reader = new ChecklistReader(spec, work.name);
  reader.read(work, true);
  if (log) reader.read(log, false);
  return reader.finish();
}

/** The ID prefixes every log defines: run-log entries, attempts and caveats. */
export const LOG_PREFIXES = ['RL', 'AT', 'CV'] as const;

const QUESTION = /^[ \t]*-[ \t]+\*\*OQ[0-9]+/;
const ANSWER = /^[ \t]*-[ \t]+(A:|\*\*A:\*\*)/;

// A step in another file is named with that file: "shared/steps.md · WK01". Three readings of it follow, each as
// its caller had it; they differ at the edges.

/** ".md", anything up to a space, then the separator. */
const MD_THEN_SEP = `\\.md[^ ]* *${SEP}`;
const CROSS_FILE_STEP = new RegExp(`[^ ,;]*${MD_THEN_SEP} *[A-Za-z]+[0-9]+`, 'g');
/** Stricter about the path: it holds no backtick and ends at ".md", a closing backtick allowed. */
const CROSS_FILE_PATH = new RegExp(`[^ ,;\`]*\\.md\`? *${SEP} *[A-Za-z]+[0-9]+`, 'g');

/** The IDs `id`, a global pattern, finds in a value once every "<path>.md · <ID>" is taken out. */
export function localRefs(value: string, id: RegExp): string[] {
  return [...value.replace(CROSS_FILE_STEP, '').matchAll(id)].map((m) => m[0]);
}

/** Whether a value has a "<path>.md ·", an ID after it or not. */
export function namesAnotherFile(value: string): boolean {
  return new RegExp(MD_THEN_SEP).test(value);
}

/** The path of each "<path>.md · <ID>" as CROSS_FILE_PATH reads it. */
export function crossFilePaths(value: string): string[] {
  return [...value.matchAll(CROSS_FILE_PATH)].map((m) => m[0].replace(new RegExp(`\`? *${SEP}.*`), ''));
}

/** Where the reader is in one file. Built fresh for each file: nothing of the work file's carries into the log. */
class Cursor implements Place {
  readonly file: string;
  readonly inWork: boolean;
  lineNo = 0;
  step: Step | null = null;
  /** A list label such as "files:" with no value: its bullets follow. One that never gets one lists nothing. */
  list: { step: Step; field: Field; gotBullet: boolean } | null = null;
  readonly fences = new Fences();
  /** The open fence is indented under the step above it, so its lines are the step's. */
  fenceInStep = false;
  readonly questions: OpenQuestions;
  readonly records: LogRecords;
  private readonly problems: string[];

  constructor(file: string, inWork: boolean, problems: string[], log: LogContext) {
    this.file = file;
    this.inWork = inWork;
    this.problems = problems;
    this.questions = new OpenQuestions((text, line) => this.report(text, line));
    this.records = new LogRecords(log, this);
  }

  report(text: string, line = this.lineNo): void {
    this.problems.push(`${this.file}:${line}: ${text}`);
  }
}

/** "- **OQ01:** …" under an Open Questions heading owes an answer below it: "- A: <answer>". */
class OpenQuestions {
  private readonly report: (text: string, line: number) => void;
  private inSection = false;
  /** Outlives a heading: an answer in a later Open Questions section still answers it. */
  private open: { id: string; line: number } | null = null;

  constructor(report: (text: string, line: number) => void) {
    this.report = report;
  }

  heading(text: string): void {
    this.inSection = /^#+[ \t]+[Oo]pen [Qq]uestions?/.test(text);
  }

  line(text: string, lineNo: number): void {
    if (!this.inSection) return;
    if (QUESTION.test(text)) {
      this.unanswered();
      this.open = { id: /OQ[0-9]+/.exec(text)![0], line: lineNo };
    } else if (ANSWER.test(text)) {
      const answer = text.slice(text.indexOf(':') + 1).replace(/^\*\*/, '');
      if (trim(answer) !== '') this.open = null;
    }
  }

  /** Reports the question still open: at the next question and at the end of the file. */
  unanswered(): void {
    if (this.open) this.report(`${this.open.id} has no answer`, this.open.line);
    this.open = null;
  }
}

/** Reads the work file, then its log, line by line, into one Parsed. */
class ChecklistReader {
  readonly parsed: Parsed = {
    steps: [], byId: new Map(), problems: [], unclosedFence: null, entries: [], lastEntry: 0, attempts: [],
  };
  private readonly spec: FormatSpec;
  private readonly workFile: string;
  private readonly placeholder: (value: string) => boolean;
  private readonly log: LogContext;
  /** Step IDs a reference field names, checked once every step is known. */
  private readonly referenced: { from: string; id: string; line: number }[] = [];
  /** A step ID was written twice, so the second one is missing from the steps. */
  private hadDuplicate = false;
  /** Set by read. */
  private at!: Cursor;

  constructor(spec: FormatSpec, workFile: string) {
    this.spec = spec;
    this.workFile = workFile;
    this.placeholder = spec.placeholder ?? isPlaceholder;
    this.log = { rules: spec, out: this.parsed, placeholder: this.placeholder, workFile };
  }

  read(source: Source, inWork: boolean): void {
    const at = new Cursor(source.name, inWork, this.parsed.problems, this.log);
    this.at = at;
    source.lines.forEach((text, i) => {
      at.lineNo = i + 1;
      this.line(text);
    });
    this.closeStep();
    // Everything under a fence that never closed went unread.
    const open = at.fences.unclosedAt;
    if (open !== null) {
      const where = `${at.file}:${open}`;
      this.parsed.problems.push(`${where}: a fenced block opened here never closes`);
      this.parsed.unclosedFence ??= where;
    }
    at.questions.unanswered();
  }

  /** The checks that need every step known: owed fields, references, attempts, entries, the file as a whole. */
  finish(): Parsed {
    const { steps, byId, problems, entries, attempts } = this.parsed;
    const spec = this.spec;
    const atWork = (line: number, text: string) => problems.push(`${this.workFile}:${line}: ${text}`);
    for (const step of steps) {
      const owed = own(spec.requires, step.kind);
      // A step whose kind is unknown was reported at its header.
      if (!owed) continue;
      for (const name of owed) {
        if (!field(step, name)) atWork(step.start, `${step.id} is ${withArticle(step.kind)} step and owes "${name}:"`);
      }
      spec.checkStep?.(step, (text) => atWork(step.start, text));
    }
    spec.checkSteps?.(steps, atWork, this.hadDuplicate);
    for (const r of this.referenced) {
      if (!byId.has(r.id)) atWork(r.line, `${r.from} names ${r.id}, which no step defines`);
    }
    if (spec.attempts) checkAttempts(spec.attempts, attempts, byId, problems);
    for (const e of entries) {
      if (e.step && !byId.has(e.step)) {
        problems.push(`${e.where}: RL${pad2(e.number)} names ${e.step}, which no step defines`);
      }
      spec.checkEntry?.(e, (text) => problems.push(`${e.where}: ${text}`));
    }
    problems.push(...spec.checkFile?.(steps, this.workFile) ?? []);
    return this.parsed;
  }

  /** One line, handed to the first reader whose kind of line it is. */
  private line(text: string): void {
    const at = this.at;
    if (this.fenced(text)) return;
    at.records.line(text);
    if (text.startsWith('#')) this.heading(text);
    else if (isRecordHeader(text)) {
      this.closeStep();
      at.records.header(text);
    }
    // A checkbox in the log is a record, not work.
    else if (CHECKBOX.test(text)) { if (at.inWork) this.step(text); }
    else if (at.records.label(text)) return;
    else if (at.step && FIELD.test(text)) this.field(at.step, text);
    else if (!this.stepBody(text)) at.questions.line(text, at.lineNo);
  }

  /**
   * True when the line opens, closes or sits in a fenced block. A block holds an example or pasted output: its
   * bullets are not steps. It belongs to the step above it only when indented under it.
   */
  private fenced(text: string): boolean {
    const at = this.at;
    const kind = at.fences.read(text, at.lineNo);
    if (kind === null) return false;
    if (kind === 'open') at.fenceInStep = at.step !== null && /^[ \t]/.test(text);
    if (at.fenceInStep && at.step) at.step.end = at.lineNo;
    at.records.fenceLine(kind, text);
    return true;
  }

  /** A heading ends the step and starts a section. The work file must not hold a section the log owns. */
  private heading(text: string): void {
    const at = this.at;
    this.closeStep();
    at.questions.heading(text);
    at.records.heading(text);
    if (!at.inWork) return;
    const base = baseName(at.file);
    for (const h of this.spec.logHeadings ?? []) {
      if (h.pattern.test(text)) at.report(`${h.name} sits in the ${base} - the log beside it owns ${h.owns}`);
    }
  }

  /** "- [ ] <ID> · <kind> · …" starts a step. Its ID is new and its kind is one the format knows. */
  private step(text: string): void {
    const at = this.at;
    this.closeStep();
    const line = text.replace(CHECKBOX, '');
    const id = /^[A-Za-z]+[0-9]+/.exec(line)?.[0];
    if (!id) {
      at.report('a step with no ID');
      return;
    }
    const first = this.parsed.byId.get(id);
    if (first) {
      at.report(`duplicate ID ${id} (first at line ${first.start})`);
      this.hadDuplicate = true;
      return;
    }
    const kind = secondPart(line);
    if (!this.spec.kinds.includes(kind)) at.report(`${id} has no recognized kind (got "${kind}")`);
    const step: Step = {
      id, kind, start: at.lineNo, end: at.lineNo, fields: [],
      ticked: /\[[xX]\]/.test(text),
      abandoned: line.includes(`abandoned ${DASH}`),
      keptBack: line.includes(`kept back ${DASH}`),
    };
    this.parsed.steps.push(step);
    this.parsed.byId.set(id, step);
    at.step = step;
  }

  /** "  - files: …" under a step: a field its kind takes, filled, or a list label whose bullets follow. */
  private field(step: Step, text: string): void {
    const at = this.at;
    this.endList();
    step.end = at.lineNo;
    const { name, value } = labelled(text);
    const field: Field = { name, value, line: at.lineNo, items: [] };
    const allowed = own(this.spec.takes, name);
    if (allowed === undefined) {
      at.report(`${step.id} carries an unknown line "${name}:"`);
      return;
    }
    step.fields.push(field);
    // A step whose kind is unknown was reported at its header; judging its lines would bury that.
    if (allowed !== '*' && own(this.spec.requires, step.kind) && !allowed.includes(step.kind)) {
      at.report(`${step.id} is ${withArticle(step.kind)} step and cannot carry "${name}:"`);
    }
    if (value === '' && this.spec.listsBelow.includes(name)) at.list = { step, field, gotBullet: false };
    else if (this.placeholder(value)) at.report(`${step.id}'s "${name}:" is empty or still a placeholder`);
    this.spec.checkField?.(step, field, (problem) => at.report(problem));
    if (this.spec.referenceFields.includes(name)) this.noteReferences(step, field);
  }

  /** The step IDs a reference field names. A step in another file is written with it, "shared/steps.md · WK01". */
  private noteReferences(step: Step, field: Field): void {
    for (const id of localRefs(field.value, new RegExp(`${this.spec.idPrefix}[0-9]+`, 'g'))) {
      this.referenced.push({ from: step.id, id, line: this.at.lineNo });
    }
  }

  /**
   * A line under the step: a bullet of a list field, or any indented line, extends it. True when it did. An
   * unindented line ends the step: a note after the last step must not reach a step agent as part of it.
   */
  private stepBody(text: string): boolean {
    const at = this.at;
    if (at.list && BULLET.test(text)) {
      at.list.field.items.push(trim(text).replace(/^-[ \t]+/, ''));
      at.list.gotBullet = true;
    }
    if (at.step && /^[ \t]+[^ \t]/.test(text)) {
      at.step.end = at.lineNo;
      return true;
    }
    if (at.step && /^[^ \t]/.test(text)) this.closeStep();
    return false;
  }

  /** Ends the step. A list label still waiting for a bullet lists nothing. */
  private closeStep(): void {
    this.endList();
    this.at.step = null;
  }

  private endList(): void {
    const at = this.at;
    const list = at.list;
    if (list && !list.gotBullet) at.report(`${list.step.id}'s "${list.field.name}:" lists nothing`, list.field.line);
    at.list = null;
  }
}

export function field(step: Step, name: string): Field | undefined {
  return step.fields.find((f) => f.name === name);
}
