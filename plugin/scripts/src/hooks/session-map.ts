// PreToolUse hook on Bash and PowerShell: maps the session to the task directory a framework script call names.
// The cost report reads the mapping to find the session's transcript and the window it worked on the task.
// The stop hook reads it for the task when an agent's prompt names none.

import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { gitDir } from '../core/git.ts';
import { readMapping, sessionsDir, writeMapping } from '../core/session-map-file.ts';
import { slashed } from '../core/paths.ts';
import { utcStamp } from '../core/time.ts';
import { SCRIPTS } from '../core/scripts.ts';
import type { Obj } from '../core/json.ts';
import { payloadText } from '../core/json.ts';
import type { HookEnv } from './hook.ts';
import { GIT_RUN, SPACE, copilotHome, firstTask, raw, toolInput, trimmed } from './hook.ts';

/**
 * A framework script (every one in SCRIPTS, as docs/cost-recording.md lists them) invoked as a command word, with any leading path, quoted or not, after `bash`, `sh` or an env
 * assignment or none. A file merely named in an argument does not count.
 */
const SCRIPT_CALL = new RegExp(
  `(^|[;&|])${SPACE}*(([A-Za-z_][A-Za-z0-9_]*=[^ \\t\\n\\v\\f\\r]*|bash|sh)${SPACE}+)*["']?`
  + `("[^"]*/|'[^']*/|[^ \\t\\n\\v\\f\\r"']*/)?(${SCRIPTS.join('|')})\\.sh["']?(${SPACE}|$)`,
);

/** A mapping older than this many days is removed. */
const KEEP_DAYS = 30;

export function mapSessionToTask(input: Obj, env: HookEnv): string | null {
  const session = trimmed(payloadText(input.session_id));
  const task = mappedTask(trimmed(raw(toolInput(input).command)));
  if (task === '' || session === '') return null;

  let transcript = trimmed(payloadText(input.transcript_path));
  // Copilot CLI names no transcript. Its session's events.jsonl stands in, where Copilot keeps it.
  if (transcript === '' && env.vars.COPILOT_CLI) {
    transcript = `${copilotHome(env)}/session-state/${session}/events.jsonl`;
  }
  const git = gitDir(slashed(trimmed(payloadText(input.cwd))));
  if (git === null) return null;

  // The first call's time is kept across calls; the rest is rewritten.
  const now = utcStamp(env.now());
  const first = readMapping(git, session)?.first ?? '';
  const mapping = { task, transcript: slashed(transcript), first: first || now, latest: now, offset: env.offset() };
  if (!writeMapping(git, session, mapping)) return null;
  prune(sessionsDir(git), env.now());
  return null;
}

/**
 * The task directory a command maps the session to: the first docs/<n>-<name> it names, when it calls a
 * framework script. '' otherwise. docs/implemented/<n>-<name> names no task: an archived task maps nothing.
 */
export function mappedTask(command: string): string {
  // A line end separates commands, as `;` does.
  const c = slashed(command.replace(/\t/g, ' ').replace(/[\n\r]/g, ';')).split(GIT_RUN).join('bash ');
  return SCRIPT_CALL.test(c) ? firstTask(c) : '';
}

function prune(dir: string, now: Date): void {
  try {
    for (const name of readdirSync(dir)) {
      const path = `${dir}/${name}`;
      const s = statSync(path);
      if (s.isFile() && Math.floor((now.getTime() - s.mtimeMs) / 86_400_000) > KEEP_DAYS) unlinkSync(path);
    }
  } catch { /* pruning is best effort */ }
}
