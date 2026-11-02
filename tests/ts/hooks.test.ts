// The hooks as functions: a payload in, the decision or the file they write out. tests/ts/cases/hooks.test.ts and
// tests/ts/cases/cost.test.ts run the same hooks on fixture repositories.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { active, span } from '../../plugin/scripts/src/core/time.ts';
import { agentUsage, copilotUsage } from '../../plugin/scripts/src/core/transcript.ts';
import { recordAgentCost } from '../../plugin/scripts/src/hooks/agent-cost.ts';
import { costLine } from '../../plugin/scripts/src/hooks/agent-cost-line.ts';
import { agentPrompt, claudeCode } from '../../plugin/scripts/src/hooks/agent-host.ts';
import type { Run } from '../../plugin/scripts/src/hooks/agent-run.ts';
import { planOf } from '../../plugin/scripts/src/hooks/agent-run.ts';
import { parseHeader } from '../../plugin/scripts/src/hooks/assignment-header.ts';
import { allowPluginScripts, scriptCall } from '../../plugin/scripts/src/hooks/allow-scripts.ts';
import { archivedTasks, denyArchiveWithStubs } from '../../plugin/scripts/src/hooks/archive.ts';
import { promptItems, validateAgentAssignment } from '../../plugin/scripts/src/hooks/assignment.ts';
import { commitMessageIds, denyPlanStepInCommitMessage } from '../../plugin/scripts/src/hooks/commit-message.ts';
import type { Obj } from '../../plugin/scripts/src/core/json.ts';
import { field } from '../../plugin/scripts/src/core/json.ts';
import type { HookEnv, ScriptResult } from '../../plugin/scripts/src/hooks/hook.ts';
import type { HookStreams } from '../../plugin/scripts/src/hooks/run.ts';
import { HOOKS, hookMain, runHook } from '../../plugin/scripts/src/hooks/run.ts';
import { mapSessionToTask, mappedTask } from '../../plugin/scripts/src/hooks/session-map.ts';
import { captured } from '../../plugin/scripts/src/main.ts';
import { ROOT, TESTS } from './helpers.ts';
import { repo, tempDir } from './support/repo.ts';

const PLUGIN = join(ROOT, 'plugin').replace(/\\/g, '/');

/** A fresh directory made a git repository, with forward slashes in its path. */
function emptyRepo(): string {
  const dir = tempDir();
  repo(dir);
  return dir;
}

