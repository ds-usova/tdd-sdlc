// Reads a plan and the plan log beside it.
//
// An item is "- [ ] <ID> · <text>" at the left margin. Its block runs to the next item or heading, blank lines and
// unindented prose included, so a wrapped header and its scenario bullets stay attached. Only the header is searched
// for "after:": a scenario that mentions another item's ID is not a dependency.
//
// Items are read from the plan only. Review findings and run-log entries are read from the log only. A finding or
// an entry in the plan is noted where it sits, never read.
//
// The reader judges nothing: it records what it meets, headings and line numbers included. plan-checks.ts and
// plan-shape.ts say what is wrong. plan-report.ts answers status and next.

import { isRunLogHeading } from '../core/checklist.ts';
import { Fences } from '../core/fences.ts';
import { DASH, SEP, isFiller, trim } from '../core/text.ts';

interface Source {
  name: string;
  /** Lines without their line ends or carriage returns. */
  lines: string[];
}

export interface Item {
  id: string;
  done: boolean;
  /** The "### " heading above it, and the "#### " heading. Empty when there is none. */
  group: string;
  section: string;
  /** First and last line of the item's block, 1-based. */
  start: number;
  end: number;
  /** The text after "<ID> ·", wrapped lines joined with a space. */
  header: string;
  /** The IDs its "after:" names. */
  deps: string[];
  /** Its "covers:" and "mocks:" up to the next "·", spaced or not; null when the header has none. */
  covers: string | null;
  mocks: string | null;
  /** Some "covers:" is followed by a backticked name. */
  coversCode: boolean;
  /** The first backticked name: the target class, or a system step's test class. */
  target: string;
  /** The first "test: `X`" as written, spaces included: red and green steps pair on it. */
  testField: string;
  /** The class `acceptance` looks for: the last "test: `X`" before a tab, else a backticked name the header starts with. */
  testClass: string;
  /** The scenario IDs its first "scenarios:" names, up to the next " · " or a tab. */
  scenarios: string[];
  /** Some "scenarios:" is followed by a scenario ID. */
  namesScenario: boolean;
  /** "· rerun": a performance step that reruns the test in the tree. */
  rerun: boolean;
  /** The backticked name right after "<ID> · " on the item's first line: the class `tick` checks for a stub. */
  stubTarget: string;
  /** Its first line says "abandoned —", or "kept back —". */
  abandoned: boolean;
  keptBack: boolean;
}

/** "- **RF01:** …" in the log's Review Findings, and the labelled lines under it. */
export interface Finding {
  id: string;
  line: number;
  resolution: string;
  action: string;
  escalated: string;
}

/** A scenario or threshold line left unfilled; `field` is "then" in "then: —". */
export interface Placeholder {
  id: string;
  field: string;
  line: number;
}

/** A line of the plan or of its log. The plan is read first, so reading order is the plan's lines, then the log's. */
export interface Place {
  file: string;
  inPlan: boolean;
  line: number;
}

/** A heading outside any fenced block, as written. */
export interface Heading extends Place {
  text: string;
}

/** "- **RF01:** …" or "- **RL03 …" written in the plan, where the log owns it. */
export interface LogRecordInPlan extends Place {
  kind: 'finding' | 'entry';
  /** "RF01", "RL03". */
  id: string;
  /** It sits under the plan's own '## Review Findings' heading. */
  underFindings: boolean;
}

/** "- **RL03 (GU07):** …" in the log, anywhere in it. */
export interface Entry extends Place {
  number: number;
  /** Whether it sits under '## Run Log'. */
  inRunLog: boolean;
  /** The highest entry number read before it; 0 for the first. */
  highestBefore: number;
  /** The item ID in its parentheses; null when it names none. */
  item: string | null;
}

