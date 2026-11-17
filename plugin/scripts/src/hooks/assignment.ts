// PreToolUse hook on Agent: derives and prepends a checked assignment header for framework implementation
// agents. Other agents pass unchanged.
//
// This file derives what the header says. assignment-header.ts says what it holds and writes it. An assignment
// the hook cannot derive is denied, with what is missing.

import { readFileSync } from 'node:fs';
import type { FormatSpec } from '../core/checklist.ts';
import { parseChecklist } from '../core/checklist.ts';
import { cleanLines } from '../core/lines.ts';
import { topLevel } from '../core/git.ts';
import { isFileAt, nativeDir, slashed } from '../core/paths.ts';
import { fix } from '../formats/fix.ts';
import { STEP_PREFIX, parsePlan } from '../formats/plan-parse.ts';
import { ID_PREFIXES as REWORK_PREFIXES, rework } from '../formats/rework.ts';
import { upgrade } from '../formats/upgrade.ts';
import type { Obj } from '../core/json.ts';
import { payloadText } from '../core/json.ts';
import { own } from '../core/lookup.ts';
import type { Workflow } from './assignment-header.ts';
import { formatHeader } from './assignment-header.ts';
import type { HookEnv } from './hook.ts';
import { SPACE, WORK_FILES, allow, decision, docsPaths, toolInput } from './hook.ts';

const [REWORK_PREFIX] = REWORK_PREFIXES;

/** The agents whose prompt carries an assignment, and the item prefix a step agent is given. '' for a module agent. */
const AGENTS: { [agent: string]: string } = {
  'implement-plan-module': '', 'fix-bug-module': '', 'rework-module': '', 'upgrade-deps-module': '',
  stabilize: STEP_PREFIX.stabilize,
  'red-unit': STEP_PREFIX.redUnit, 'red-integration': STEP_PREFIX.redIntegration, 'red-system': STEP_PREFIX.redSystem,
  'green-unit': STEP_PREFIX.greenUnit, 'green-integration': STEP_PREFIX.greenIntegration,
  'green-system': STEP_PREFIX.greenSystem, 'rework-step': REWORK_PREFIX, 'rework-move': REWORK_PREFIX,
};

const PLAN_AGENTS = ['implement-plan-module', 'stabilize', 'green-unit', 'green-integration', 'green-system'];

/** The agent a failing test class may be handed to in place of a step, and the steps that may own such a class. */
const FAILING_CLASS_AGENT = 'green-system';
const GREEN_PREFIXES = [STEP_PREFIX.greenUnit, STEP_PREFIX.greenIntegration, STEP_PREFIX.greenSystem];

const fail = (why: string): string => `Assignment header could not be derived: ${why}`;

export function validateAgentAssignment(input: Obj, _env: HookEnv): string | null {
  if (payloadText(input.tool_name) !== 'Agent') return null;
  const tool = toolInput(input);
  // Copilot CLI reports its `task` tool as Agent too, with the agent under `agent_type`.
  const agent = payloadText(tool.subagent_type ?? tool.agent_type ?? null).replace(/^.*:/, '');
  if (own(AGENTS, agent) === undefined) return null;

  const { prompt, launchReason } = withoutLaunchReason(payloadText(tool.prompt));
  const inRoot = inRepository(slashed(payloadText(input.cwd)));
  const a = derive(agent, prompt, inRoot);
  const { items, reason } = checkAssignment(agent, prompt, a, inRoot);
  if (reason) return decision('deny', reason);

  const description = payloadText(tool.description).replace(/\n/g, '');
  const header = formatHeader({
    workflow: a.workflow, workFile: a.workFile, items: items.join(' '),
    basis: description || `${agent} assignment`, reason: launchReason,
  });
  return allow({ ...tool, prompt: `${header}\n\n${prompt}` });
}

/** A relaunch names its cause on a `Reason:` first line. It leaves the prompt before anything is derived from it. */
function withoutLaunchReason(given: string): { prompt: string; launchReason: string } {
  const lines = given.split('\n');
  const first = lines.findIndex((l) => /[^ \t]/.test(l));
  const firstLine = lines[first];
  if (!firstLine?.startsWith('Reason: ')) return { prompt: given, launchReason: '' };
  return {
    prompt: lines.filter((_, i) => i !== first).join('\n').replace(/\n+$/, ''),
    launchReason: firstLine.slice('Reason: '.length).replace(new RegExp(`^${SPACE}+|${SPACE}+$`, 'g'), ''),
  };
}