function put(dir: string, path: string, text: string): void {
  mkdirSync(join(dir, path, '..'), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function env(over: Partial<HookEnv> = {}): HookEnv {
  return {
    pluginRoot: PLUGIN, vars: {}, now: () => new Date('2026-09-08T14:00:00Z'), offset: () => '+0200',
    script: captured, warn: () => {}, ...over,
  };
}

function hookOutput(line: string | null): Obj | null {
  return line === null ? null : (JSON.parse(line) as { hookSpecificOutput: Obj }).hookSpecificOutput;
}

// ---------------------------------------------------------------- the assignment hook

/** A repository holding the hooks fixture's plan, a rework module's steps file and a shared one. */
function assignmentRepo(): string {
  const dir = emptyRepo();
  cpSync(join(TESTS, 'fixtures', 'hooks', 'good'), dir, { recursive: true });
  cpSync(join(TESTS, 'fixtures', 'rework', 'good', 'docs', '3-widget', 'mod', 'steps.md'),
    join(dir, 'docs', '7-rework', 'module-a', 'steps.md'));
  put(dir, 'docs/7-rework/shared/steps.md', '# Steps\n\n**Format:** 2\n\n## Steps\n\n- [ ] WK07 · stabilize · widen it\n');
  return dir;
}

function agent(dir: string, type: string, prompt: string): Obj | null {
  return hookOutput(validateAgentAssignment(
    { tool_name: 'Agent', tool_input: { subagent_type: type, description: 'basis', prompt, mode: 'sync' }, cwd: dir }, env()));
}

function header(out: Obj | null): string[] {
  return String(((out?.updatedInput ?? {}) as Obj).prompt ?? '').split('\n');
}

test('an implementation agent gets the header: workflow, work file, its items, the basis', () => {
  const out = agent(assignmentRepo(), 'tdd-sdlc:stabilize', 'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize');
  assert.equal(out?.permissionDecision, 'allow');
  assert.deepEqual(header(out).slice(0, 5), [
    'Workflow: implement-plan', 'Work file: docs/4-widget/mod/plan.md', 'Assigned items: ST01', 'Assignment basis: basis', '',
  ]);
  assert.equal((out?.updatedInput as Obj).mode, 'sync');
});

test("a relaunch's first-line reason becomes the header's fifth line and leaves the body", () => {
  const lines = header(agent(assignmentRepo(), 'stabilize', 'Reason: left red. See RL3.\nApply docs/4-widget/mod/plan.md. ST01'));
  assert.equal(lines[4], 'Reason: left red. See RL3.');
  assert.equal(lines.filter((l) => l.startsWith('Reason:')).length, 1);
});

test('a prompt naming no work file, or an item the file lacks, is denied with what is missing', () => {
  const dir = assignmentRepo();
  assert.match(String(agent(dir, 'implement-plan-module', 'Run it.')?.permissionDecisionReason), /name the work file/);
  assert.match(String(agent(dir, 'stabilize', 'Apply docs/4-widget/mod/plan.md. ST01 ST99')?.permissionDecisionReason),
    /ST99 is not an item in docs\/4-widget\/mod\/plan\.md/);
});

test('a Steps line wins over prose, and a range on it lists every ID', () => {
  assert.deepEqual(promptItems('Steps: WK01-WK03\nIt waited on WK09.', 'WK', false), ['WK01', 'WK02', 'WK03']);
  assert.deepEqual(promptItems('**Steps:** WK03\nIt waited on WK01.', 'WK', false), ['WK03']);
  assert.deepEqual(promptItems('- [ ] WK03 · pin · x · after: WK02', 'WK', false), ['WK03']);
  assert.deepEqual(promptItems('noticed on WK03', 'WK', true), []);
});

test('a Steps range wider than 500 is not expanded, and an inverted one lists nothing, both at once', () => {
  const started = Date.now();
  assert.deepEqual(promptItems('Steps: GU01-GU999999999', 'GU', true), []);
  assert.deepEqual(promptItems('Steps: GU999999999-GU01', 'GU', true), []);
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
});

test('a module agent is assigned every open item, an abandoned one left out', () => {
  const lines = header(agent(assignmentRepo(), 'rework-module', 'Apply docs/7-rework/module-a/steps.md.'));
  assert.equal(lines[2], 'Assigned items: WK01 WK03');
});

test("a shared step is found in the shared file even when the prompt names its module's file first", () => {
  const out = agent(assignmentRepo(), 'rework-step',
    'Steps: WK07\nApply docs/7-rework/module-a/steps.md, after docs/7-rework/shared/steps.md.');
  assert.equal(out?.permissionDecision, 'allow');
  assert.equal(header(out)[1], 'Work file: docs/7-rework/shared/steps.md');
});

test('a red agent with no work file is a reproduction brief; any other agent passes unchanged', () => {
  const dir = assignmentRepo();
  assert.deepEqual(header(agent(dir, 'red-unit', 'Write one regression test.')).slice(0, 3),
    ['Workflow: small-change', 'Work file: none', 'Assigned items: none']);
  assert.equal(agent(dir, 'grill-design', 'Review docs/4-widget/mod/plan.md.'), null);
});

// ---------------------------------------------------------------- the commit-message hook

const noFile = (): null => null;

test('a commit message naming framework ids names each once, in order', () => {
  assert.deepEqual(commitMessageIds("git commit -m 'Implements ST01 and GU07'", noFile), ['ST01', 'GU07']);
  assert.deepEqual(commitMessageIds('git commit -m "DF01 DF02 DF01"', noFile), ['DF01', 'DF02']);
  assert.deepEqual(commitMessageIds('git add -A && git commit -am "after WK02"', noFile), ['WK02']);
  assert.deepEqual(commitMessageIds('git commit --message=FS01', noFile), ['FS01']);
});

test('ordinary words, lower case, one digit, a pathspec and other commands are no ids', () => {
  assert.deepEqual(commitMessageIds('git commit -m "Q3 planning, rq01, ST1, aST01b"', noFile), []);
  assert.deepEqual(commitMessageIds('git commit -m "Fix" -- docs/7-x/plan.md', noFile), []);
  assert.deepEqual(commitMessageIds('git log --grep ST01', noFile), []);
});

test('a message file is read whole, its last line too; a heredoc and a multi-line message are read', () => {
  const read = (f: string): string[] | null => (f === 'msg.txt' ? ['Retry', 'see RF02'] : null);
  assert.deepEqual(commitMessageIds('git commit -F msg.txt', read), ['RF02']);
  assert.deepEqual(commitMessageIds('git commit -F - <<EOF\nRetry\nsee AT01\nEOF', noFile), ['AT01']);
  assert.deepEqual(commitMessageIds('git commit -m "Retry\n\nsee AT02"', noFile), ['AT02']);

  const dir = emptyRepo();
  put(dir, 'msg.txt', 'Retry\nsee RF03');
  const out = hookOutput(denyPlanStepInCommitMessage({ tool_input: { command: 'git commit -F msg.txt' }, cwd: dir }, env()));
  assert.match(String(out?.permissionDecisionReason), /names RF03\. /);
});

// ---------------------------------------------------------------- the archive hook

test('an archive is a move of a task directory into docs/implemented, whatever the shell', () => {
  assert.deepEqual(archivedTasks('git add -A && mv docs/4-widget/ docs/implemented/'), ['docs/4-widget/']);
  assert.deepEqual(archivedTasks('move-item -Path docs/4-widget -Destination docs/implemented/'), ['docs/4-widget']);
  assert.deepEqual(archivedTasks('mkdir docs/implemented/x'), []);
  assert.deepEqual(archivedTasks('mv docs/4-widget docs/old/'), []);
});

test("the archive is denied while plan stubs fails, naming each file from its log; allowed once it passes", () => {
  const dir = emptyRepo();
  put(dir, 'docs/4-widget/mod/plan.md', '# Plan\n');
  put(dir, 'docs/4-widget/mod/plan-log.md', '# Log\n');
  const calls: string[][] = [];
  const stubs = (code: number) => (argv: string[]): ScriptResult => {
    calls.push(argv);
    return { code, out: ['Stub markers left:', '  src/Widget.java:3'], err: [] };
  };
  const payload = { tool_input: { command: 'mv docs/4-widget docs/implemented/' }, cwd: dir };
  const out = hookOutput(denyArchiveWithStubs(payload, env({ script: stubs(1) })));
  assert.match(String(out?.permissionDecisionReason),
    /^The task is not finished: .* — docs\/4-widget\/mod\/plan-log\.md: src\/Widget\.java:3\. Implement it/);
  assert.deepEqual(calls[0], ['plan', 'stubs', '--file', 'docs/4-widget/mod/plan.md', '--log', 'docs/4-widget/mod/plan-log.md']);
  assert.equal(denyArchiveWithStubs(payload, env({ script: stubs(0) })), null);
});

test('a plan stubs that crashed with 70 decides no archive, whatever it printed first', () => {
  const dir = emptyRepo();
  put(dir, 'docs/4-widget/mod/plan.md', '# Plan\n');
  put(dir, 'docs/4-widget/mod/plan-log.md', '# Log\n');
  const crashed = (): ScriptResult => ({
    code: 70, out: ['Stub markers left:', '  src/Widget.java:3'], err: ['sdlc: internal error in plan stubs: boom'],
  });
  const payload = { tool_input: { command: 'mv docs/4-widget docs/implemented/' }, cwd: dir };
  assert.equal(denyArchiveWithStubs(payload, env({ script: crashed })), null);
});

// ---------------------------------------------------------------- the session-mapping hook

test('a framework script call as a command word maps to the first task directory it names', () => {
  for (const c of ['bash /x/plan.sh status docs/7-a/plan.md', 'FOO=1 /p/plan.sh status docs/7-a',
    'cd x\nbash "C:/x y/plan.sh" status docs/7-a', "git -c alias.run-script='!bash' run-script \"/p/cost.sh\" report docs/7-a",
    'bash C:\\p\\plan.sh task docs\\7-a']) {
    assert.equal(mappedTask(c), 'docs/7-a', c);
  }
  for (const c of ['vim docs/7-a/plan.sh', 'cat docs/7-a/cost.sh', 'plan.sh status docs/implemented/3-old', 'bash xplan.sh docs/7-a']) {
    assert.equal(mappedTask(c), '', c);
  }
});

test('the mapping keeps its first call across calls and rewrites the rest; old mappings are pruned', () => {
  const dir = emptyRepo();
  const sessions = `${dir}/.git/tdd-sdlc/sessions`;
  const call = (now: string): void => {
    mapSessionToTask({ session_id: 's1', transcript_path: 'C:\\t\\s1.jsonl', cwd: dir,
      tool_input: { command: 'bash /p/plan.sh status docs/7-a' } }, env({ now: () => new Date(now) }));
  };
  put(sessions, 'old', 'x\n');
  utimesSync(`${sessions}/old`, new Date('2026-08-01T00:00:00Z'), new Date('2026-08-01T00:00:00Z'));
  call('2026-09-08T14:00:00.000Z');
  call('2026-09-08T15:00:00.000Z');
  assert.equal(readFileSync(`${sessions}/s1`, 'utf8'),
    'docs/7-a\nC:/t/s1.jsonl\n2026-09-08T14:00:00Z\n2026-09-08T15:00:00Z\n+0200\n');
  assert.equal(existsSync(`${sessions}/old`), false);
});

// ---------------------------------------------------------------- the allow hook

const P = '/c/plugin';

test('a single call of a plugin script by its absolute path, with plain arguments, is a script call', () => {
  assert.deepEqual(scriptCall(`bash ${P}/scripts/plan/plan.sh validate docs/4-widget/mod/plan.md 2>&1`),
    { path: `${P}/scripts/plan/plan.sh`, name: 'plan', viaGit: false });
  assert.deepEqual(scriptCall(`git -c alias.run-script='!bash' run-script "C:/p/scripts/cost/cost.sh" report`),
    { path: 'C:/p/scripts/cost/cost.sh', name: 'cost', viaGit: true });
  assert.notEqual(scriptCall(`bash ${P}/scripts/findings/findings.sh add-bug x --summary "slow, then fails"`), null);
});

test('a human gate, a pricing refresh and a wontfix are never allowed', () => {
  for (const c of [`bash ${P}/scripts/design/design.sh approve x docs/4-widget`, `bash ${P}/scripts/design/design.sh "approve" x`,
    `bash ${P}/scripts/cost/cost.sh refresh-pricing`,
    `bash ${P}/scripts/findings/findings.sh close d RX01 --status wontfix`,
    `bash ${P}/scripts/findings/findings.sh close d RX01 --status=wontfix`,
    `bash ${P}/scripts/findings/findings.sh close d RX01 --status won""tfix`]) {
    assert.equal(scriptCall(c), null, c);
  }
});

test('an argument reaching outside the project is never allowed', () => {
  for (const a of ['/etc/x', 'C:/x', 'c:x', '~/x', 'docs/../../x', '=bash', '--file=/x', '--file=~/x', '--file=C:/x']) {
    assert.equal(scriptCall(`bash ${P}/scripts/plan/plan.sh validate ${a}`), null, a);
  }
});

test('a compound command, shell syntax, a glob or a hidden word is never allowed', () => {
  for (const tail of ['; rm -rf docs', '&& git push', '| tee y', '$(whoami)', '`whoami`', '> out.md', '< in.md',
    '{a,b}', 'x\\ y', '\nrm -rf docs', 'x\r', 'docs/*', '.?/x', '[.][.]/x', 'x 2>&1 ', 'x,/etc/passwd', '@PWD', 'x #y',
    'x!y', '%TEMP%', '\u2018approve\u2019', '\u00a0approve', '\u3000approve']) {
    assert.equal(scriptCall(`bash ${P}/scripts/plan/plan.sh validate ${tail}`), null, JSON.stringify(tail));
  }
});

test('anything but an absolute, plain path to one of the format scripts is never allowed', () => {
  for (const c of ['bash scripts/plan/plan.sh validate x', `bash ${P}/scripts/hooks/record-agent-cost.sh`,
    `bash ${P}/scripts/plan/../design/plan.sh x`, `bash ${P}/scripts/plan/plan.shx validate`, `bash "${P}/scripts/plan/plan.sh"x`,
    `bash "${P}/scripts/plan/plan.sh validate x`, `bash -c '${P}/scripts/plan/plan.sh validate x'`, `X=1 bash ${P}/scripts/plan/plan.sh`,
    `git -c core.pager=evil -c alias.run-script='!bash' run-script "${P}/scripts/plan/plan.sh"`,
    `bash "${P}/scripts\u00a0/plan/plan.sh" validate x`]) {
    assert.equal(scriptCall(c), null, c);
  }
});

test("the allow hook allows only this plugin's scripts, from inside the project, with the option on", () => {
  const project = emptyRepo();
  mkdirSync(`${project}/docs`);
  const call = (command: string, vars: HookEnv['vars'], cwd = `${project}/docs`): unknown =>
    hookOutput(allowPluginScripts({ tool_input: { command }, cwd }, env({ vars })))?.permissionDecision;
  const plan = `bash ${PLUGIN}/scripts/plan/plan.sh validate x`;
  const on = { CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS: 'true', CLAUDE_PROJECT_DIR: project };
  assert.equal(call(plan, on), 'allow');
  assert.equal(call(plan, { ...on, CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS: 'false' }), undefined);
  assert.equal(call(plan, { CLAUDE_PROJECT_DIR: project }), undefined);
  assert.equal(call(plan, on, PLUGIN), undefined);
  assert.equal(call(plan, { ...on, CLAUDE_PROJECT_DIR: '' }), undefined);
  // A copy of the script elsewhere is not this plugin's.
  put(project, 'scripts/plan/plan.sh', '');
  assert.equal(call(`bash ${project}/scripts/plan/plan.sh validate x`, on), undefined);
  // On Copilot CLI the user's own file stands in for the option, and only there.
  const home = emptyRepo();
  put(home, 'tdd-sdlc.json', '{"allowScripts": true}');
  assert.equal(call(plan, { CLAUDE_PROJECT_DIR: project, COPILOT_HOME: home }), undefined);
  assert.equal(call(plan, { CLAUDE_PROJECT_DIR: project, COPILOT_HOME: home, COPILOT_CLI: '1' }), 'allow');
  put(home, 'tdd-sdlc.json', 'allowScripts: true');
  assert.equal(call(plan, { CLAUDE_PROJECT_DIR: project, COPILOT_HOME: home, COPILOT_CLI: '1' }), undefined);
});

test('on copilot cli a tdd-sdlc.json that starts with a byte order mark still turns the allowance on', () => {
  // Windows PowerShell 5.1 writes one with Set-Content -Encoding UTF8.
  const project = emptyRepo();
  const home = emptyRepo();
  put(home, 'tdd-sdlc.json', '\uFEFF{"allowScripts": true}');
  const vars = { CLAUDE_PROJECT_DIR: project, COPILOT_HOME: home, COPILOT_CLI: '1' };
  const command = `bash ${PLUGIN}/scripts/plan/plan.sh validate x`;
  assert.equal(hookOutput(allowPluginScripts({ tool_input: { command }, cwd: project }, env({ vars })))?.permissionDecision,
    'allow');
});

// ---------------------------------------------------------------- the cost recorder

const user = (content: unknown, timestamp: string): Obj => ({ type: 'user', timestamp, message: { content } }) as Obj;
const turn = (id: string, timestamp: string, usage: Obj): Obj =>
  ({ type: 'assistant', timestamp, message: { id, model: 'claude-x', usage, content: [] } }) as Obj;

test('a Claude Code transcript counts each message once, its last line, and its resume gaps as idle', () => {
  const rows = [
    user('Workflow: implement-plan', '2026-09-08T14:00:00.000Z'),
    turn('m1', '2026-09-08T14:00:10.000Z', { input_tokens: 5, output_tokens: 1, cache_creation_input_tokens: 7 }),
    turn('m1', '2026-09-08T14:00:11.000Z', { input_tokens: 5, output_tokens: 3, cache_creation_input_tokens: 7 }),
    user('resume', '2026-09-08T14:10:11.000Z'),
    turn('m2', '2026-09-08T14:10:20.000Z', { input_tokens: 2, output_tokens: 2, cache_creation: { ephemeral_1h_input_tokens: 4 } }),
  ];
  const u = agentUsage(rows);
  assert.deepEqual([u.input, u.output, u.cacheCreate5m, u.cacheCreate1h, u.turns, u.peakCtx], [7, 5, 7, 4, 2, 12]);
  assert.deepEqual(u.idle, [['2026-09-08T14:00:11.000Z', '2026-09-08T14:10:11.000Z']]);
  assert.equal(span(u.started, u.ended), 620);
  assert.equal(active(620, u.idle), 20);
  assert.equal(agentPrompt([user([{ type: 'image' }, { type: 'text', text: 'hi\r\n' }], 'x')]), 'hi');
});

test("a Copilot agent's usage is its own records, with dollars only when every call is priced", () => {
  const call = (agentId: string, usage: Obj): Obj => ({ type: 'session.usage_record', agentId, timestamp: 't', data: { usage } }) as Obj;
  const priced = { copilotUsage: { tokenDetails: [{ tokenType: 'output', tokenCount: 10, costPerBatch: 1e9, batchSize: 1 }] } };
  const u = copilotUsage([
    call('a', { inputTokens: 100, cacheReadTokens: 30, cacheWriteTokens: 20, cacheTtlSeconds: 3600, ...priced }),
    call('a', { inputTokens: 50, cacheWriteTokens: 5, maxPromptTokens: 128000, model: 'm', ...priced }),
    call('b', { inputTokens: 999 }),
  ], 'a');
  assert.deepEqual([u.input, u.cacheRead, u.cacheCreate1h, u.cacheCreate5m, u.turns, u.peakCtx, u.window, u.model],
    [95, 30, 20, 5, 2, 100, 128000, 'm']);
  assert.deepEqual(u.usd, { read: 0, write: 0, out: 0.2 });
  assert.equal(copilotUsage([call('a', { inputTokens: 1, ...priced }), call('a', { inputTokens: 1 })], 'a').usd, null);
});

test('the assignment header is read from the prompt, and the plan under the mapped task wins', () => {
  assert.deepEqual(parseHeader('Workflow: rework\nWork file: docs\\7-x\\steps.md\nAssigned items: WK01 WK02\nAssignment basis: b\nReason: r'),
    { workflow: 'rework', workFile: 'docs/7-x/steps.md', items: 'WK01 WK02', basis: 'b', reason: 'r' });
  assert.equal(planOf('see docs/3-old/plan.md, run docs/7-a/m/plan.md', 'docs/7-a'), 'docs/7-a/m/plan.md');
  assert.equal(planOf('see docs/3-old/plan.md, run docs/7-a/m/plan.md', ''), 'docs/3-old/plan.md');
});

test("a framework agent's stop appends one line under its task's review/; an unknown agent writes nothing", () => {
  const dir = emptyRepo();
  put(dir, 'docs/7-a/m/plan.md', '# Plan\n');
  const prompt = 'Workflow: implement-plan\nWork file: docs/7-a/m/plan.md\nAssigned items: RU01\nAssignment basis: b\n\nRun docs/7-a/m/plan.md.';
  put(dir, 'agent-x1.jsonl', [
    JSON.stringify(user(prompt, '2026-09-08T14:00:00.000Z')),
    JSON.stringify(turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3, output_tokens: 4 })),
  ].join('\n'));
  const shown: string[][] = [];
  const e = env({ script: (argv) => { shown.push(argv); return { code: 0, out: ['- [ ] RU01 · 𝄞'], err: [] }; } });
  const stop = (type: string): void => {
    recordAgentCost({ session_id: 's', agent_id: 'x1', agent_type: type, agent_transcript_path: `${dir}/agent-x1.jsonl`, cwd: dir }, e);
  };
  stop('some-other-agent');
  assert.equal(existsSync(`${dir}/docs/7-a/review`), false);
  stop('tdd-sdlc:red-unit');
  const line = JSON.parse(readFileSync(`${dir}/docs/7-a/review/cost.jsonl`, 'utf8')) as Obj;
  assert.deepEqual([line.id, line.agent, line.model, line.turns, line.seconds, line.plan, line.offset],
    ['x1', 'red-unit', 'claude-x', 1, 60, 'docs/7-a/m/plan.md', '+0200']);
  const a = line.assignment as Obj;
  assert.deepEqual([a.workflow, a.items, a.brief_chars, a.prompt_chars], ['implement-plan', ['RU01'], 14, prompt.length]);
  assert.equal(shown[0]?.[0], 'plan');
});

