// The tests command: the test classes of every red step a plan holds, and the files they live in.

import { projectFiles } from '../core/git.ts';
import type { Io } from '../core/io.ts';
import { baseName } from '../core/paths.ts';
import { ClassFiles } from '../core/test-classes.ts';
import type { Plan } from './plan-parse.ts';
import { stepPhase } from './plan-parse.ts';
import { inScope } from './plan-report.ts';

const ID_WIDTH = 6;

/**
 * One line per test class of a ticked red step: the ID, the class, the file. The step's own class comes first.
 * Then each other file that holds the test method one of its `update:` bullets updates: the step changed a test
 * there too. A method the bullet names in its outcome is not looked for. An open red step is listed as open and
 * its classes left out: its tests are not expected to pass.
 * Outside a git repository no file is named, and an `update:` bullet's class cannot be told.
 */
export function testsLines(io: Io, plan: Plan, sections: string[]): string[] {
  const steps = plan.items.filter((i) => stepPhase(i.id) === 'red' && inScope(i, { group: '', sections }));
  if (steps.length === 0) return ['no red step is in scope'];
  const done = steps.filter((s) => s.done);
  const listing = projectFiles(io.repoRoot);
  const files = listing === null ? null : new ClassFiles(io, listing);
  const updates = plan.updates.filter((u) => u.subject && done.some((s) => s.id === u.id));
  const holders = files?.naming([...new Set(updates.map((u) => u.method))]) ?? new Map<string, string[]>();

  const lines: string[] = [];
  for (const step of done) {
    const id = step.id.padEnd(ID_WIDTH);
    const own = files === null || step.testClass === '' ? '' : files.find(step.testClass);
    if (step.testClass === '') lines.push(`${id} (names no test class)`);
    else if (files === null) lines.push(`${id} ${step.testClass}`);
    else lines.push(`${id} ${step.testClass}   ${own || '(not in the tree)'}`);
    const listed = new Set([own]);
    for (const u of updates.filter((x) => x.id === step.id)) {
      for (const file of holders.get(u.method) ?? []) {
        if (listed.has(file)) continue;
        listed.add(file);
        lines.push(`${id} ${classOf(file)}   ${file}`);
      }
    }
  }
  for (const step of steps.filter((s) => !s.done)) lines.push(`  (open) ${step.id}`);
  return lines;
}

/** The class a file is named after: its name without the extension. */
function classOf(file: string): string {
  return baseName(file).replace(/\.[^.]+$/, '');
}