export interface Plan {
  /** Items in plan order. An ID written twice is listed twice, both times as its last definition. */
  items: Item[];
  byId: Map<string, Item>;
  /** Each ID written again: the line of the definition it replaces, and its own. */
  duplicates: { id: string; first: number; again: number }[];
  /** Each checkbox with no ID, the whole line. */
  unidentified: { line: number; text: string }[];
  placeholders: Placeholder[];
  /** Both files' headings in reading order. */
  headings: Heading[];
  logRecordsInPlan: LogRecordInPlan[];
  entries: Entry[];
  /** The highest entry number in the log, 0 when it has none. */
  lastEntry: number;
  /** Where each fenced block that never closes opens. Nothing below it in that file was read. */
  unclosed: Place[];
  /** Items whose block carries a "threshold:" line. */
  thresholds: Set<string>;
  findings: Finding[];
  /** Each "`method(` an update: bullet names, once per item. */
  updates: { id: string; method: string; subject: boolean }[];
  /** The plan has an Affected Modules line, and a Spec line with a link, above its first "## " heading. */
  hasModules: boolean;
  hasSpec: boolean;
  /** Each "### " heading's position in reading order: the order the groups run in. */
  groupPos: Map<string, number>;
}

export const STEP_PREFIX = {
  stabilize: 'ST', redUnit: 'RU', redIntegration: 'RI', redSystem: 'RS',
  greenUnit: 'GU', greenIntegration: 'GI', greenSystem: 'GS', performance: 'PM', post: 'PI',
} as const;

const RED_TYPES: readonly string[] = [STEP_PREFIX.redUnit, STEP_PREFIX.redIntegration, STEP_PREFIX.redSystem];
const GREEN_TYPES: readonly string[] = [STEP_PREFIX.greenUnit, STEP_PREFIX.greenIntegration, STEP_PREFIX.greenSystem];

/** A step's type: the two letters its ID starts with, "RU" in RU03. */
export const stepType = (id: string): string => id.slice(0, 2);

/** True when the ID is its type and a number only: RU03, not RUX3. */
export const isPlainStepId = (id: string): boolean => /^[A-Za-z]{2}[0-9]+$/.test(id);

/** Red or green by the step's type; null for every other type. */
export function stepPhase(id: string): 'red' | 'green' | null {
  const type = stepType(id);
  if (RED_TYPES.includes(type)) return 'red';
  if (GREEN_TYPES.includes(type)) return 'green';
  return null;
}

/** The layer a red or green step tests, by its type; null for every other type. */
export function stepLayer(id: string): 'unit' | 'integration' | 'system' | null {
  if (stepPhase(id) === null) return null;
  const type = stepType(id);
  if (type === STEP_PREFIX.redUnit || type === STEP_PREFIX.greenUnit) return 'unit';
  if (type === STEP_PREFIX.redIntegration || type === STEP_PREFIX.greenIntegration) return 'integration';
  return 'system';
}

export const isPerformance = (id: string): boolean => id.startsWith(STEP_PREFIX.performance);

/** Every ID prefix a plan and its log define: the steps, the open questions, the review findings. */
export const ID_PREFIXES = [...Object.values(STEP_PREFIX), 'OQ', 'RF'];
/** The section each red and green step type belongs under. */
export const HOME = new Map<string, string>([
  [STEP_PREFIX.redUnit, 'TDD Unit Red Phase'],
  [STEP_PREFIX.redIntegration, 'TDD Integration Red Phase'],
  [STEP_PREFIX.redSystem, 'TDD System Test Red Phase'],
  [STEP_PREFIX.greenUnit, 'TDD Unit Green Phase'],
  [STEP_PREFIX.greenIntegration, 'TDD Integration Green Phase'],
  [STEP_PREFIX.greenSystem, 'TDD System Test Green Phase'],
]);

const ITEM = /^- \[[ xX]\] /;
const ITEM_LEAD = '- [ ] '.length;
const BOX_MARK = '- ['.length;
const BOLD_LEAD = '- **'.length;
const ID = /^[A-Za-z]+[0-9]+/;
/**
 * A scenario or threshold value the planner left unfilled: filler only. A leading "<" is text here, unlike
 * text.ts's isPlaceholder. These lines quote the spec, where "<Enter> is pressed" means what it says.
 */
function isUnfilledScenario(value: string): boolean {
  return isFiller(value);
}

function afterColon(line: string): string {
  const pos = line.indexOf(':');
  return pos < 0 ? '' : trim(line.slice(pos + 1));
}