test('an agent transcript is read by chunks: a prompt across the first chunk border keeps its characters', () => {
  const dir = emptyRepo();
  put(dir, 'docs/7-a/m/plan.md', '# Plan\n');
  // The euro sign's three bytes start one byte before the reader's 1 MiB chunk border.
  const start = 'Workflow: implement-plan\nWork file: docs/7-a/m/plan.md\nAssigned items: RU01\nAssignment basis: b\n\nRun. ';
  const head = JSON.stringify(user(start, '2026-09-08T14:00:00.000Z')).replace(/"\}\}$/, '');
  const prompt = `${start}${'a'.repeat(1048575 - head.length)}€`;
  put(dir, 'agent-x1.jsonl', [
    JSON.stringify(user(prompt, '2026-09-08T14:00:00.000Z')),
    JSON.stringify(turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3, output_tokens: 4 })),
  ].join('\r\n'));
  assert.equal(readFileSync(`${dir}/agent-x1.jsonl`).indexOf('€'), 1048575);
  const warned: string[] = [];
  recordAgentCost({ session_id: 's', agent_id: 'x1', agent_type: 'red-unit', agent_transcript_path: `${dir}/agent-x1.jsonl`, cwd: dir },
    env({ warn: (w) => warned.push(w), script: () => ({ code: 1, out: [], err: [] }) }));
  const line = JSON.parse(readFileSync(`${dir}/docs/7-a/review/cost.jsonl`, 'utf8')) as Obj;
  assert.deepEqual([line.turns, line.plan, field(line.assignment, 'prompt_chars')], [1, 'docs/7-a/m/plan.md', prompt.length]);
  assert.deepEqual(warned, []);
});

