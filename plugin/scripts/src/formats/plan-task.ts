// The questions about a whole task rather than one plan: finding the task and its plans, and whether every plan it
// holds is finished (`task`). plan-acceptance.ts answers `acceptance` from the same task.
//
// A task owns one directory directly under docs/ - or under docs/implemented/ once archived - and its plans sit
// in it or one level deeper.

import type { Io } from '../core/io.ts';
import { absolutePath, fromRoot, readLines } from '../core/files.ts';
import { dirOf } from '../core/paths.ts';
import { oneInFlight, progressLine, workDirFrom, workDirOf, workFiles } from '../core/in-flight.ts';
import type { Item } from './plan-parse.ts';
import { parsePlan } from './plan-parse.ts';

interface Task {
  dir: string;
  plans: string[];
}

// ---------------------------------------------------------------------------------------------- the task

/** The directory a plan's task owns. An archived task keeps the same shape one level lower. */
function taskDirOf(io: Io, planFile: string): string {
  return workDirOf(io, absolutePath(io, dirOf(planFile))).dir;
}

/** The task from a task directory, a plan in it, or nothing when one task is in flight. */
export function resolveTask(io: Io, target: string): Task {
  const dir = target
    ? workDirFrom(io, target, 'plan file or task directory', (plan) => taskDirOf(io, plan))
    : taskInFlight(io);
  return { dir, plans: workFiles(io, dir, ['plan.md']) };
}

/** The one task under docs/ with a plan in flight. */
function taskInFlight(io: Io): string {
  return oneInFlight(io, {
    file: 'plan.md',
    depth: 3,
    noun: 'task',
    owner: (plan) => taskDirOf(io, plan),
    none: 'no task directory under docs/ holds a plan - name one',
    several: (count, noun) => `docs/ holds ${count} ${noun}s in flight - name one:`,
    item: (dir) => `  ${fromRoot(io, dir)}`,
  });
}

export function itemsOf(io: Io, planFile: string): Item[] {
  return parsePlan({ name: planFile, lines: readLines(io, planFile) }, null).items;
}

// ---------------------------------------------------------------------------------------------- task

/**
 * Every plan the task holds, its done/total, and whether all are finished. The verdict is a fact about the plans:
 * what an exit 0 authorizes is the calling skill's rule.
 */
export function task(io: Io, target: string): number {
  const t = resolveTask(io, target);
  io.out(fromRoot(io, t.dir));
  let unfinished = 0;
  for (const p of t.plans) {
    const items = itemsOf(io, p);
    const done = items.filter((i) => i.done).length;
    let state: string;
    if (items.length === 0) {
      // No IDs at all: an empty plan or one predating the format. Neither is something to archive on.
      state = 'no items - not in plan format';
      unfinished++;
    } else if (done === items.length) {
      state = 'complete';
    } else {
      state = `${items.length - done} open`;
      unfinished++;
    }
    io.out(progressLine(p.slice(t.dir.length + 1), done, items.length, state));
  }
  if (unfinished === 0) {
    io.out('every plan complete - nothing is open in this task');
    return 0;
  }
  io.out(`${unfinished} of ${t.plans.length} plans still open`);
  return 1;
}