function idsIn(text: string): string[] {
  return [...text.matchAll(/[A-Za-z]+[0-9]+/g)].map((m) => m[0]);
}

/** "AC01": a spec scenario's ID. */
export const SCENARIO_IDS = /AC[0-9]+/g;

/** The text after a header's first `name`, up to `cut` or the end; null when the header has no `name`. */
function headerField(header: string, name: string, cut: string): string | null {
  const at = header.indexOf(name);
  if (at < 0) return null;
  const tail = header.slice(at + name.length);
  const end = tail.indexOf(cut);
  return end < 0 ? tail : tail.slice(0, end);
}

/**
 * Reads the item's header into its fields. The rules differ at the edges, each kept as its caller had it: "after:"
 * and "scenarios:" end at " · ", "covers:" and "mocks:" at any "·"; only the scenarios and the test class stop at
 * a tab.
 */
function readHeader(item: Item): void {
  const h = item.header;
  const code = (name: string) => headerField(h, name, SEP)?.replace(/^[ ]+|[ ]+$/g, '') ?? null;
  item.deps = idsIn(headerField(h, 'after:', ` ${SEP} `) ?? '');
  item.covers = code('covers:');
  item.mocks = code('mocks:');
  item.coversCode = /covers:[ ]*`[^`]+`/.test(h);
  item.target = /`([^`]+)`/.exec(h)?.[1] ?? '';
  item.testField = /test:[ ]*`[^`]+`/.exec(h)?.[0] ?? '';
  item.rerun = new RegExp(`${SEP}[ ]*rerun([ ]|$)`).test(h);
  item.namesScenario = /scenarios:[ ]*AC[0-9]+/.test(h);
  const beforeTab = h.replace(/\t.*/s, '');
  item.scenarios = headerField(beforeTab, 'scenarios:', ` ${SEP} `)?.match(SCENARIO_IDS) ?? [];
  item.testClass = /.*test: `([^`]*)`/.exec(beforeTab)?.[1] || (/^`([^`]*)`/.exec(beforeTab)?.[1] ?? '');
}

export function parsePlan(planSource: Source, log: Source | null): Plan {
  const reader = new PlanReader();
  reader.read(planSource, true);
  if (log) reader.read(log, false);
  return reader.finish();
}

class PlanReader {
  readonly plan: Plan = {
    items: [], byId: new Map(), duplicates: [], unidentified: [], placeholders: [], headings: [],
    logRecordsInPlan: [], entries: [], lastEntry: 0, unclosed: [], thresholds: new Set(), findings: [], updates: [],
    hasModules: false, hasSpec: false, groupPos: new Map(),
  };
  private readonly order: string[] = [];
  private readonly seenUpdates = new Set<string>();
  /** Whether a "## " heading has been read: the plan's header lines are above it. */
  private seenTop = false;

  // Where the reader is in the file it reads.
  private file = '';
  private inPlan = true;
  private cur: Item | null = null;
  /** The item's header may still wrap onto this line. */
  private inHeader = false;
  /** An update: bullet may still wrap onto this line. */
  private inUpdate = false;
  private inFindings = false;
  private inRunLog = false;
  private finding: Finding | null = null;
  private group = '';
  private section = '';
  private fences = new Fences();
  /** The open fence is indented under the item above it, so its lines are the item's. */
  private fenceInStep = false;

  read(source: Source, inPlan: boolean): void {
    this.file = source.name;
    this.inPlan = inPlan;
    this.cur = null;
    this.inHeader = this.inUpdate = this.inFindings = this.inRunLog = false;
    this.finding = null;
    this.group = this.section = '';
    this.fences = new Fences();
    source.lines.forEach((text, i) => this.line(text, i + 1));
    const open = this.fences.unclosedAt;
    if (open !== null) this.plan.unclosed.push(this.at(open));
  }

  finish(): Plan {
    this.plan.items = this.order.map((id) => this.plan.byId.get(id)!);
    for (const item of this.plan.byId.values()) readHeader(item);
    return this.plan;
  }

  private at(line: number): Place {
    return { file: this.file, inPlan: this.inPlan, line };
  }

  private line(text: string, n: number): void {
    if (this.inPlan && !this.seenTop) this.headerLine(text);
    if (this.fenced(text, n)) return;
    if (/^#+ /.test(text)) {
      this.heading(text, n);
      return;
    }
    if (this.record(text, n)) return;
    if (ITEM.test(text)) {
      // A checkbox in the log is a record, not work.
      if (this.inPlan) this.item(text, n);
      return;
    }
    if (this.findingLabel(text)) return;
    if (this.cur) this.itemLine(this.cur, text, n);
  }

  /** The header lines above the plan's first section. */
  private headerLine(text: string): void {
    if (/^\*\*Affected Modules:\*\*[ ]*[^ ]/.test(text)) this.plan.hasModules = true;
    if (/^\*\*Spec:\*\*[ ]*\[[^\]]+\]\([^)]+\)/.test(text)) this.plan.hasSpec = true;
  }

  /**
   * True when the line opens, closes or sits in a fenced block. A plan quotes its own step format in fenced
   * examples: those bullets are illustrations, not work. A block belongs to the item above it only when indented
   * under it; an unindented one is the document's.
   */
  private fenced(text: string, n: number): boolean {
    const kind = this.fences.read(text, n);
    if (kind === null) return false;
    if (kind === 'open') this.fenceInStep = this.cur !== null && /^[ \t]/.test(text);
    if (this.fenceInStep && this.cur) this.cur.end = n;
    return true;
  }

  private heading(text: string, n: number): void {
    this.cur = null;
    this.inHeader = this.inUpdate = false;
    this.finding = null;
    this.inFindings = text === '## Review Findings';
    this.inRunLog = isRunLogHeading(text);
    this.plan.headings.push({ ...this.at(n), text });
    if (this.inPlan && text.startsWith('## ')) this.seenTop = true;
    if (text.startsWith('### ')) {
      this.group = text.slice('### '.length);
      this.section = '';
      // Headings outside the step map are numbered too, and never compared: no item sits under them.
      if (!this.plan.groupPos.has(this.group)) this.plan.groupPos.set(this.group, this.plan.groupPos.size + 1);
    } else if (text.startsWith('#### ')) {
      this.section = text.slice(5);
    }
  }

  /** A review finding or a run-log entry, in either file. True when the line was one. */
  private record(text: string, n: number): boolean {
    const isFinding = /^- \*\*RF[0-9]+:\*\*/.test(text);
    const isEntry = /^- \*\*RL[0-9]+/.test(text);
    // In the plan both are only noted: the log beside it owns them.
    if (this.inPlan && (isFinding || isEntry)) {
      this.plan.logRecordsInPlan.push({
        ...this.at(n),
        kind: isFinding ? 'finding' : 'entry',
        id: isFinding ? text.slice(BOLD_LEAD, text.indexOf(':')) : /RL[0-9]+/.exec(text)![0],
        underFindings: this.inFindings,
      });
      return true;
    }
    if (this.inFindings && isFinding) {
      this.finding = { id: /RF[0-9]+/.exec(text)![0], line: n, resolution: '', action: '', escalated: '' };
      this.plan.findings.push(this.finding);
      return true;
    }
    if (isEntry) {
      this.entry(text, n);
      return true;
    }
    return false;
  }

  /** An entry outside the Run Log still counts, so the next number never repeats it. */
  private entry(text: string, n: number): void {
    const number = Number(/RL([0-9]+)/.exec(text)![1]);
    this.plan.entries.push({
      ...this.at(n), number, inRunLog: this.inRunLog, highestBefore: this.plan.lastEntry,
      item: /\(([A-Za-z]+[0-9]+)\)/.exec(text)?.[1] ?? null,
    });
    this.plan.lastEntry = Math.max(this.plan.lastEntry, number);
  }

  /** A finding's Resolution, Action or Escalated line. True when the line was one. */
  private findingLabel(text: string): boolean {
    if (!this.inFindings || !this.finding) return false;
    const label = /^[ \t]*- (Resolution|Action|Escalated):/.exec(text)?.[1];
    if (label === 'Resolution') this.finding.resolution = afterColon(text);
    else if (label === 'Action') this.finding.action = afterColon(text);
    else if (label === 'Escalated') this.finding.escalated = afterColon(text);
    return label !== undefined;
  }

  /** "- [ ] <ID> · <header>". A second item with the same ID replaces the first; both are reported. */
  private item(text: string, n: number): void {
    this.cur = null;
    this.inHeader = this.inUpdate = false;
    const rest = text.slice(ITEM_LEAD);
    const id = ID.exec(rest)?.[0];
    if (!id) {
      this.plan.unidentified.push({ line: n, text });
      return;
    }
    const first = this.plan.byId.get(id);
    if (first) this.plan.duplicates.push({ id, first: first.start, again: n });
    const afterId = rest.slice(id.length);
    const item: Item = {
      id, done: text[BOX_MARK] !== ' ', group: this.group, section: this.section, start: n, end: n,
      header: afterId.replace(/^[ ]*·[ ]*/, ''), deps: [], covers: null, mocks: null, coversCode: false, target: '',
      testField: '', testClass: '', scenarios: [], namesScenario: false, rerun: false,
      stubTarget: new RegExp(`^ ${SEP} \`([^\`]*)\``).exec(afterId)?.[1] ?? '',
      abandoned: text.includes(`abandoned ${DASH}`), keptBack: text.includes(`kept back ${DASH}`),
    };
    this.plan.byId.set(id, item);
    this.order.push(id);
    this.cur = item;
    this.inHeader = true;
  }

  /** A line under an item: a wrapped header, a scenario, a threshold, an update: bullet, or anything else. */
  private itemLine(cur: Item, text: string, n: number): void {
    // A wrapped header line: indented, not a sub-bullet, not blank.
    if (this.inHeader && /^[ \t]+[^ \t-]/.test(text)) {
      cur.header += ' ' + text.replace(/^[ \t]+/, '');
      cur.end = n;
      return;
    }
    const wasUpdate = this.inUpdate;
    this.inHeader = this.inUpdate = false;
    // A scenario line, as a bullet ("- given: …") or a continuation ("  when: …").
    const scenario = /^[ \t]*-?[ \t]*(given|when|then):/.exec(text)?.[1];
    if (scenario !== undefined) {
      cur.end = n;
      if (isUnfilledScenario(afterColon(text))) this.plan.placeholders.push({ id: cur.id, field: scenario, line: n });
    } else if (/^[ \t]*-?[ \t]*threshold:/.test(text)) {
      // A performance step's threshold, copied from the spec.
      cur.end = n;
      this.plan.thresholds.add(cur.id);
      if (isUnfilledScenario(afterColon(text))) {
        this.plan.placeholders.push({ id: cur.id, field: 'threshold', line: n });
      }
    } else if (/^[ \t]*-[ \t]*update:/.test(text) || (wasUpdate && /^[ \t]+[^ \t-]/.test(text))) {
      // An "update:" bullet names tests that already exist; it may wrap over several lines.
      cur.end = n;
      this.inUpdate = true;
      this.scanMethods(cur, text);
    } else if (/[^ \t]/.test(text)) {
      // The item's last line is the last non-blank line it took in, never the line before the next item.
      cur.end = n;
    }
  }

  /**
   * Every `someMethod(` an update: bullet names, once per item. The bullet's subject is the test it updates: the
   * method right after `update:`. Any other is named in the outcome, and may be production code.
   */
  private scanMethods(item: Item, text: string): void {
    const subject = /^[ \t]*-[ \t]*update:[ \t]*`([A-Za-z_][A-Za-z0-9_]*)\(/.exec(text)?.[1];
    for (const [, method] of text.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)\(/g)) {
      if (method === undefined) continue;
      const key = `${item.id}\t${method}`;
      if (this.seenUpdates.has(key)) {
        const seen = this.plan.updates.find((u) => u.id === item.id && u.method === method);
        if (seen && method === subject) seen.subject = true;
        continue;
      }
      this.seenUpdates.add(key);
      this.plan.updates.push({ id: item.id, method, subject: method === subject });
    }
  }
}