test('a brief whose show crashed with 70 is not measured', () => {
  const dir = emptyRepo();
  put(dir, 'docs/7-a/m/plan.md', '# Plan\n');
  const prompt = 'Workflow: implement-plan\nWork file: docs/7-a/m/plan.md\nAssigned items: RU01\nAssignment basis: b\n\nRun docs/7-a/m/plan.md.';
  put(dir, 'agent-x1.jsonl', [
    JSON.stringify(user(prompt, '2026-09-08T14:00:00.000Z')),
    JSON.stringify(turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3, output_tokens: 4 })),
  ].join('\n'));
  const e = env({ script: () => ({ code: 70, out: ['- [ ] RU01 · half'], err: ['sdlc: internal error in plan show: boom'] }) });
  recordAgentCost({ session_id: 's', agent_id: 'x1', agent_type: 'red-unit', agent_transcript_path: `${dir}/agent-x1.jsonl`, cwd: dir }, e);
  const line = JSON.parse(readFileSync(`${dir}/docs/7-a/review/cost.jsonl`, 'utf8')) as Obj;
  assert.equal((line.assignment as Obj).brief_chars, 0);
});

/** A stopped Claude Code agent's run on the rows given, for costLine. */
function stoppedRun(rows: Obj[]): Run {
  return {
    id: 'x1', session: 's', agent: 'red-unit', parent: '', metaModel: '', host: claudeCode, rows, prompt: 'go',
    header: parseHeader('go'), plan: '', task: 'docs/7-a', root: '/x',
  };
}

