// The plan's fixed shape, from the plan-task skill's Plan Structure: its sections, the step map's groups, and each
// group's sections, each in the order the plan must follow. Post-Implementation Steps has no fixed list: after
// Performance, its sections come from the conventions. Also what the headings plan-parse.ts records break of it.

import { isRunLogHeading } from '../core/checklist.ts';
import type { Heading } from './plan-parse.ts';

const TOP = ['Architecture Decisions', 'Step-by-Step Implementation Map (To-Do List)', 'Open Questions'];
const MAP = TOP[1];
const GROUPS = ['Stabilization', 'Red Phase', 'Green Phase', 'Post-Implementation Steps'];
const SECTIONS = new Map<string, string[]>([
  ['Stabilization', ['API Contract', 'Database', 'Interface-First / Build Stabilization', 'Closing item']],
  ['Red Phase', ['TDD Unit Red Phase', 'TDD Integration Red Phase', 'TDD System Test Red Phase']],
  ['Green Phase', ['TDD Unit Green Phase', 'TDD Integration Green Phase', 'TDD System Test Green Phase']],
]);
const LAST_GROUP = 'Post-Implementation Steps';

/**
 * The plan's headings that break the order, in reading order, then each top section it lacks. A heading out of
 * order does not count as present. The log's headings are not read.
 */
export function headingProblems(headings: Heading[]): string[] {
  const out: string[] = [];
  const found = new Set<number>();
  let inMap = false;
  let group = '';
  let lastTop = 0;
  let lastGroup = 0;
  let lastSection = 0;
  for (const { inPlan, line: n, text } of headings) {
    if (!inPlan) continue;
    if (text.startsWith('## ')) {
      const name = text.slice(3);
      inMap = name === MAP;
      group = '';
      // A log section in the plan is reported as a stray.
      if (name === 'Review Findings' || isRunLogHeading(text) || name.includes('Blockers')) continue;
      const p = TOP.indexOf(name) + 1;
      if (p === 0) {
        out.push(`'## ${name}' (line ${n}) is not a plan section - the plan has ${TOP[0]}, ${TOP[1]} and ${TOP[2]}`);
      } else if (p < lastTop) {
        out.push(`'## ${name}' (line ${n}) comes after '## ${TOP[lastTop - 1]}' - keep the order ${TOP.join(', ')}`);
      } else {
        found.add(p);
        lastTop = p;
      }
    } else if (text.startsWith('### ') && inMap) {
      const name = text.slice('### '.length);
      const p = GROUPS.indexOf(name) + 1;
      group = name;
      lastSection = 0;
      if (p === 0) {
        out.push(`'### ${name}' (line ${n}) is not a step-map group - use ${GROUPS.join(', ')}`);
        group = '';
      } else if (p < lastGroup) {
        out.push(`'### ${name}' (line ${n}) comes after '### ${GROUPS[lastGroup - 1]}' - the groups run `
          + GROUPS.join(', '));
      } else {
        lastGroup = p;
      }
    } else if (text.startsWith('#### ') && inMap && SECTIONS.has(group) && text !== '#### Performance') {
      // A misplaced Performance section has its own report.
      const name = text.slice(5);
      const list = SECTIONS.get(group)!;
      const p = list.indexOf(name) + 1;
      if (p === 0) {
        out.push(`'#### ${name}' (line ${n}) is not a section of ${group} - use ${list.join(', ')}`);
      } else if (p < lastSection) {
        out.push(`'#### ${name}' (line ${n}) is out of order under ${group} - the order is ${list.join(', ')}`);
      } else {
        lastSection = p;
      }
    }
  }
  TOP.forEach((name, k) => {
    if (!found.has(k + 1)) out.push(`no '## ${name}' section - the plan has ${TOP[0]}, ${TOP[1]} and ${TOP[2]}`);
  });
  return out;
}

/**
 * The Performance section measures a finished feature, so it is the first section of the last group. Every
 * "#### Performance" in either file is held to that. Sections are counted per group name, across both files.
 */
export function performanceSectionProblems(headings: Heading[]): string[] {
  const out: string[] = [];
  const sectionsIn = new Map<string, number>();
  let group = '';
  let inPlan = true;
  for (const h of headings) {
    // Each file starts outside any group.
    if (h.inPlan !== inPlan) {
      inPlan = h.inPlan;
      group = '';
    }
    if (h.text.startsWith('### ')) {
      group = h.text.slice('### '.length);
    } else if (h.text.startsWith('#### ')) {
      const k = (sectionsIn.get(group) ?? 0) + 1;
      sectionsIn.set(group, k);
      if (h.text.slice(5) === 'Performance' && (group !== LAST_GROUP || k !== 1)) {
        out.push(`the Performance section (line ${h.line}) sits under '${group}' `
          + `as section ${k} - it is the first section of ${LAST_GROUP}`);
      }
    }
  }
  return out;
}
