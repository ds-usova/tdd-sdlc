// The `hook` entry of sdlc.mjs: `node sdlc.mjs hook <name>`, the payload on stdin. Each
// scripts/hooks/<name>.sh is a shim that runs this with its own name, and hooks/hooks.json names the shims.
//
// A hook never breaks the session: whatever goes wrong, it says so on stderr, prints no decision and exits 0.

import { readFileSync } from 'node:fs';
import { reason } from '../core/io.ts';
import { pluginRoot } from '../core/paths.ts';
import { offsetOf } from '../core/time.ts';
import { isObject, parseJson } from '../core/json.ts';
import { own } from '../core/lookup.ts';
import { recordAgentCost } from './agent-cost.ts';
import { allowPluginScripts } from './allow-scripts.ts';
import { denyArchiveWithStubs } from './archive.ts';
import { validateAgentAssignment } from './assignment.ts';
import { denyPlanStepInCommitMessage } from './commit-message.ts';
import type { Hook, HookEnv, ScriptResult } from './hook.ts';
import { mapSessionToTask } from './session-map.ts';

export const HOOKS: { [name: string]: Hook } = {
  'validate-agent-assignment': validateAgentAssignment,
  'deny-plan-step-in-commit-message': denyPlanStepInCommitMessage,
  'deny-archive-with-stubs': denyArchiveWithStubs,
  'map-session-to-task': mapSessionToTask,
  'allow-plugin-scripts': allowPluginScripts,
  'record-agent-cost': recordAgentCost,
};

/** Runs one hook on a payload: the line to print, or null. A payload that is no JSON object decides nothing. */
export function runHook(name: string, payload: string, env: HookEnv): string | null {
  const hook = own(HOOKS, name);
  if (!hook) throw new Error(`unknown hook '${name}' - one of ${Object.keys(HOOKS).join(', ')}`);
  const input = parseJson(payload);
  return isObject(input) ? hook(input, env) : null;
}


/** Where a hook's payload comes from and its output goes. Tests pass their own. */
export interface HookStreams {
  /** The whole payload. */
  read(): string;
  out(text: string): void;
  err(text: string): void;
}

const PROCESS: HookStreams = {
  read: () => readFileSync(0, 'utf8'),
  out: (text) => { process.stdout.write(text); },
  err: (text) => { process.stderr.write(text); },
};

/** The real process: stdin, stdout, stderr and the environment. Always exits 0. */
export function hookMain(name: string, script: (argv: string[], cwd: string) => ScriptResult, streams = PROCESS): number {
  try {
    let payload = '';
    try {
      payload = streams.read();
    } catch (e) {
      // Windows reports a stdin closed before any payload as end of file: no payload, nothing to say.
      if ((e as { code?: string }).code !== 'EOF') throw e;
    }
    const env: HookEnv = {
      pluginRoot: pluginRoot(), vars: process.env, now: () => new Date(), offset: () => offsetOf(new Date()), script,
      warn: (what) => { streams.err(`tdd-sdlc: the ${name} hook ${what}\n`); },
    };
    const line = runHook(name, payload, env);
    if (line !== null) streams.out(`${line}\n`);
  } catch (e) {
    streams.err(`tdd-sdlc: the ${name} hook failed and decided nothing: ${reason(e)}\n`);
  }
  return 0;
}
