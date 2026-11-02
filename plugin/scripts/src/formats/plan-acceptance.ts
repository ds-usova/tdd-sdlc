// The acceptance command: what in the tree stands behind each scenario a task's spec numbers. plan-task.ts finds
// the task and its plans.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { fromRoot, isFile, readLines } from '../core/files.ts';
import { Fences } from '../core/fences.ts';
import { ClassFiles } from '../core/test-classes.ts';
import { parseDesign } from './design-parse.ts';
import { SCENARIO_IDS, STEP_PREFIX } from './plan-parse.ts';
import { itemsOf, resolveTask } from './plan-task.ts';

/** What stands behind one scenario: a step naming it, or a coverage note holding it. */
type Evidence =
  | { kind: 'step'; plan: string; id: string; done: boolean; cls: string; file: string }
  | { kind: 'note'; text: string };

/**
 * Every scenario the spec numbers, and what in the tree stands behind it: the red or performance steps that name
 * it, each step's test class, and the file that class lives in. The plan's traceability ends at the step line;
 * this follows it one link further.
 */
export function acceptance(io: Io, target: string): number {
  const t = resolveTask(io, target);
  const spec = `${t.dir}/spec.md`;
  if (!isFile(io, spec)) die(`no spec.md in ${fromRoot(io, t.dir)} - nothing to check the plans against`, 1);
  // A heading with spaces after it does not head the section here, though the spec's own reader takes it.
  const scenarios = parseDesign({ name: spec, lines: readLines(io, spec) }, [], null).scenarios
    .filter((s) => s.heading === '## Acceptance Scenarios').map((s) => s.id);
  if (scenarios.length === 0) die(`${fromRoot(io, spec)} numbers no AC scenario under '## Acceptance Scenarios'`, 1);

  const evidence = new Map<string, Evidence[]>();
  const add = (ac: string, e: Evidence) => evidence.set(ac, [...(evidence.get(ac) ?? []), e]);
  const unknown: string[] = [];
  const files = new ClassFiles(io);
  for (const p of t.plans) {
    const rel = p.slice(t.dir.length + 1);
    for (const step of scenarioSteps(io, p)) {
      // Only a ticked step's class is looked for: an open step's verdict is open wherever its class is.
      const file = step.done && step.cls ? files.find(step.cls) : '';
      for (const ac of step.scenarios) {
        if (scenarios.includes(ac)) add(ac, { kind: 'step', plan: rel, id: step.id, done: step.done, cls: step.cls, file });
        else unknown.push(`${rel} ${step.id} names ${ac}, which the spec does not carry`);
      }
    }
    for (const note of coverageNotes(readLines(io, p))) {
      if (scenarios.includes(note.id)) add(note.id, { kind: 'note', text: note.text });
    }
  }

  const rows = scenarios.map((ac) => verdictRow(ac, evidence.get(ac) ?? []));
  io.out(`${fromRoot(io, t.dir)} · spec.md: ${scenarios.length} scenarios`);
  io.out('');
  for (const line of table(rows)) io.out(line);
  if (unknown.length) {
    io.out('');
    for (const u of unknown) io.out(u);
  }
  io.out('');
  const ok = unknown.length === 0 && rows.every((r) => r.verdict === 'covered' || r.verdict === 'held');
  io.out(ok ? 'every scenario is covered or held' : 'not every scenario is covered or held - see above');
  return ok ? 0 : 1;
}

/** The ID of a red or a performance step: the steps that name scenarios. */
const SCENARIO_STEP = new RegExp(`^(${[
  STEP_PREFIX.redUnit, STEP_PREFIX.redIntegration, STEP_PREFIX.redSystem, STEP_PREFIX.performance,
].join('|')})`);

/** The red and performance steps of a plan that name scenarios, each with its test class. */
function scenarioSteps(io: Io, planFile: string): { id: string; done: boolean; cls: string; scenarios: string[] }[] {
  return itemsOf(io, planFile)
    .filter((item) => SCENARIO_STEP.test(item.id) && item.scenarios.length > 0)
    .map((item) => ({ id: item.id, done: item.done, cls: item.testClass, scenarios: item.scenarios }));
}

/**
 * The coverage notes a plan holds: which scenario an existing test already holds, or which measurement the
 * conventions leave unmeasured. Only the IDs a sentence starts with are held by it; one it merely mentions is not.
 */
