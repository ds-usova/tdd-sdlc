// A checklist log's records: "- **RL03 (WK02):** …" entries under "## Run Log" and, for a format that keeps
// attempts, "- **AT01** · <phase> · …" attempts under "## Attempts", each with the labelled lines under it.
// The work file must hold neither; there they are only reported.

import type { FenceLine } from './fences.ts';
import { fenceMarker } from './fences.ts';
import { FIELD, labelled, secondPart } from './checklist-line.ts';
import { baseName } from './paths.ts';
import { pad2, trim } from './text.ts';

export interface LogEntry {
  number: number;
  /** The step the entry names, or null when it names none. */
  step: string | null;
  where: string;
  /** What follows "):**" on the entry's line. */
  note: string;
  /** The labelled lines under the entry: "Kept because", "Resolved". */
  labels: string[];
}

/** "- **AT01** · UP03 · what was tried", and the labelled lines under it. */
export interface Attempt {
  id: string;
  /** The step it was filed under, or a word such as "diagnosis"; empty when it names none. */
  phase: string;
  where: string;
  line: number;
  labels: string[];
  /** Whether a fenced block with something in it follows "evidence:". */
  evidence: boolean;
}

/** How a format's attempts are filed. Without one, the format keeps no attempts. */
export interface AttemptSpec {
  /** Said after "names no phase - ". */
  noPhase: string;
  /** Phases that name no step and are fine as they are. */
  freePhases: string[];
  /** Said after "is filed under <phase>, " when the phase is no step. */
  unknownPhase: string;
}

/** What a format says about its log. */
export interface LogRules {
  /** Present when the log keeps attempts. */
  attempts?: AttemptSpec;
  /** The labelled lines a run-log entry may carry. Without it, lines under an entry are not read. */
  entryLabels?: string[];
  /** Entry labels that may stay empty: "Resolved:" is filled only once the entry is. */
  entryMayBeEmpty?: string[];
  /** Finds what a run-log entry is about. Defaults to a step ID in parentheses. */
  entrySubject?: RegExp;
  /** Whether a subject the entry names has to be a step. Defaults to always. */
  isStepSubject?(subject: string, workFile: string): boolean;
}

/** What the records of every file are read against, and where they go. */
export interface LogContext {
  rules: LogRules;
  /** The part of Parsed the log fills. */
  out: { entries: LogEntry[]; lastEntry: number; attempts: Attempt[] };
  placeholder(value: string): boolean;
  workFile: string;
}

/** The file and line being read, and how a problem there is reported. */
export interface Place {
  readonly file: string;
  readonly inWork: boolean;
  readonly lineNo: number;
  /** At the line being read, or at the line given. */
  report(text: string, line?: number): void;
}

/**
 * The heading of the run log in every format: exactly "## Run Log", spaces or tabs after it allowed. "## Run Logs" and
 * "## Run Log Notes" are other sections. The line comes without its CR.
 */
export function isRunLogHeading(text: string): boolean {
  return /^## Run Log[ \t]*$/.test(text);
}

/**
 * A run-log entry in the log sits under '## Run Log' and is numbered above the entry before it: appended, never
 * inserted. The problem with it, or null.
 */
export function entryOrderProblem(label: string, number: number, inRunLog: boolean, lastEntry: number): string | null {
  if (!inRunLog) return `${label} sits outside '## Run Log'`;
  if (number <= lastEntry) return `${label} is not above the entry before it - append, never insert`;
  return null;
}

const ENTRY = /^-[ \t]+\*\*RL([0-9]+)/;
const ATTEMPT = /^[ \t]*-[ \t]+\*\*(AT[0-9]+)\*\*/;
const ENTRY_LABEL = /^[ \t]+-[ \t]+[A-Za-z][A-Za-z ]*:/;
/** An attempt owes all four: why it looked right, what happened, the output, and what it rules out. */
const ATTEMPT_LABELS = ['why', 'result', 'evidence', 'ruled-out'];

/** The line starts a run-log entry or an attempt. */
export function isRecordHeader(text: string): boolean {
  return ENTRY.test(text) || ATTEMPT.test(text);
}

/** Reads the entries and attempts of one file. Built fresh for each file. */
export class LogRecords {
  private readonly log: LogContext;
  private readonly at: Place;
  private inRunLog = false;
  private inAttempts = false;
  /** The entry or the attempt whose labelled lines follow. A heading or the next header ends it. */
  private entry: LogEntry | null = null;
  private attempt: Attempt | null = null;
  /** An attempt whose "evidence:" waits for the fenced block right under it. */
  private awaitingEvidence: Attempt | null = null;

  constructor(log: LogContext, at: Place) {
    this.log = log;
    this.at = at;
  }

  /** "evidence:" is answered by the block right under it; anything else written first ends the wait. */
  line(text: string): void {
    if (this.awaitingEvidence && /[^ \t]/.test(text)) this.awaitingEvidence = null;
  }

  fenceLine(kind: FenceLine, text: string): void {
    if (kind === 'close') this.awaitingEvidence = null;
    else if (kind === 'inside' && this.awaitingEvidence && !fenceMarker(text) && trim(text) !== '') {
      this.awaitingEvidence.evidence = true;
    }
  }

