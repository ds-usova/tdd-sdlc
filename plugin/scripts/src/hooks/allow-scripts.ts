// PreToolUse hook on Bash: allows a call to one of this plugin's format scripts without a prompt, when the user
// turned on `allowScripts` in /config, or, on Copilot CLI, which has no plugin options, in the user's own
// tdd-sdlc.json. Off, it is silent and the call prompts as usual.
//
// It allows only a single command - optional `bash` or the git alias the Copilot host file names, the absolute
// script path quoted or not, plain arguments inside the project, run from inside the project - whose script
// resolves to this plugin's own scripts/<name>/<name>.sh. `design.sh approve`, `cost.sh refresh-pricing` and a
// `wontfix` closing a finding are never allowed. Anything else is left to the user's own rules: the hook says
// nothing, it never denies.

import { existsSync, readFileSync } from 'node:fs';
import { topLevel } from '../core/git.ts';
import { canonical, isFileAt, nativePath } from '../core/paths.ts';
import { isScript } from '../core/scripts.ts';

import type { Obj } from '../core/json.ts';
import { field, parseJson, payloadText } from '../core/json.ts';
import type { HookEnv } from './hook.ts';
import { GIT_RUN, copilotHome, decision, raw, toolInput } from './hook.ts';

/**
 * Shell syntax: one command only, and no glob, since an older bash expands `.?` to `..`. A trailing `2>&1` is
 * the one construct let through; it is taken off before this is checked.
 */
const SHELL = /[;&|<>$`(){}\\*?[\]\n\r]/;

/** PowerShell takes typographic quotes for quotes and Unicode spaces for spaces: either would hide a word. */
const POWERSHELL_QUOTE_OR_SPACE = /[\u2018-\u201e\u00a0\u0085\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;

/** Text outside ASCII, which a path or an argument may hold as it is. */
const NON_ASCII = /[^\x00-\x7f]/g;

const PLAIN_PATH = /^[A-Za-z0-9._/: -]*$/;

/** The plain characters of the arguments: no shell, PowerShell (`@`, `#`) or cmd syntax. */
const PLAIN_ARGS = /^[A-Za-z0-9._/:=,+ -]*$/;

/** An argument that reaches outside the project: `..`, an absolute or home path, zsh's `=cmd`, a drive. */
const OUTSIDE = /\.\.|^\/|^~|^=|^[A-Za-z]:|=\/|=~|=[A-Za-z]:/;

export function allowPluginScripts(input: Obj, env: HookEnv): string | null {
  const command = raw(toolInput(input).command);
  const cwd = payloadText(input.cwd);
  if (command === '' || cwd === '' || !env.vars.CLAUDE_PROJECT_DIR) return null;
  if (!optionOn(env)) return null;

  // The command runs where the Bash tool stands, which a `cd` may have moved out of the project.
  const project = resolved(env.vars.CLAUDE_PROJECT_DIR);
  const here = resolved(cwd);
  if (project === null || here === null || !inside(here, project)) return null;

  const call = scriptCall(command);
  if (call === null) return null;
  // Git runs the alias from the repository's top level, so that must be inside the project too.
  if (call.viaGit) {
    const top = topLevel(here);
    const topResolved = top === null ? null : resolved(top);
    if (topResolved === null || !inside(topResolved, project)) return null;
  }
  // The script's directory must be this plugin's own: both resolved, so C:/x and /c/x compare equal.
  const root = resolved(env.pluginRoot);
  const scriptDir = resolved(call.path.slice(0, call.path.lastIndexOf('/')) || '/');
  if (root === null || scriptDir !== `${root}/scripts/${call.name}` || !isFileAt(nativePath(call.path))) return null;
  return decision('allow', `tdd-sdlc: ${call.name}.sh, allowed by the plugin's allowScripts setting`);
}

/**
 * The option decides wherever the host has one. Copilot CLI has none, so the user's own file stands in,
 * outside every project.
 */
function optionOn(env: HookEnv): boolean {
  const option = env.vars.CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS ?? '';
  if (option !== '') return option === 'true';
  if (!env.vars.COPILOT_CLI) return false;
  try {
    return field(parseJson(readFileSync(nativePath(`${copilotHome(env)}/tdd-sdlc.json`), 'utf8')), 'allowScripts') === true;
  } catch {
    return false;
  }
}

/** One plugin script call, as the command writes it. */
interface ScriptCall {
  /** The script's path, absolute. */
  path: string;
  /** Its name: plan, design, … */
  name: string;
  /** Run through the Copilot host file's git alias. */
  viaGit: boolean;
}

/**
 * The script a command calls, when the command is a single call of one of the plugin's scripts by an absolute,
 * plain path, with plain arguments that stay inside the project, and is neither a human gate nor a network
 * call. null for anything else. Reads nothing: where the path leads is checked by the caller.
 */
export function scriptCall(command: string): ScriptCall | null {
  const c = command.endsWith(' 2>&1') ? command.slice(0, -' 2>&1'.length) : command;
  if (SHELL.test(c) || POWERSHELL_QUOTE_OR_SPACE.test(c)) return null;

  const viaGit = c.startsWith(GIT_RUN);
  const rest = viaGit ? c.slice(GIT_RUN.length) : c.startsWith('bash ') ? c.slice('bash '.length) : c;
  let path: string;
  let args: string;
  const quote = rest[0];
  if (quote === '"' || quote === "'") {
    const end = rest.indexOf(quote, 1);
    if (end < 0) return null;
    path = rest.slice(1, end);
    args = rest.slice(end + 1);
  } else {
    path = rest.replace(/ .*/s, '');
    args = rest.slice(path.length);
  }
  if (args !== '' && !args.startsWith(' ')) return null;

  const file = path.slice(path.lastIndexOf('/') + 1);
  const name = file.replace(/\.sh$/, '');
  if (!isScript(name) || file !== `${name}.sh`) return null;
  if (!/^(\/|[A-Za-z]:\/)/.test(path)) return null;
  // The path itself, not only the directory it resolves to: no `..`, and plain characters or text outside ASCII.
  if (path.includes('..') || !PLAIN_PATH.test(path.replace(NON_ASCII, ''))) return null;

  if (!PLAIN_ARGS.test(args.replace(/["']/g, '').replace(NON_ASCII, ''))) return null;
  // Windows PowerShell splits an unquoted word at a comma, so a comma is plain only inside quotes.
  if (args.replace(/"[^"]*"/g, '').replace(/'[^']*'/g, '').includes(',')) return null;
  const words = args.replace(/["']/g, '').split(/[ \t\n]+/).filter((w) => w !== '');
  // A human gate and a network call stay with the user, and so does any argument that reaches outside the project.
  if ((name === 'design' && words[0] === 'approve') || (name === 'cost' && words[0] === 'refresh-pricing')) return null;
  for (const w of words) {
    if (OUTSIDE.test(w)) return null;
    if (name === 'findings' && (w === 'wontfix' || w.endsWith('=wontfix'))) return null;
  }
  return { path, name, viaGit };
}

/**
 * A directory in its canonical spelling, whether it was reached as C:/X, /c/x or a mount such as /tmp. null when
 * it does not exist.
 */
function resolved(dir: string): string | null {
  return existsSync(nativePath(dir)) ? canonical(dir) : null;
}

function inside(dir: string, project: string): boolean {
  return `${dir}/`.startsWith(`${project}/`);
}
