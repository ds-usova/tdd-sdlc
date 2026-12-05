// The acceptance command: what in the tree stands behind each scenario a task's spec numbers. plan-task.ts finds
// the task and its plans; plan-scenarios.ts reads the scenarios, the steps naming them and the notes holding them.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { fromRoot, isFile, readLines } from '../core/files.ts';
import { ClassFiles } from '../core/test-classes.ts';
import { coverageNotes, notInSpec, scenarioSteps, specScenarios } from './plan-scenarios.ts';
import { resolveTask } from './plan-task.ts';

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
  const scenarios = specScenarios(io, spec);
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
        else unknown.push(notInSpec(`${rel} ${step.id}`, ac));
      }
    }
    for (const note of coverageNotes(readLines(io, p))) {
      if (scenarios.includes(note.id)) add(note.id, { kind: 'note', text: note.text });
      else unknown.push(notInSpec(`${rel} coverage note`, note.id));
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