test('a transcript timestamp that is not a UTC time leaves the cost line without activity', () => {
  const rows = [user('go', 'soon'), turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3 })];
  const usage = { ...agentUsage(rows), started: '2026-09-08T14:00:00.000Z' };
  const said: string[] = [];
  assert.deepEqual(costLine(stoppedRun(rows), usage, 0, '+0200', (w) => said.push(w)).activity, []);
  assert.deepEqual(said, []);
});

test('a bug while reading the activity keeps the cost line, without activity, and says so once', () => {
  const rows = [user('go', '2026-09-08T14:00:00.000Z'), turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3 })];
  const usage = agentUsage(rows);
  const broken = { get timestamp(): string { throw new Error('boom'); } } as unknown as Obj;
  const said: string[] = [];
  const line = costLine(stoppedRun([...rows, broken]), usage, 0, '+0200', (w) => said.push(w));
  assert.deepEqual([line.id, line.turns, line.activity], ['x1', 1, []]);
  assert.deepEqual(said, ['wrote the cost line without activity: agent x1: boom']);
});

test('a hook that warns goes on: one stderr line naming it, nothing on stdout, exit 0', () => {
  HOOKS['warning-hook'] = (_input, e) => { e.warn('wrote the cost line without activity: agent x1: boom'); return null; };
  try {
    const s = streams('{}');
    assert.equal(hookMain('warning-hook', captured, s), 0);
    assert.deepEqual(s.written, []);
    assert.deepEqual(s.said, ['tdd-sdlc: the warning-hook hook wrote the cost line without activity: agent x1: boom\n']);
  } finally {
    delete HOOKS['warning-hook'];
  }
});