  /** A heading ends the record and starts a section. The work file must not hold the log's two. */
  heading(text: string): void {
    this.entry = this.attempt = null;
    this.inRunLog = isRunLogHeading(text);
    this.inAttempts = /^#+[ \t]+[Aa]ttempts?/.test(text);
    if (!this.at.inWork) return;
    const base = baseName(this.at.file);
    if (this.inRunLog) this.at.report(`'## Run Log' sits in the ${base} - the log beside it owns the run log`);
    if (this.inAttempts) this.at.report(`'## Attempts' sits in the ${base} - the log beside it owns the attempts`);
  }

  /** A line isRecordHeader accepts. It ends the record before it. */
  header(text: string): void {
    this.entry = this.attempt = null;
    if (ENTRY.test(text)) this.runLogEntry(text);
    else this.attemptHeader(text);
  }

  /** True when the line is a labelled line of the entry or attempt being read, and was read as one. */
  label(text: string): boolean {
    const labels = this.log.rules.entryLabels;
    if (this.entry && labels && ENTRY_LABEL.test(text)) this.entryLabel(this.entry, labels, text);
    else if (this.attempt && FIELD.test(text)) this.attemptLabel(this.attempt, text);
    else return false;
    return true;
  }

  /** "- **RL03 (WK02):** …" belongs to the log and is numbered once and ascending: appended, never inserted. */
  private runLogEntry(text: string): void {
    const { rules, out, workFile } = this.log;
    const at = this.at;
    const number = Number(ENTRY.exec(text)![1]);
    const label = `RL${pad2(number)}`;
    if (at.inWork) {
      at.report(`${label} sits in the ${baseName(at.file)} - the log beside it owns the run log`);
      return;
    }
    const order = entryOrderProblem(label, number, this.inRunLog, out.lastEntry);
    if (order) at.report(order);
    out.lastEntry = Math.max(out.lastEntry, number);
    const subject = (rules.entrySubject ?? /\(([A-Za-z]+[0-9]+)\)/).exec(text)?.[1] ?? null;
    if (subject === null) at.report(`${label} names no step - write it as **${label} (<step ID>):**`);
    const isStep = subject !== null && (rules.isStepSubject?.(subject, workFile) ?? true);
    const colon = text.indexOf(':**');
    this.entry = {
      number, step: isStep ? subject : null, where: `${at.file}:${at.lineNo}`,
      note: colon >= 0 ? trim(text.slice(colon + 3)) : '', labels: [],
    };
    out.entries.push(this.entry);
  }

  /** "- **AT01** · UP03 · …" belongs to the log, under its "## Attempts", once per ID, and names a phase. */
  private attemptHeader(text: string): void {
    const at = this.at;
    const id = ATTEMPT.exec(text)?.[1];
    if (id === undefined) return;
    if (at.inWork) {
      at.report(`${id} sits in the ${baseName(at.file)} - the log beside it owns the attempts`);
      return;
    }
    const spec = this.log.rules.attempts;
    if (!spec) return;
    if (!this.inAttempts) {
      at.report(`${id} is written outside an "Attempts" section, where nothing reads it`);
      return;
    }
    const first = this.log.out.attempts.find((a) => a.id === id);
    if (first) {
      at.report(`duplicate attempt ${id} (first at line ${first.line})`);
      return;
    }
    const phase = secondPart(text);
    if (phase === '') at.report(`${id} names no phase - ${spec.noPhase}`);
    this.attempt = { id, phase, where: `${at.file}:${at.lineNo}`, line: at.lineNo, labels: [], evidence: false };
    this.log.out.attempts.push(this.attempt);
  }

  /** "  - Kept because: AT01" under an entry: a label the format lists, filled unless it may stay empty. */
  private entryLabel(entry: LogEntry, labels: string[], text: string): void {
    const { name, value } = labelled(text);
    const label = `RL${pad2(entry.number)}`;
    if (!labels.includes(name)) {
      this.at.report(`${label} carries an unknown line "${name}:"`);
      return;
    }
    entry.labels.push(name);
    if (!(this.log.rules.entryMayBeEmpty ?? []).includes(name) && this.log.placeholder(value)) {
      this.at.report(`${label}'s "${name}:" is empty or still a placeholder`);
    }
  }

  /** "  - why: …" under an attempt: one of its four lines, filled. "evidence:" is filled by the block under it. */
  private attemptLabel(attempt: Attempt, text: string): void {
    const { name, value } = labelled(text);
    if (!ATTEMPT_LABELS.includes(name)) {
      this.at.report(`${attempt.id} carries an unknown line "${name}:"`);
      return;
    }
    attempt.labels.push(name);
    if (name === 'evidence') this.awaitingEvidence = attempt;
    else if (this.log.placeholder(value)) this.at.report(`${attempt.id}'s "${name}:" is empty or still a placeholder`);
  }
}

/** Each attempt owes its four lines, output under "evidence:", and a phase that is a step or a free word. */
export function checkAttempts(
  spec: AttemptSpec, attempts: Attempt[], steps: ReadonlyMap<string, unknown>, problems: string[],
): void {
  for (const a of attempts) {
    for (const name of ATTEMPT_LABELS) {
      if (!a.labels.includes(name)) problems.push(`${a.where}: ${a.id} owes "${name}:"`);
    }
    if (a.labels.includes('evidence') && !a.evidence) {
      problems.push(`${a.where}: ${a.id}'s "evidence:" has no fenced output under it`);
    }
    if (a.phase !== '' && !spec.freePhases.includes(a.phase) && !steps.has(a.phase)) {
      problems.push(`${a.where}: ${a.id} is filed under ${a.phase}, ${spec.unknownPhase}`);
    }
  }
}
