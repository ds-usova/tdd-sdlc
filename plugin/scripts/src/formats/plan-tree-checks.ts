// The checks validate makes against the tree around a plan rather than the plan alone: the spec it links, the
// scenarios of that spec against every plan of the task, and the tests its update: bullets name. Each returns the
// lines validate prints; none means nothing is wrong.

import type { Io } from '../core/io.ts';
import { isFile, readLines } from '../core/files.ts';
import { baseName, dirOf } from '../core/paths.ts';
import { findInTree } from '../core/search.ts';
import { openDecisions } from './design-parse.ts';
import { openUpdates } from './plan-checks.ts';
import type { Plan } from './plan-parse.ts';
import { coverageNotes, namedInTask, notInSpec, scenarioSteps, specScenarios } from './plan-scenarios.ts';

/** The target of the plan's "**Spec:** [..](..)" line; null when it has none or an empty one. */
function specLink(lines: string[]): string | null {
  const link = lines.map((l) => /^\*\*Spec:\*\*[ \t]*\[[^\]]*\]\(([^)]*)\)/.exec(l)?.[1]).find((l) => l !== undefined);
  return link === undefined || link === '' ? null : link;
}

/** The task's spec.md beside the file the link names, as `design.sh settled` judges it. */
function taskSpecOf(linked: string): string {
  return baseName(linked) === 'spec.md' ? linked : `${dirOf(linked)}/spec.md`;
}

/**
 * The spec the plan translates must exist and be settled: a plan written against an open decision implements a
 * guess. A missing Spec line is the parser's report.
 */
export function specProblems(io: Io, planFile: string, lines: string[]): string[] {
  const link = specLink(lines);
  if (link === null) return [];
  const spec = `${dirOf(planFile)}/${link}`;
  if (!isFile(io, spec)) return [`**Spec:** links ${link}, which does not exist beside the plan`];
  const specFile = taskSpecOf(spec);
  const open = isFile(io, specFile) ? openDecisions({ name: specFile, lines: readLines(io, specFile) }) : null;
  if (open !== null && open.length === 0) return [];
  return [
    'the spec is not settled - plan only a task whose decisions all have a basis:',
    ...(open ?? []).map((e) => `  ${e.id}\t${e.question}`),
  ];
}

/**
 * Every scenario the spec numbers is named by a step or held by a coverage note in some plan of the task: the
 * plans beside the spec and one level down, and this plan. A step or a coverage note of this plan names only
 * scenarios the spec carries. A spec that numbers none, or that is missing, is not checked here.
 */
export function scenarioProblems(io: Io, planFile: string, lines: string[]): string[] {
  const link = specLink(lines);
  if (link === null) return [];
  const spec = taskSpecOf(`${dirOf(planFile)}/${link}`);
  if (!isFile(io, spec)) return [];
  const scenarios = specScenarios(io, spec);
  if (scenarios.length === 0) return [];

  const unknown = [
    ...scenarioSteps(io, planFile).flatMap((step) => step.scenarios
      .filter((ac) => !scenarios.includes(ac))
      .map((ac) => notInSpec(step.id, ac))),
    ...coverageNotes(lines).filter((n) => !scenarios.includes(n.id)).map((n) => notInSpec('a coverage note', n.id)),
  ];
  const named = namedInTask(io, dirOf(spec), planFile);
  const missing = scenarios
    .filter((ac) => !named.has(ac))
    .map((ac) => `${ac} is named by no step and held by no coverage note in the task's plans`);
  return [...unknown, ...missing];
}

/**
 * An "update:" bullet names a test that already exists; one naming nothing in the tree is a plan written against
 * remembered code. Plan files are left out of the search: the plan names the method itself.
 */
export function updateProblems(io: Io, p: Plan): string[] {
  const updates = openUpdates(p);
  if (updates.length === 0) return [];
  const found = findInTree(io.repoRoot, new Set(updates.map((u) => `${u.method}(`)), SKIP_DIRS, SKIP_FILES);
  return updates
    .filter((u) => !found.has(`${u.method}(`))
    .map((u) => `${u.id} names '${u.method}()' in an update: bullet, which exists nowhere in the repository`);
}

/** Directories the update: search skips, and the plan files it skips wherever they are. */
const SKIP_DIRS = ['build', '.git', '.gradle', 'node_modules', 'target', 'out'];
const SKIP_FILES = ['plan.md', 'plan-log.md'];