/** A path relative to the repository the hook runs in, made one Node opens. Outside a repository, cwd stands in. */
function inRepository(cwd: string): (path: string) => string {
  const root = slashed(topLevel(cwd) ?? (cwd || '.'));
  return (path) => `${nativeDir(root)}/${path}`;
}

/** The items the header assigns, and why the assignment is denied; '' when it is not. */
function checkAssignment(
  agent: string, prompt: string, a: Derived, inRoot: (path: string) => string,
): { items: string[]; reason: string } {
  let reason = prompt === '' ? fail('the Agent prompt is empty.') : '';
  if (a.workFile !== 'none') {
    if (a.workFile === '') reason = fail('name the work file in the Agent prompt.');
    if (!reason && !a.workFile.startsWith('docs/')) reason = fail('the work file must be under docs/.');
    if (!reason && !isFileAt(inRoot(a.workFile))) reason = fail(`${a.workFile} does not exist.`);
  }

  let items = a.items;
  if (!reason && items.length === 0) {
    // A red agent outside a plan may be a reproduction brief: it is assigned no item. Nor is a failing class
    // no step owns.
    if (agent.startsWith('red-') && a.workflow !== 'implement-plan') items = ['none'];
    else if (a.failingClass) items = ['none'];
    else if (agent === FAILING_CLASS_AGENT) {
      const hint = 'A failing class is handed over on a `Failing class:` line.';
      reason = fail(`no assigned item IDs match ${agent}. ${hint}`);
    } else reason = fail(`no assigned item IDs match ${agent}.`);
  }
  if (!reason && items[0] !== 'none' && a.held) {
    const missing = items.find((id) => !a.held!.has(id));
    if (missing) reason = fail(`${missing} is not an item in ${a.workFile}.`);
  }
  return { items, reason };
}

/** What the prompt assigns: the workflow, the work file, its items, and every item the file holds. */
interface Derived {
  workflow: Workflow;
  /** Relative to the repository; 'none' for a reproduction brief outside any work file, '' when none is named. */
  workFile: string;
  items: string[];
  /** Every item ID the work file holds; null when it does not exist. */
  held: Set<string> | null;
  /** The prompt hands over a failing test class in place of a step: it carries a `Failing class:` line. */
  failingClass: boolean;
}

function derive(agent: string, prompt: string, inRoot: (path: string) => string): Derived {
  const paths = [...new Set(docsPaths(prompt, WORK_FILES))];
  const named = (file: string): string[] => paths.filter((p) => new RegExp(`/(${file})\\.md$`).test(p));
  const steps = (main: string): string[] => (named('steps').length > 0 ? named('steps') : named(main));

  let workflow: Workflow;
  let candidates: string[];
  if (PLAN_AGENTS.includes(agent)) [workflow, candidates] = ['implement-plan', named('plan')];
  else if (agent === 'fix-bug-module') [workflow, candidates] = ['fix-bug', named('fix')];
  else if (agent === 'upgrade-deps-module') [workflow, candidates] = ['upgrade-deps', steps('upgrade')];
  else if (agent.startsWith('rework-')) [workflow, candidates] = ['rework', steps('rework')];
  else if (named('plan').length > 0) [workflow, candidates] = ['implement-plan', named('plan')];
  else if (named('fix').length > 0) [workflow, candidates] = ['fix-bug', named('fix')];
  else {
    candidates = steps('rework|upgrade');
    const [first] = candidates;
    if (first === undefined) {
      return { workflow: 'small-change', workFile: 'none', items: [], held: null, failingClass: false };
    }
    // A steps file's workflow is the main file its task directory holds, not a word in the prompt.
    const task = first.split('/').slice(0, 2).join('/');
    workflow = isFileAt(inRoot(`${task}/upgrade.md`)) ? 'upgrade-deps' : 'rework';
  }

  // A red agent writing a rework copy's cover is assigned the copy steps on its `Steps:` line, and nothing
  // else: a reproduction brief in a rework names steps in prose without covering them.
  const coversCopy = agent.startsWith('red-') && workflow === 'rework';
  const prefix = coversCopy ? REWORK_PREFIX : own(AGENTS, agent);
  // A failing class is owned by a green step of any type, named on the `Steps:` line or not at all: the rest of
  // the prompt names system steps without assigning them.
  const failingClass = agent === FAILING_CLASS_AGENT && labelledLine(prompt.split('\n'), 'failing class') !== undefined;
  let assigned: string[] = [];
  if (failingClass) assigned = GREEN_PREFIXES.flatMap((p) => promptItems(prompt, p, true));
  else if (prefix) assigned = promptItems(prompt, prefix, coversCopy);

  // Of the files named, the first that holds every item the prompt assigns: a shared step may be named
  // after its module's file. Without such a file, the first named.
  const read = candidates.map((file) => ({ file, items: fileItems(workflow, inRoot(file)) }));
  const chosen = (assigned.length > 0 && read.find((r) => r.items && assigned.every((id) => r.items!.held.has(id))))
    || read[0];
  if (!chosen) return { workflow, workFile: '', items: [], held: null, failingClass };
  const items = prefix ? assigned : (chosen.items?.open ?? []);
  return { workflow, workFile: chosen.file, items, held: chosen.items?.held ?? null, failingClass };
}

