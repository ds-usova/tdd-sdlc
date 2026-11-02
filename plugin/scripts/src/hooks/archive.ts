// PreToolUse hook on Bash and PowerShell: refuses to move a task directory into docs/implemented/ while a file
// the task's stabilization stubbed still carries the stub marker. The check itself is `plan stubs`, run per
// plan log the directory holds; this hook only recognises the archive command and turns the verdict into a deny.

import { readdirSync } from 'node:fs';
import { isDirAt, isFileAt, nativeDir, slashed } from '../core/paths.ts';
import type { Obj } from '../core/json.ts';
import { payloadText } from '../core/json.ts';
import type { HookEnv } from './hook.ts';
import { SPACE, decision, raw, toolInput } from './hook.ts';

/** `mv`, `git mv` or PowerShell's `Move-Item` (`move`, `mi`) as a command word. PowerShell ignores case. */
const MOVE = new RegExp(`(^|[;&|]${SPACE}*)((git${SPACE}+)?mv|move-item|move|mi)${SPACE}`, 'i');
const INTO_ARCHIVE = new RegExp(`docs\\/implemented(\\/|${SPACE}|$)`);
const INDENT = new RegExp(`^${SPACE}+`);
/** A task directory, absolute or not: docs/<n>-<name>. */
const TASK_DIR = /(^|\/)docs\/[0-9]+-[^/]+\/?$/;

export function denyArchiveWithStubs(input: Obj, env: HookEnv): string | null {
  // PowerShell on Windows may name paths with backslashes; every path is matched as a POSIX one.
  const command = slashed(raw(toolInput(input).command));
  const sources = archivedTasks(command);
  if (sources.length === 0) return null;

  const cwd = nativeDir(payloadText(input.cwd));
  const dir = isDirAt(cwd) ? cwd : '.';
  const at = (path: string): string =>
    (path.startsWith('/') || /^[A-Za-z]:/.test(path) ? nativeDir(path) : `${dir}/${path}`);
  const problems: string[] = [];
  for (const src of sources) {
    if (!isDirAt(at(src))) continue;
    for (const log of planLogs(at(src), src)) {
      const plan = `${log.slice(0, log.lastIndexOf('/'))}/plan.md`;
      if (!isFileAt(at(plan))) continue;
      // One indented line per file still carrying the marker, prefixed with the log it was recorded in.
      const r = env.script(['plan', 'stubs', '--file', plan, '--log', log], dir);
      // Only 1 says a marker is left. Any other code, a crash's 70 among them, is no verdict.
      if (r.code !== 1) continue;
      for (const line of [...r.out, ...r.err]) {
        if (INDENT.test(line)) problems.push(`${log}: ${line.replace(INDENT, '')}`);
      }
    }
  }
  if (problems.length === 0) return null;
  const detail = problems.join(';').replace(/;/g, '; ');
  return decision('deny', 'The task is not finished: a method stabilization stubbed still carries its stub marker, '
    + `so it was never implemented — ${detail}. Implement it, or remove the marker where the method is deliberately `
    + 'left as a stub, then archive. See templates/stabilizing.md.');
}

/**
 * The task directories an archive command moves into docs/implemented/: every argument that looks like one.
 * Anything else - a commit, a build, a move of some other file - is no archive.
 */
export function archivedTasks(command: string): string[] {
  const lines = command.split('\n');
  if (!lines.some((l) => MOVE.test(l)) || !lines.some((l) => INTO_ARCHIVE.test(l))) return [];
  return command.split(/[ \t\n]/).map((w) => w.replace(/["']/g, ''))
    .filter((w) => TASK_DIR.test(w) && !w.includes('docs/implemented/'));
}

/** Every plan-log.md in a task directory and one level below, sorted; named from `name`, as the command wrote it. */
function planLogs(dir: string, name: string): string[] {
  const base = name.replace(/\/+$/, '');
  const found: string[] = [];
  const list = (rel: string): { name: string; file: boolean; dir: boolean }[] => {
    try {
      return readdirSync(rel === '' ? dir : `${dir}/${rel}`, { withFileTypes: true })
        .map((e) => ({ name: e.name, file: e.isFile(), dir: e.isDirectory() }));
    } catch {
      return [];
    }
  };
  for (const e of list('')) {
    if (e.file && e.name === 'plan-log.md') found.push(`${base}/plan-log.md`);
    if (!e.dir) continue;
    for (const f of list(e.name)) if (f.file && f.name === 'plan-log.md') found.push(`${base}/${e.name}/plan-log.md`);
  }
  return found.sort();
}
