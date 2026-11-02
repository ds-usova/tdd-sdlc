// The plan's shape on its own: recorded headings in, problems out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Heading } from '../../plugin/scripts/src/formats/plan-parse.ts';
import { headingProblems, performanceSectionProblems } from '../../plugin/scripts/src/formats/plan-shape.ts';

const MAP = 'Step-by-Step Implementation Map (To-Do List)';
const TOPS = 'the plan has Architecture Decisions, Step-by-Step Implementation Map (To-Do List) and Open Questions';

/** The headings as the reader records them, numbered from line 1; a log's after the plan's. */
function headings(plan: string[], log: string[] = []): Heading[] {
  const at = (inPlan: boolean) => (text: string, i: number): Heading =>
    ({ file: inPlan ? 'plan.md' : 'plan-log.md', inPlan, line: i + 1, text });
  return [...plan.map(at(true)), ...log.map(at(false))];
}

const WHOLE = [
  '## Architecture Decisions', `## ${MAP}`, '### Stabilization', '#### API Contract', '#### Database',
  '### Red Phase', '#### TDD Unit Red Phase', '### Green Phase', '#### TDD Unit Green Phase',
  '### Post-Implementation Steps', '#### Performance', '#### Manual Request Files', '## Open Questions',
];

test('a plan in shape has no heading problems', () => {
  assert.deepEqual(headingProblems(headings(WHOLE)), []);
});

test('a top section out of order is reported, and then counts as missing', () => {
  assert.deepEqual(headingProblems(headings(['## Open Questions', `## ${MAP}`, '## Architecture Decisions'])), [
    `'## Step-by-Step Implementation Map (To-Do List)' (line 2) comes after '## Open Questions' - keep the order `
      + `Architecture Decisions, ${MAP}, Open Questions`,
    `'## Architecture Decisions' (line 3) comes after '## Open Questions' - keep the order `
      + `Architecture Decisions, ${MAP}, Open Questions`,
    `no '## Architecture Decisions' section - ${TOPS}`,
    `no '## ${MAP}' section - ${TOPS}`,
  ]);
});

test('an unknown section, group or step-map section is named with the list to use', () => {
  const found = headingProblems(headings(['## Architecture Decisions', `## ${MAP}`, '### Setup', '### Red Phase',
    '#### Unit tests', '## Notes', '## Open Questions']));
  assert.deepEqual(found, [
    "'### Setup' (line 3) is not a step-map group - use Stabilization, Red Phase, Green Phase, "
      + 'Post-Implementation Steps',
    "'#### Unit tests' (line 5) is not a section of Red Phase - use TDD Unit Red Phase, TDD Integration Red Phase, "
      + 'TDD System Test Red Phase',
    `'## Notes' (line 6) is not a plan section - ${TOPS}`,
  ]);
});

test('groups and their sections out of order are reported in reading order', () => {
  const found = headingProblems(headings(['## Architecture Decisions', `## ${MAP}`, '### Green Phase',
    '#### TDD System Test Green Phase', '#### TDD Unit Green Phase', '### Red Phase', '## Open Questions']));
  assert.deepEqual(found, [
    "'#### TDD Unit Green Phase' (line 5) is out of order under Green Phase - the order is TDD Unit Green Phase, "
      + 'TDD Integration Green Phase, TDD System Test Green Phase',
    "'### Red Phase' (line 6) comes after '### Green Phase' - the groups run Stabilization, Red Phase, Green Phase, "
      + 'Post-Implementation Steps',
  ]);
});

test('log sections in the plan, headings outside the step map and the log\'s headings are not judged here', () => {
  const plan = ['## Architecture Decisions', '### Anything', '## Review Findings', '## Run Log', '## Blockers',
    `## ${MAP}`, '#### Performance', '## Open Questions'];
  assert.deepEqual(headingProblems(headings(plan, ['## Run Log', '## Elsewhere', '### Setup'])), []);
});

test('the Performance section belongs first under Post-Implementation Steps', () => {
  assert.deepEqual(performanceSectionProblems(headings(WHOLE)), []);
  const [perf, manual] = ['#### Performance', '#### Manual Request Files'];
  const second = WHOLE.map((h) => (h === perf ? manual : h === manual ? perf : h));
  assert.deepEqual(performanceSectionProblems(headings(second)), [
    "the Performance section (line 12) sits under 'Post-Implementation Steps' as section 2 - it is the first "
      + 'section of Post-Implementation Steps',
  ]);
  const red = ['### Red Phase', '#### TDD Unit Red Phase', '#### Performance'];
  assert.deepEqual(performanceSectionProblems(headings(red)), [
    "the Performance section (line 3) sits under 'Red Phase' as section 2 - it is the first section of "
      + 'Post-Implementation Steps',
  ]);
});

test('the log\'s headings start outside any group', () => {
  assert.deepEqual(performanceSectionProblems(headings(['### Post-Implementation Steps'], ['#### Performance'])), [
    "the Performance section (line 1) sits under '' as section 1 - it is the first section of "
      + 'Post-Implementation Steps',
  ]);
});