/**
 * The item IDs a step agent's prompt assigns. A `Steps:` line wins: the rest of the prompt may name other
 * items. Without one, pasted item lines win, even indented or backticked: their `after:` names other items.
 * Without those, any ID in prose counts.
 */
export function promptItems(prompt: string, prefix: string, stepsOnly: boolean): string[] {
  const lines = prompt.split('\n');
  let ids = stepsLine(lines, prefix);
  if (ids.length === 0 && !stepsOnly) {
    const item = new RegExp(`^[ \\t\\v\\f\\r>\`]*- \\[[ x]\\] (${prefix}[0-9]+)([^0-9].*)?$`);
    ids = lines.map((l) => item.exec(l)?.[1] ?? '').filter((id) => id !== '');
  }
  if (ids.length === 0 && !stepsOnly) {
    ids = [...prompt.matchAll(new RegExp(`(?<![A-Za-z0-9_])${prefix}[0-9]{2,}(?![A-Za-z0-9_])`, 'g'))].map((m) => m[0]);
  }
  return [...new Set(ids)];
}

/**
 * What follows the label on the first line that starts with it: `Steps: RU01`. The line may be bulleted, bold
 * either side of the colon, and in any letter case. Undefined when no line carries the label.
 */
function labelledLine(lines: string[], label: string): string | undefined {
  const words = label.split(' ').join(`${SPACE}+`);
  const head = new RegExp(`^[ \\t\\v\\f\\r>]*([-*]${SPACE}+)?(\\*\\*)?${words}(:\\*\\*|\\*\\*:|:)(.*)$`, 'i');
  return lines.map((l) => head.exec(l)?.[4]).find((r) => r !== undefined);
}

/** The IDs on the first `Steps:` line. A range lists every ID in it; one more than 500 wide is ignored. */
function stepsLine(lines: string[], prefix: string): string[] {
  const rest = labelledLine(lines, 'steps');
  if (rest === undefined) return [];
  const one = new RegExp(`^${prefix}[0-9][0-9]+$`);
  const range = new RegExp(`^${prefix}([0-9][0-9]+)-${prefix}([0-9][0-9]+)$`);
  const ids: string[] = [];
  for (const token of rest.replace(/–/g, '-').replace(/[ \t]*-[ \t]*/g, '-').split(/[^A-Za-z0-9-]+/)) {
    const [, from, to] = range.exec(token) ?? [];
    if (from !== undefined && to !== undefined) {
      // A range wider than any plan's group is a typo, ignored like any other token the line does not hold.
      if (Number(to) - Number(from) > 500) continue;
      for (let k = Number(from); k <= Number(to); k++) ids.push(prefix + String(k).padStart(from.length, '0'));
    } else if (one.test(token)) {
      ids.push(token);
    }
  }
  return ids;
}

/**
 * The items a work file holds, read with its format's reader, and those still open. An abandoned or kept-back
 * item is not open. null when the file cannot be read.
 */
function fileItems(workflow: Workflow, path: string): { held: Set<string>; open: string[] } | null {
  let lines: string[];
  try {
    lines = cleanLines(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  const source = { name: path, lines };
  const all: { id: string; done: boolean; closed: boolean }[] = workflow === 'implement-plan'
    ? parsePlan(source, null).items.map((i) => ({ id: i.id, done: i.done, closed: i.abandoned || i.keptBack }))
    : parseChecklist(specOf(workflow), source, null).steps
      .map((s) => ({ id: s.id, done: s.ticked, closed: s.abandoned || s.keptBack }));
  return { held: new Set(all.map((i) => i.id)), open: all.filter((i) => !i.done && !i.closed).map((i) => i.id) };
}

function specOf(workflow: Workflow): FormatSpec {
  if (workflow === 'fix-bug') return fix.spec;
  if (workflow === 'upgrade-deps') return upgrade.spec;
  return rework.spec;
}
