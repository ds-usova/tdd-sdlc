// What a task says about its spec's scenarios: the ones the spec numbers, the steps that name them, and the
// coverage notes that hold them without a step - per plan, or gathered across the task's plans.
// plan-acceptance.ts follows them into the tree; plan-tree-checks.ts checks at validate that each is named or held.

import type { Io } from '../core/io.ts';
import { readLines } from '../core/files.ts';
import { Fences } from '../core/fences.ts';
import { filesOfWork } from '../core/in-flight.ts';
import { parseDesign } from './design-parse.ts';
import { SCENARIO_IDS, STEP_PREFIX } from './plan-parse.ts';
import { itemsOf } from './plan-task.ts';

/** The AC IDs a spec numbers under '## Acceptance Scenarios', spaces after the heading allowed, in its order. */
export function specScenarios(io: Io, spec: string): string[] {
  return parseDesign({ name: spec, lines: readLines(io, spec) }, [], null).scenarios
    .filter((s) => s.heading.trimEnd() === '## Acceptance Scenarios').map((s) => s.id);
}

/** The line reporting that a step or a coverage note names a scenario the spec lacks. */
export function notInSpec(who: string, ac: string): string {
  return `${who} names ${ac}, which the spec does not carry`;
}

/** The ID of a red or a performance step: the steps that name scenarios. */
const SCENARIO_STEP = new RegExp(`^(${[
  STEP_PREFIX.redUnit, STEP_PREFIX.redIntegration, STEP_PREFIX.redSystem, STEP_PREFIX.performance,
].join('|')})`);

export interface ScenarioStep {
  id: string;
  done: boolean;
  /** The test class `acceptance` looks for. */
  cls: string;
  scenarios: string[];
}

/** The red and performance steps of a plan that name scenarios, each with its test class. */
export function scenarioSteps(io: Io, planFile: string): ScenarioStep[] {
  return itemsOf(io, planFile)
    .filter((item) => SCENARIO_STEP.test(item.id) && item.scenarios.length > 0)
    .map((item) => ({ id: item.id, done: item.done, cls: item.testClass, scenarios: item.scenarios }));
}

/**
 * The scenarios a step names or a coverage note holds in some plan of the task, in its directory or one below, and
 * in `planFile` wherever it sits.
 */
export function namedInTask(io: Io, taskDir: string, planFile: string): Set<string> {
  const named = new Set<string>();
  for (const p of [...filesOfWork(io, taskDir, ['plan.md']), planFile]) {
    for (const step of scenarioSteps(io, p)) for (const ac of step.scenarios) named.add(ac);
    for (const note of coverageNotes(readLines(io, p))) named.add(note.id);
  }
  return named;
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
/** "AC01", "AC01, AC02", "AC01, AC02 and AC03", "AC01, AC02, and AC03": the scenarios a sentence starts with. */
const SCENARIO_SUBJECT = /^AC[0-9]+(, AC[0-9]+)*(,? and AC[0-9]+)?/;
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
