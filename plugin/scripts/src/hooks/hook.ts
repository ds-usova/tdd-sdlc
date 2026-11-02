// What every hook shares: the payload it reads, the decision it prints, and the world it may touch.
//
// A hook never breaks the session. It prints a decision or nothing, and always exits 0.

import { slashed } from '../core/paths.ts';
import type { Json, Obj } from '../core/json.ts';
import { isObject, str, toJson } from '../core/json.ts';

/** What one of the plugin's scripts printed, line by line. */
export interface ScriptResult {
  code: number;
  out: string[];
  err: string[];
}

/** What a hook may reach beyond its payload. Tests pass their own. */
export interface HookEnv {
  /** The plugin's root: agents/ and scripts/ are under it. */
  pluginRoot: string;
  vars: { [name: string]: string | undefined };
  now(): Date;
  /** The machine's UTC offset now: a sign, two digits of hours, two of minutes. "+0200". */
  offset(): string;
  /** Runs `<script> <command> [args]` in `cwd` and returns what it printed. */
  script(argv: string[], cwd: string): ScriptResult;
  /** Says one line on stderr, after "tdd-sdlc: the <name> hook ". The hook goes on. */
  warn(what: string): void;
}

/** A hook: the payload in, the line it prints out, or null to print nothing. */
export type Hook = (input: Obj, env: HookEnv) => string | null;

/** The field as given, trailing newlines dropped: for a command, whose carriage returns matter. */
export function raw(v: Json | undefined): string {
  return str(v).replace(/\n+$/, '');
}

/** A PreToolUse decision with its reason, as one line of JSON. */
export function decision(permission: 'allow' | 'deny', reason: string): string {
  return toJson({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse', permissionDecision: permission, permissionDecisionReason: reason,
    },
  });
}

/** A PreToolUse allow that runs the tool with its input replaced, as one line of JSON. */
export function allow(updatedInput: Obj): string {
  return toJson({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput },
  });
}

export const SPACE = '[ \\t\\n\\v\\f\\r]';

/** The prefix the Copilot host file runs a script through on Windows. */
export const GIT_RUN = "git -c alias.run-script='!bash' run-script ";

/** Where Copilot CLI keeps its files: $COPILOT_HOME, else ~/.copilot. */
export function copilotHome(env: HookEnv): string {
  return env.vars.COPILOT_HOME || `${env.vars.HOME ?? ''}/.copilot`;
}

/** Every path a text names to docs/<n>-<name>/…/<file>.md, for the files given, in order, repeats kept. */
export function docsPaths(text: string, files: string): string[] {
  const re = new RegExp(`(^|[^A-Za-z0-9_])docs/[0-9]+-[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/(${files})\\.md`, 'gm');
  return [...slashed(text).matchAll(re)].map((m) => m[0].slice(m[0].lastIndexOf('docs/')));
}

/** The first task directory a text names, docs/<n>-<name>; '' when none. docs/implemented/… is no task. */
export function firstTask(text: string): string {
  const m = /(^|[^A-Za-z0-9_])docs\/[0-9]+-[A-Za-z0-9._-]+/m.exec(slashed(text));
  return m ? m[0].slice(m[0].lastIndexOf('docs/')) : '';
}

/** The work files an assignment can name. */
export const WORK_FILES = 'plan|fix|steps|rework|upgrade|bug';


/** The tool input of a payload: an object, or an empty one. */
export function toolInput(input: Obj): Obj {
  return isObject(input.tool_input) ? input.tool_input : {};
}

export function trimmed(s: string): string {
  return s.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
}
