// What validate reports about a plan and its log from their text alone, in a fixed order. plan-parse.ts records what
// the files hold; every message is written here, and plan-shape.ts writes the ones about headings. plan.ts adds what
// needs the tree: the spec and update: methods.

import { entryOrderProblem, isRunLogHeading } from '../core/checklist.ts';
import { baseName } from '../core/paths.ts';
import { pad2 } from '../core/text.ts';
import type { Entry, Finding, Item, Placeholder, Place, Plan } from './plan-parse.ts';
import { HOME, STEP_PREFIX, isPerformance, isPlainStepId, stepLayer, stepPhase, stepType } from './plan-parse.ts';
import { headingProblems, performanceSectionProblems } from './plan-shape.ts';

// ---------------------------------------------------------------------------------------------- validate

/** Backticked entries separated by commas: what a step line names as code. */
function isCodeList(value: string): boolean {
  return /^`[^`]+`([ ]*,[ ]*`[^`]+`)*$/.test(value);
}

/** Everything wrong that the two files' text alone shows, in a fixed order. A missing log is the caller's report. */
export function planProblems(plan: Plan): string[] {
  const out: string[] = [];
  for (const d of plan.duplicates) out.push(`duplicate ID: ${d.id} (lines ${d.first} and ${d.again})`);
  for (const u of plan.unidentified) {
    out.push(`checklist item without an ID at line ${u.line}: ${[...u.text].slice(0, 70).join('')}`);
  }
  out.push(...plan.placeholders.map(placeholderProblem));
  out.push(...strayProblems(plan));
  for (const e of plan.entries) {
    if (e.item !== null && !plan.byId.has(e.item)) {
      out.push(`${e.file}:${e.line}: ${entryLabel(e)} names ${e.item}, which no item defines`);
    }
  }
  out.push(...findingProblems(plan.findings));
  out.push(...dependencyProblems(plan));
  out.push(...codeFieldProblems(plan));
  out.push(...shapeProblems(plan));
  out.push(...performanceSectionProblems(plan.headings));
  out.push(...performanceProblems(plan));
  return out;
}

export function placeholderProblem(p: Placeholder): string {
  return `${p.id} leaves "${p.field}:" empty at line ${p.line}`;
}

export function fenceProblem(p: Place): string {
  return `${p.file}:${p.line}: a fenced block opened here never closes`;
}

const entryLabel = (e: Entry): string => `RL${pad2(e.number)}`;

/**
 * Things in the wrong file or place, in reading order: log sections and records in the plan, run-log entries out of
 * order or naming no item, and fences that never close. No two kinds share a line.
 */
function strayProblems(plan: Plan): string[] {
  const found: { at: Place; text: string }[] = [];
  const add = (at: Place, text: string): void => {
    found.push({ at, text: `${at.file}:${at.line}: ${text}` });
  };
  for (const h of plan.headings) {
    if (!h.inPlan) continue;
    const base = baseName(h.file);
    if (h.text === '## Review Findings') {
      add(h, `'## Review Findings' sits in the ${base} - the log beside it owns the findings`);
    }
    if (isRunLogHeading(h.text)) add(h, `'## Run Log' sits in the ${base} - the log beside it owns the run log`);
    if (/^##+ .*Blockers/.test(h.text)) {
      add(h, `a Blockers heading sits in the ${base} - the section is '## Open Questions'; `
        + 'blockers go to the log beside it');
    }
  }
  for (const r of plan.logRecordsInPlan) {
    // A finding under a findings heading is reported with the heading.
    if (r.kind === 'finding' && r.underFindings) continue;
    const owns = r.kind === 'finding' ? 'the findings' : 'the run log';
    add(r, `${r.id} sits in the ${baseName(r.file)} - the log beside it owns ${owns}`);
  }
  for (const e of plan.entries) {
    const label = entryLabel(e);
    const order = entryOrderProblem(label, e.number, e.inRunLog, e.highestBefore);
    if (order) add(e, order);
    if (e.item === null) add(e, `${label} names no item - write it as **${label} (<item ID>):**`);
  }
  for (const u of plan.unclosed) found.push({ at: u, text: fenceProblem(u) });
  // A stable sort: the problems on one line keep the order they were found in.
  const rank = (p: Place): number => (p.inPlan ? 0 : 1);
  found.sort((a, b) => rank(a.at) - rank(b.at) || a.at.line - b.at.line);
  return found.map((f) => f.text);
}

