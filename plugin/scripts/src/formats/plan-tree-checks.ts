// The checks validate makes against the tree around a plan rather than the plan alone: the spec it links, and the
// tests its update: bullets name. Each returns the lines validate prints; none means nothing is wrong.

import type { Io } from '../core/io.ts';
import { isFile, readLines } from '../core/files.ts';
import { baseName, dirOf } from '../core/paths.ts';
import { findInTree } from '../core/search.ts';
import { openDecisions } from './design-parse.ts';
import { openUpdates } from './plan-checks.ts';
import type { Plan } from './plan-parse.ts';

/**
 * The spec the plan translates must exist and be settled: a plan written against an open decision implements a
 * guess. A missing Spec line is the parser's report.
 */
export function specProblems(io: Io, planFile: string, lines: string[]): string[] {
  const link = lines.map((l) => /^\*\*Spec:\*\*[ \t]*\[[^\]]*\]\(([^)]*)\)/.exec(l)?.[1]).find((l) => l !== undefined);
  if (link === undefined || link === '') return [];
  const spec = `${dirOf(planFile)}/${link}`;
  if (!isFile(io, spec)) return [`**Spec:** links ${link}, which does not exist beside the plan`];
  // Settled is judged on the task's spec.md beside the file the link names, as `design.sh settled` judges it.
  const specFile = baseName(spec) === 'spec.md' ? spec : `${dirOf(spec)}/spec.md`;
  const open = isFile(io, specFile) ? openDecisions({ name: specFile, lines: readLines(io, specFile) }) : null;
  if (open !== null && open.length === 0) return [];
  return [
    'the spec is not settled - plan only a task whose decisions all have a basis:',
    ...(open ?? []).map((e) => `  ${e.id}\t${e.question}`),
  ];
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
