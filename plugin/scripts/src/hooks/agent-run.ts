// Locating a stopped agent's run: its host, its transcript, its prompt and the task it worked on.
// docs/cost-recording.md, "How an agent is attributed", says how the task is found.

import { readdirSync } from 'node:fs';
import { linesOfFile } from '../core/files.ts';
import { gitDir, topLevel } from '../core/git.ts';
import { reason } from '../core/io.ts';
import type { Obj } from '../core/json.ts';
import { jsonLines, payloadText } from '../core/json.ts';
import { isFileAt, nativePath, slashed } from '../core/paths.ts';
import { readMapping } from '../core/session-map-file.ts';
import type { Header } from './assignment-header.ts';
import { parseHeader } from './assignment-header.ts';
import type { Host } from './agent-host.ts';
import { detectHost } from './agent-host.ts';
import type { HookEnv } from './hook.ts';
import { WORK_FILES, docsPaths, firstTask, trimmed } from './hook.ts';

/** A plan's path, with the task directory it sits in captured: "docs/4-widget/module-a/plan.md". */
const TASK_OF_PLAN = /^(docs\/[0-9]+-[A-Za-z0-9._-]+)\/.*$/;

/** The stopped agent, its transcript, and the task it worked on. */
export interface Run {
  id: string;
  session: string;
  /** The bare name of the plugin's agent. */
  agent: string;
  /** '' when the agent is no agent's child. */
  parent: string;
  /** The model Claude Code's metadata names; '' on Copilot CLI. */
  metaModel: string;
  host: Host;
  rows: Obj[];
  prompt: string;
  header: Header;
  /** The plan the agent worked on; '' when the prompt names none. */
  plan: string;
  task: string;
  root: string;
}

/** The run a stop payload describes; null when it is no framework agent's, or no task can be found for it. */
export function locateRun(input: Obj, env: HookEnv): Run | null {
  const get = (key: string): string => trimmed(payloadText(input[key]));
  const id = get('agent_id');
  const session = get('session_id');
  if (get('agent_type') === '' || id === '' || session === '') return null;
  const agentTranscript = nativePath(slashed(get('agent_transcript_path')));
  const cwd = slashed(get('cwd'));
  const sessionLog = nativePath(slashed(get('transcript_path')));

  const host = detectHost(agentTranscript, sessionLog);
  const transcript = host.transcript(agentTranscript, sessionLog);
  if (!isFileAt(transcript)) return null;

  // Only framework agents are recorded: the type, with any leading `<plugin>:` stripped, names a file under
  // agents/. The bare name is what gets recorded.
  const agent = frameworkAgent(env.pluginRoot, get('agent_type'));
  if (agent === null) return null;

  const { parent, metaModel } = host.parent(input, transcript, id, session);

  let rows: Obj[];
  try {
    rows = jsonLines(linesOfFile(transcript));
  } catch (e) {
    env.warn(`recorded nothing: agent ${id}: transcript not read: ${reason(e)}`);
    return null;
  }
  const prompt = host.prompt(rows, id);

  const gitDirectory = gitDir(cwd);
  if (gitDirectory === null) return null;
  const mapped = readMapping(gitDirectory, session)?.task ?? '';
  const plan = planOf(prompt, mapped);
  const named = plan ? plan.replace(TASK_OF_PLAN, '$1') : firstTask(prompt);
  const task = named || mapped;
  if (task === '') return null;
  const root = topLevel(cwd);
  if (root === null || root === '') return null;
  return { id, session, agent, parent, metaModel, host, rows, prompt, header: parseHeader(prompt), plan, task, root };
}

/** The agent's bare name when it is one of the plugin's agents/*.md, its `<plugin>:` prefix taken off; else null. */
function frameworkAgent(pluginRoot: string, type: string): string | null {
  let names: string[];
  try {
    names = readdirSync(nativePath(`${pluginRoot}/agents`)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
  } catch {
    return null;
  }
  const bare = type.includes(':') ? type.slice(type.indexOf(':') + 1) : type;
  return names.find((n) => n === type || n === bare) ?? null;
}

/**
 * The plan the agent worked on: of the work files its prompt names, the first under the session's mapped task,
 * else the first. '' when it names none.
 */
export function planOf(prompt: string, mapped: string): string {
  const plans = docsPaths(prompt, WORK_FILES);
  return (mapped !== '' ? plans.find((p) => p.startsWith(`${mapped}/`)) : undefined) ?? plans[0] ?? '';
}