// ---------------------------------------------------------------- every hook

/** Streams for hookMain: the payload, or the error reading it throws; and what the hook wrote, kept. */
function streams(payload: string | Error): HookStreams & { written: string[]; said: string[] } {
  const written: string[] = [];
  const said: string[] = [];
  return {
    written, said,
    read: () => { if (payload instanceof Error) throw payload; return payload; },
    out: (t) => { written.push(t); },
    err: (t) => { said.push(t); },
  };
}

/** A read error as Node raises it: a message and a code. */
function readError(code: string): Error {
  return Object.assign(new Error(`${code}: failed, read`), { code });
}

test('a hook that throws exits 0, prints no decision and says why in one stderr line naming it', () => {
  const dir = emptyRepo();
  put(dir, 'docs/4-widget/mod/plan.md', '# Plan\n');
  put(dir, 'docs/4-widget/mod/plan-log.md', '# Log\n');
  const s = streams(JSON.stringify({ tool_input: { command: 'mv docs/4-widget docs/implemented/' }, cwd: dir }));
  assert.equal(hookMain('deny-archive-with-stubs', () => { throw new Error('boom'); }, s), 0);
  assert.deepEqual(s.written, []);
  assert.deepEqual(s.said, ['tdd-sdlc: the deny-archive-with-stubs hook failed and decided nothing: boom\n']);
});