/** Every finding is classified, and a mechanical one is applied or escalated. */
function findingProblems(findings: Finding[]): string[] {
  const out: string[] = [];
  for (const f of findings) {
    if (f.resolution === '') {
      out.push(`${f.id} (line ${f.line}) has no 'Resolution:' line - mechanical or decision`);
    } else if (f.resolution !== 'mechanical' && f.resolution !== 'decision') {
      out.push(`${f.id} has Resolution: '${f.resolution}' - must be mechanical or decision`);
    } else if (f.resolution === 'mechanical' && f.action === '' && f.escalated === '') {
      out.push(`${f.id} is mechanical but its 'Action:' is empty - apply it and record what changed`);
    }
  }
  return out;
}

/** An after: naming nothing, one reaching into a later group, and cycles. */
function dependencyProblems(plan: Plan): string[] {
  const out: string[] = [];
  const pos = (group: string) => plan.groupPos.get(group);
  for (const item of plan.items) {
    for (const d of item.deps) {
      const dep = plan.byId.get(d);
      if (!dep) {
        out.push(`${item.id} depends on ${d}, which no item defines`);
        continue;
      }
      // A group runs to completion before the next starts, so an edge into a later group never resolves.
      const from = pos(item.group);
      const to = pos(dep.group);
      if (from !== undefined && to !== undefined && from < to) {
        out.push(`${item.id} (${item.group}) depends on ${d} (${dep.group}), which runs later`);
      }
    }
  }
  const cycles = findCycles(plan);
  if (cycles.length) out.push('circular dependencies:' + cycles.map((c) => `\n  ${c}`).join(''));
  return out;
}

/** Each loop as the plan reads it: "GU01 after GU03 after GU02 after GU01". Depth-first, in plan order. */
function findCycles(plan: Plan): string[] {
  const cycles: string[] = [];
  const state = new Map<string, 'onPath' | 'done'>();
  const path: string[] = [];
  const visit = (id: string): void => {
    state.set(id, 'onPath');
    path.push(id);
    for (const d of plan.byId.get(id)!.deps) {
      if (!plan.byId.has(d)) continue;
      if (state.get(d) === 'onPath') cycles.push([...path.slice(path.indexOf(d)), d].join(' after '));
      else if (state.get(d) !== 'done') visit(d);
    }
    state.set(id, 'done');
    path.pop();
  };
  for (const item of plan.items) if (state.get(item.id) !== 'done') visit(item.id);
  return cycles;
}

/**
 * A red step names what it tests as code: each covers: entry a backticked method or entry point, each mocks: entry
 * a backticked name. Prose there hands the step agent a description instead of a target. PM items are checked
 * with the performance rules.
 */
function codeFieldProblems(plan: Plan): string[] {
  const out: string[] = [];
  for (const { id, covers, mocks } of plan.items) {
    if (isPerformance(id)) continue;
    if (covers === null) {
      if (stepPhase(id) === 'red' && isPlainStepId(id)) {
        out.push(`${id} has no 'covers:' - name the method signatures or the entry point it tests`);
      }
    } else if (!isCodeList(covers)) {
      out.push(`${id}'s covers: is not a list of backticked entries - write 'covers: \`method()\`, \`other()\`' `
        + 'or the entry point in backticks');
    }
    if (mocks !== null && mocks !== 'none' && mocks !== '`none`' && !isCodeList(mocks)) {
      out.push(`${id}'s mocks: is not 'none' or a list of backticked names - write 'mocks: \`Collaborator\`'`);
    }
  }
  return out;
}

/**
 * The plan's shape: its sections and header lines, where each step sits, red and green steps pairing one to one,
 * and a green step waiting only on green steps.
 */
