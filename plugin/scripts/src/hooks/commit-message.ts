// PreToolUse hook on Bash and PowerShell: refuses a `git commit` whose message names an id from one of the
// framework's files - a plan step, a decision, a finding, a run-log entry, a backlog row. Those documents are
// archived once the work lands, so an id in a commit message stops resolving the moment a reader meets it.

import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { nativePath } from '../core/paths.ts';
import { linesOf } from '../core/lines.ts';
import { LOG_PREFIXES } from '../core/checklist.ts';
import { ID_PREFIXES as DESIGN_PREFIXES } from '../formats/design-parse.ts';
import { ID_PREFIXES as FINDINGS_PREFIXES } from '../formats/findings-parse.ts';
import { ID_PREFIXES as FIX_PREFIXES } from '../formats/fix.ts';
import { ID_PREFIXES as PLAN_PREFIXES } from '../formats/plan-parse.ts';
import { ID_PREFIXES as REWORK_PREFIXES } from '../formats/rework.ts';
import { ID_PREFIXES as UPGRADE_PREFIXES } from '../formats/upgrade.ts';

import type { Obj } from '../core/json.ts';
import { payloadText } from '../core/json.ts';
import type { HookEnv } from './hook.ts';
import { SPACE, decision, raw, toolInput } from './hook.ts';

/** The backlog's row prefixes. No script reads the backlog, so they are written here. */
const BACKLOG_PREFIXES = ['BB', 'BR', 'BT', 'BP'];

/**
 * An id from one of the framework's files - a prefix one of them defines, then at least two digits - and nothing
 * else. Case-sensitive on purpose: "rq01" is not an id.
 */
const ID = new RegExp(`^(${[
  ...PLAN_PREFIXES, ...DESIGN_PREFIXES, ...LOG_PREFIXES, ...FINDINGS_PREFIXES, ...BACKLOG_PREFIXES,
  ...FIX_PREFIXES, ...REWORK_PREFIXES, ...UPGRADE_PREFIXES,
].join('|')})[0-9]{2,}$`);

/** A `git commit`, as a command word, optionally `git -C <dir> commit`. Any case. */
const COMMIT = new RegExp(`(^|[;&|]${SPACE}*)git(${SPACE}+-C${SPACE}+[^ \\t\\n\\v\\f\\r]+)?${SPACE}+commit\\b`, 'i');

/** -m / --message with a quoted value, with or without a space before the quote; -m may end a run of flags (-am). */
const QUOTED = [/(-[a-zA-Z]*m|--message)[ \t]*=?[ \t]*'([^']*)'/g, /(-[a-zA-Z]*m|--message)[ \t]*=?[ \t]*"([^"]*)"/g];
/** An unquoted --message=word or -m word. */
const UNQUOTED = /(-[a-zA-Z]*m|--message=)[ \t]*([^ \t"'-][^ \t]*)/g;
/** -F <file> / --file <file> / --file=<file>. */
const FILE = /(-F|--file)[ \t]*=?[ \t]*([^ \t]+)/g;

export function denyPlanStepInCommitMessage(input: Obj, _env: HookEnv): string | null {
  const command = raw(toolInput(input).command);
  if (command === '') return null;
  const cwd = payloadText(input.cwd);
  const ids = commitMessageIds(command, (f) => readMessageFile(f, cwd));
  if (ids.length === 0) return null;
  return decision('deny', 'A commit message names no plan step, design entry, finding or backlog row, and this one '
    + `names ${ids.join(', ')}. An id belongs to a document that is archived once the work lands, so the message `
    + 'stops resolving the moment it would be read. Say what the commit does instead. See '
    + "skills/plan-task/SKILL.md, 'An ID never leaves those places'.");
}

/** The lines of a message file, read relative to the cwd; null when there is no such file. */
function readMessageFile(file: string, cwd: string): string[] | null {
  const path = nativePath(isAbsolute(file) || /^[A-Za-z]:\//.test(file) ? file : `${cwd || '.'}/${file}`);
  try {
    return linesOf(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * The framework ids a commit command's message names, each once, in the order met. Only the message is
 * searched: a pathspec may legitimately name a plan file. `readFile` gives a message file's lines.
 */
export function commitMessageIds(command: string, readFile: (file: string) => string[] | null): string[] {
  const lines = command.split('\n');
  if (!lines.some((l) => COMMIT.test(l))) return [];

  const messages: string[] = [];
  // A quoted message may run over several lines.
  for (const re of QUOTED) for (const [, , message] of command.matchAll(re)) if (message) messages.push(message);
  for (const line of lines) for (const [, , message] of line.matchAll(UNQUOTED)) if (message) messages.push(message);
  for (const line of lines) {
    for (const [, , name] of line.matchAll(FILE)) {
      const file = name?.replace(/["']/g, '');
      if (file !== undefined && file !== '-') messages.push(...(readFile(file) ?? []));
    }
  }
  // A heredoc, or a PowerShell here-string (@'...'@ or @"..."@): everything after the first line is the message.
  if (/<<|@['"]/.test(command)) messages.push(...lines.slice(1));

  // Split at every character an id cannot contain, so two ids one space apart are both seen.
  const words = messages.flatMap((m) => m.split(/[^A-Za-z0-9_]/));
  return [...new Set(words.filter((w) => ID.test(w)))];
}