test('a brief whose show throws is reported like a failed hook, not measured as 0', () => {
  const dir = emptyRepo();
  put(dir, 'docs/7-a/m/plan.md', '# Plan\n');
  const prompt = 'Workflow: implement-plan\nWork file: docs/7-a/m/plan.md\nAssigned items: RU01\nAssignment basis: b\n\nRun docs/7-a/m/plan.md.';
  put(dir, 'agent-x1.jsonl', [
    JSON.stringify(user(prompt, '2026-09-08T14:00:00.000Z')),
    JSON.stringify(turn('m1', '2026-09-08T14:01:00.000Z', { input_tokens: 3, output_tokens: 4 })),
  ].join('\n'));
  const s = streams(JSON.stringify(
    { session_id: 's', agent_id: 'x1', agent_type: 'red-unit', agent_transcript_path: `${dir}/agent-x1.jsonl`, cwd: dir }));
  assert.equal(hookMain('record-agent-cost', () => { throw new Error('boom'); }, s), 0);
  assert.deepEqual(s.said, ['tdd-sdlc: the record-agent-cost hook failed and decided nothing: boom\n']);
});

test('a payload that cannot be read is reported like a failed hook', () => {
  const s = streams(readError('EIO'));
  assert.equal(hookMain('allow-plugin-scripts', captured, s), 0);
  assert.deepEqual(s.written, []);
  assert.deepEqual(s.said, ['tdd-sdlc: the allow-plugin-scripts hook failed and decided nothing: EIO: failed, read\n']);
});

test('a stdin that ends before any payload decides nothing and says nothing', () => {
  const s = streams(readError('EOF'));
  assert.equal(hookMain('allow-plugin-scripts', captured, s), 0);
  assert.deepEqual([s.written, s.said], [[], []]);
});

for (const name of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
  test(`a hook named ${name} is an unknown hook`, () => {
    assert.throws(() => runHook(name, '{}', env()), new RegExp(`^Error: unknown hook '${name}' - one of `));
  });

  test(`an agent named ${name} gets no assignment header`, () => {
    assert.equal(agent(assignmentRepo(), name, 'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize'), null);
  });
}

test('a payload that is not JSON decides nothing', () => {
  assert.equal(runHook('allow-plugin-scripts', 'not json', env()), null);
  assert.equal(runHook('validate-agent-assignment', '[1]', env()), null);
});