export function coverageNotes(lines: string[]): { id: string; text: string }[] {
  const notes: { id: string; text: string }[] = [];
  let paragraph = '';
  const fences = new Fences();
  const flush = () => {
    if (paragraph !== '') notes.push(...heldIn(paragraph));
    paragraph = '';
  };
  for (const [i, raw] of lines.entries()) {
    const kind = fences.read(raw, i + 1);
    // A fence ends the paragraph above it; the lines inside are examples.
    if (kind === 'open') flush();
    if (kind !== null) continue;
    const line = raw.replace(/^\s*>\s?/, '').replace(/^\s+/, '');
    if (line === '') flush();
    else paragraph += (paragraph === '' ? '' : ' ') + line;
  }
  flush();
  return notes;
}

const SENTENCE_STARTING_WITH_SCENARIO = /(^|[.!?]\s+)AC[0-9]+/;
/** "AC01", "AC01, AC02", "AC01, AC02 and AC03": the scenarios a sentence starts with. */
const SCENARIO_SUBJECT = /^AC[0-9]+(, AC[0-9]+)*( and AC[0-9]+)?/;
const NEXT_SENTENCE_STARTING_WITH_SCENARIO = /[.!?]\s+AC[0-9]+/;
/** A sentence end followed by a capitalised word, a scenario or a decision. */
const CLAUSE_END = /[.!?]\s+([A-Z][a-z]|AC[0-9]+|DN[0-9]+)/;
const HELD_OR_MEASURED = /(held by|a measurement)/;

/** The sentences of a paragraph that start with scenario IDs and say they are held by a test or are a measurement. */
function heldIn(paragraph: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  let search = paragraph.replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;
  while ((m = SENTENCE_STARTING_WITH_SCENARIO.exec(search)) !== null) {
    const candidate = search.slice(m.index + m[0].indexOf('AC'));
    const subject = SCENARIO_SUBJECT.exec(candidate)![0];
    const tail = candidate.slice(subject.length);
    // The clause runs to the next sentence that starts with a scenario, a decision or a capital letter.
    const nextSubject = NEXT_SENTENCE_STARTING_WITH_SCENARIO.exec(tail);
    let clause = nextSubject ? tail.slice(0, nextSubject.index) : tail;
    const end = CLAUSE_END.exec(clause);
    if (end) clause = clause.slice(0, end.index);
    if (HELD_OR_MEASURED.test(clause)) {
      const text = candidate.slice(0, subject.length + clause.length);
      for (const id of subject.match(SCENARIO_IDS)!) out.push({ id, text });
    }
    search = tail;
  }
  return out;
}

interface Row {
  ac: string;
  verdict: string;
  detail: string;
}

/**
 * covered: every step naming it is ticked and its class is in the tree. held: no step, a note. open: a step is not
 * ticked. absent: a ticked step names no class, or a class not in the tree. missing: nothing names it.
 */
function verdictRow(ac: string, evidence: Evidence[]): Row {
  if (evidence.length === 0) return { ac, verdict: 'missing', detail: 'no step names it and no coverage note holds it' };
  let verdict = 'covered';
  const detail: string[] = [];
  for (const e of evidence) {
    if (e.kind === 'note') {
      detail.push(e.text);
      continue;
    }
    const where = e.plan === 'plan.md' ? '' : `${e.plan} `;
    if (!e.done) {
      detail.push(`${e.id} ${where}open`);
      if (verdict === 'covered') verdict = 'open';
    } else if (!e.cls) {
      detail.push(`${e.id} ${where}names no test class`);
      verdict = 'absent';
    } else if (!e.file) {
      detail.push(`${e.id} \`${e.cls}\` not in the tree`);
      verdict = 'absent';
    } else {
      detail.push(`${e.id} \`${e.cls}\` (${e.file})`);
    }
  }
  // A note alone holds a scenario without a step; a note beside steps is just a note.
  if (verdict === 'covered' && evidence.every((e) => e.kind === 'note')) verdict = 'held';
  return { ac, verdict, detail: detail.join(' · ') };
}

/** The rows as a Markdown table, ID and Verdict padded to their widest cell. */
function table(rows: Row[]): string[] {
  const idw = Math.max(2, ...rows.map((r) => r.ac.length));
  const vw = Math.max(7, ...rows.map((r) => r.verdict.length));
  return [
    `| ${'ID'.padEnd(idw)} | ${'Verdict'.padEnd(vw)} | Evidence |`,
    `|${'-'.repeat(idw + 2)}|${'-'.repeat(vw + 2)}|----------|`,
    ...rows.map((r) => `| ${r.ac.padEnd(idw)} | ${r.verdict.padEnd(vw)} | ${r.detail} |`),
  ];
}