function shapeProblems(plan: Plan): string[] {
  const out = headingProblems(plan.headings);
  out.push(...headerLineProblems(plan));
  for (const item of plan.items) {
    const placement = placementProblem(item);
    if (placement) out.push(placement);
    out.push(...greenDepProblems(item));
  }
  out.push(...pairingProblems(plan.items));
  return out;
}

function headerLineProblems(plan: Plan): string[] {
  const out: string[] = [];
  if (!plan.hasModules) out.push('no **Affected Modules:** line above the first section');
  if (!plan.hasSpec) {
    out.push("no **Spec:** line linking the task's spec above the first section - write '**Spec:** [<task>](spec.md)'");
  }
  return out;
}

function placementProblem(item: Item): string | null {
  const type = stepType(item.id);
  const home = HOME.get(type);
  if (home !== undefined && item.section !== home) {
    return `${item.id} sits under '${item.group} / ${item.section}' - it belongs under ${home}`;
  }
  if (type === STEP_PREFIX.stabilize && item.group !== 'Stabilization') {
    return `${item.id} sits under '${item.group}' - it belongs under Stabilization`;
  }
  if (type === STEP_PREFIX.post && item.group !== 'Post-Implementation Steps') {
    return `${item.id} sits under '${item.group}' - it belongs under Post-Implementation Steps`;
  }
  return null;
}

function greenDepProblems(item: Item): string[] {
  if (stepPhase(item.id) !== 'green') return [];
  return item.deps.filter((d) => !(stepPhase(d) === 'green' && isPlainStepId(d)))
    .map((d) => `${item.id}'s after: names ${d} - a green step waits only on green steps`);
}

/** A red and a green step pair on their layer, target class and test class. A system step's target is its test. */
function pairKey(item: Item): string {
  const layer = stepLayer(item.id);
  return `${layer}|${item.target}|${layer === 'system' ? '' : item.testField}`;
}

function pairingProblems(items: Item[]): string[] {
  const red = new Set(items.filter((i) => stepPhase(i.id) === 'red').map(pairKey));
  const green = new Set(items.filter((i) => stepPhase(i.id) === 'green').map(pairKey));
  const out: string[] = [];
  for (const item of items) {
    const phase = stepPhase(item.id);
    if (phase === 'red' && !green.has(pairKey(item))) out.push(`${item.id} has no green step with the same target and test class`);
    if (phase === 'green' && !red.has(pairKey(item))) out.push(`${item.id} has no red step with the same target and test class`);
  }
  return out;
}

/**
 * A PM item sits under Performance and names its entry point. A writing one carries a threshold and the spec
 * scenarios it measures; a rerun takes its threshold from the test in the tree. Only PM items sit under Performance.
 */
function performanceProblems(plan: Plan): string[] {
  const out: string[] = [];
  for (const { id, group, section, coversCode, rerun, namesScenario } of plan.items) {
    if (!isPerformance(id)) {
      if (section === 'Performance') out.push(`${id} sits under Performance - only PM items belong there`);
      continue;
    }
    if (section !== 'Performance') {
      out.push(`${id} sits under '${group} / ${section}' - a performance step belongs under Performance`);
    }
    if (!coversCode) {
      out.push(`${id} names no entry point - write 'covers: \`<entry point>\`' on the step line`);
    }
    if (rerun) {
      if (plan.thresholds.has(id)) {
        out.push(`${id} is a rerun and carries a 'threshold:' line - the test in the tree owns the threshold`);
      }
    } else {
      if (!plan.thresholds.has(id)) {
        out.push(`${id} has no 'threshold:' line - copy the figure, its unit and the load from the spec`);
      }
      if (!namesScenario) {
        out.push(`${id} names no spec scenario - write 'scenarios: AC<nn>' on the step line`);
      }
    }
  }
  return out;
}

/** The methods open items' update: bullets name. A ticked item's bullets describe work already done. */
export function openUpdates(plan: Plan): { id: string; method: string }[] {
  return plan.updates.filter((u) => !plan.byId.get(u.id)!.done);
}
