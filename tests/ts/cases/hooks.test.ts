// The PreToolUse hooks end to end: each is fed the JSON the harness sends, through the same dispatcher the
// shims call, and either prints a decision or prints nothing. A few checks run the shims themselves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HookEnv } from '../../../plugin/scripts/src/hooks/hook.ts';
import { runHook } from '../../../plugin/scripts/src/hooks/run.ts';
import { captured } from '../../../plugin/scripts/src/main.ts';
import { BASH, fixture, ROOT, sdlc, TESTS } from '../helpers.ts';
import { mixed, ON_WINDOWS, posix, windows } from '../support/hooks-agents-activity.ts';
import { repo, tempDir } from '../support/repo.ts';

type Vars = { [name: string]: string };

/** The plugin root as Git Bash names it, the way a model writes it in a command. */
const R = posix(join(ROOT, 'plugin'));
/** The project: a copy of the hooks fixture made a repository. P for the file system, PP as payloads name it. */
const P = fixture('hooks/good');
repo(P);
const PP = posix(P);
const GITRUN = "git -c alias.run-script='!bash' run-script";

function env(vars: Vars = {}): HookEnv {
  return {
    pluginRoot: mixed(join(ROOT, 'plugin')), vars, now: () => new Date(), offset: () => '+0000', script: captured,
    warn: () => {},
  };
}

/** Runs a hook on a payload; null when it printed nothing. */
function call(name: string, payload: object, vars: Vars = {}): string | null {
  return runHook(name, JSON.stringify(payload), env(vars));
}

interface Output {
  permissionDecision?: string;
  permissionDecisionReason?: string;
  updatedInput?: { prompt?: string; mode?: string };
}

function output(line: string | null): Output {
  assert.notEqual(line, null, 'the hook printed nothing');
  return (JSON.parse(line as string) as { hookSpecificOutput: Output }).hookSpecificOutput;
}

// ---------------------------------------------------------------- the assignment hook

function agentHook(type: string, description: string, prompt: string): string | null {
  return call('validate-agent-assignment',
    { tool_name: 'Agent', tool_input: { subagent_type: type, description, prompt }, cwd: PP });
}

function prompt(line: string | null): string {
  return output(line).updatedInput?.prompt ?? '';
}

/** The first four lines of the prompt the hook hands on: the header it prepends. */
function header(line: string | null): string[] {
  return prompt(line).split('\n').slice(0, 4);
}

function hasLine(lines: string[], want: string): void {
  assert.ok(lines.includes(want), `no line "${want}" in:\n${lines.join('\n')}`);
}

const ST01 = 'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize';

test('the assignment hook on a first launch', async (t) => {
  const out = agentHook('stabilize', 'widget stabilization', ST01);
  await t.test('a framework assignment is allowed', () => {
    assert.equal(output(out).permissionDecision, 'allow');
  });
  await t.test('the hook prepends the workflow', () => hasLine(header(out), 'Workflow: implement-plan'));
  await t.test('the hook prepends the work file', () => hasLine(header(out), 'Work file: docs/4-widget/mod/plan.md'));
  await t.test('the hook records the assigned item', () => hasLine(header(out), 'Assigned items: ST01'));
  await t.test('the Agent description becomes the basis',
    () => hasLine(header(out), 'Assignment basis: widget stabilization'));
  await t.test('a first launch has no reason line', () => {
    assert.ok(!prompt(out).split('\n').some((l) => l.startsWith('Reason:')));
  });
});

test('the assignment hook on Copilot', async (t) => {
  const out = call('validate-agent-assignment', {
    tool_name: 'Agent',
    tool_input: { agent_type: 'tdd-sdlc:stabilize', description: 'widget stabilization', prompt: ST01, mode: 'sync' },
    cwd: PP,
  });
  await t.test("Copilot's agent_type is checked like subagent_type", () => hasLine(header(out), 'Assigned items: ST01'));
  await t.test("Copilot's own fields pass through", () => assert.equal(output(out).updatedInput?.mode, 'sync'));
});

test('the assignment hook on a relaunch', async (t) => {
  const lines = prompt(agentHook('stabilize', 'widget stabilization',
    `Reason: ST02 left the stub throwing the wrong error. See RL3.\n${ST01}`)).split('\n');
  await t.test("a relaunch's reason is the header's fifth line",
    () => assert.equal(lines[4], 'Reason: ST02 left the stub throwing the wrong error. See RL3.'));
  await t.test('the reason line leaves the body',
    () => assert.equal(lines.filter((l) => l.startsWith('Reason:')).length, 1));
  await t.test('an item the reason names is not assigned', () => assert.equal(lines[2], 'Assigned items: ST01'));

  const later = agentHook('stabilize', 'widget stabilization',
    'Apply docs/4-widget/mod/plan.md.\nReason: quoted from a log\n- [ ] ST01 — stabilize');
  await t.test('a reason line after the first stays out of the header',
    () => assert.equal(prompt(later).split('\n')[4] ?? '', ''));
});

test('the assignment hook on a plan', async (t) => {
  await t.test('a missing work file is denied', () => {
    assert.equal(output(agentHook('implement-plan-module', 'whole plan', 'Run without naming a work file.'))
      .permissionDecision, 'deny');
  });
  await t.test('the denial tells the model what is missing', () => {
    assert.match(output(agentHook('implement-plan-module', 'whole plan', 'Run without naming a work file.'))
      .permissionDecisionReason ?? '', /name the work file/);
  });
  await t.test('a plan step without a matching id is denied', () => {
    assert.equal(output(agentHook('red-unit', 'one test', 'Write docs/4-widget/mod/plan.md without an RU item.'))
      .permissionDecision, 'deny');
  });
  await t.test('an id named in prose is assigned', () => hasLine(header(agentHook('stabilize', 'widget stabilization',
    'Apply docs/4-widget/mod/plan.md. Your item: ST01, read it with `plan.sh show ST01`.')), 'Assigned items: ST01'));
  await t.test('a backticked item line is assigned', () => hasLine(header(agentHook('stabilize', 'widget stabilization',
    'Apply docs/4-widget/mod/plan.md. Step context: `- [ ] ST01 — stabilize`')), 'Assigned items: ST01'));
  await t.test("an item's after: is not assigned", () => hasLine(header(agentHook('stabilize', 'widget stabilization',
    'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize · after: ST02')), 'Assigned items: ST01'));
  await t.test('an id the plan lacks is denied', () => {
    assert.match(output(agentHook('stabilize', 'widget stabilization',
      'Apply docs/4-widget/mod/plan.md. Your items: ST01 ST99.')).permissionDecisionReason ?? '', /ST99 is not an item/);
  });
});

test('the assignment hook without a plan', async (t) => {
  const small = header(agentHook('red-unit', 'reproduction brief', 'Write one focused regression test.'));
  await t.test('an unplanned reproduction records no work file', () => hasLine(small, 'Work file: none'));
  await t.test('an unplanned reproduction records no items', () => hasLine(small, 'Assigned items: none'));
  await t.test('an agent without implementation items is ignored',
    () => assert.equal(agentHook('grill-design', 'review', 'Review this design.'), null));
});

test('the assignment hook on fix, upgrade and rework files', async (t) => {
  const fx = (path: string): string => join(TESTS, 'fixtures', path);
  mkdirSync(join(P, 'docs/5-fix'), { recursive: true });
  mkdirSync(join(P, 'docs/6-upgrade/module-a'), { recursive: true });
  mkdirSync(join(P, 'docs/7-rework/module-a'), { recursive: true });
  copyFileSync(fx('fix/good/docs/3-double-charge/fix.md'), join(P, 'docs/5-fix/fix.md'));
  copyFileSync(fx('upgrade/good/docs/3-bump-libs/module-a/steps.md'), join(P, 'docs/6-upgrade/module-a/steps.md'));
  copyFileSync(fx('rework/good/docs/3-widget/mod/steps.md'), join(P, 'docs/7-rework/module-a/steps.md'));

  const fix = header(agentHook('fix-bug-module', 'whole work file', 'Apply docs/5-fix/fix.md.'));
  await t.test('a bug fix records its workflow', () => hasLine(fix, 'Workflow: fix-bug'));
  await t.test('a bug fix records every open item', () => hasLine(fix, 'Assigned items: FS01 FR01 FG01'));

  const upgrade = header(agentHook('upgrade-deps-module', 'whole work file',
    'Apply docs/6-upgrade/module-a/steps.md for docs/6-upgrade/upgrade.md.'));
  await t.test('an upgrade steps file records its workflow', () => hasLine(upgrade, 'Workflow: upgrade-deps'));
  await t.test('an upgrade records every open item', () => hasLine(upgrade, 'Assigned items: UP05'));

  const rework = header(agentHook('rework-module', 'whole work file',
    'Apply docs/7-rework/module-a/steps.md for docs/7-rework/rework.md.'));
  await t.test('a rework steps file records its workflow', () => hasLine(rework, 'Workflow: rework'));
  await t.test('a rework omits abandoned items', () => hasLine(rework, 'Assigned items: WK01 WK03'));

  const step = header(agentHook('rework-step', 'one step', `Apply this step of docs/7-rework/module-a/steps.md:
- [ ] WK03 · pin · enforce the layering rule
  - needs: WK02`));
  await t.test('a rework step records its workflow', () => hasLine(step, 'Workflow: rework'));
  await t.test('a rework step records only its pasted step', () => hasLine(step, 'Assigned items: WK03'));

  const cover = header(agentHook('red-unit', 'cover of one copy', `Steps: WK01
Write the covers in docs/7-rework/module-a/steps.md.`));
  const move = header(agentHook('rework-move', 'one copy', `Apply this step of docs/7-rework/module-a/steps.md:
- [ ] WK01 · copy · copy the parser into Parser`));
  await t.test('a rework copy records only its pasted step', () => hasLine(move, 'Assigned items: WK01'));
  await t.test('a rework cover records its workflow', () => hasLine(cover, 'Workflow: rework'));
  await t.test('a rework cover records the step it covers', () => hasLine(cover, 'Assigned items: WK01'));

  const named = header(agentHook('red-unit', 'cover of one copy', `For docs/7-rework/rework.md, write the cover of this step of
docs/7-rework/module-a/steps.md, whose class came from the upgrade of the parser:
Steps: WK01`));
  await t.test('a rework cover naming rework.md first is read from its steps file',
    () => hasLine(named, 'Work file: docs/7-rework/module-a/steps.md'));
  await t.test('and the word upgrade in its text does not make it an upgrade', () => hasLine(named, 'Workflow: rework'));

  writeFileSync(join(P, 'docs/6-upgrade/upgrade.md'), '');
  const red = header(agentHook('red-unit', 'cover of one migration', `Write the test for this step of docs/6-upgrade/module-a/steps.md:
- [ ] UP05 · bump · junit`));
  rmSync(join(P, 'docs/6-upgrade/upgrade.md'));
  await t.test("a red agent on an upgrade's steps file records the upgrade", () => hasLine(red, 'Workflow: upgrade-deps'));
});

test('the assignment hook reads a Steps line', async (t) => {
  await t.test('a Steps line assigns only its IDs', () => hasLine(header(agentHook('rework-step', 'one step', `Steps: WK03
Apply docs/7-rework/module-a/steps.md. It waited on WK01.
- [ ] WK01 · extract · move the parser into Parser`)), 'Assigned items: WK03'));
  await t.test('a Steps line assigns every ID on it', () => hasLine(header(agentHook('red-unit', 'covers', `Steps: WK01, WK03
Write the covers in docs/7-rework/module-a/steps.md.`)), 'Assigned items: WK01 WK03'));
  await t.test('a rework reproduction brief is assigned no step', () => hasLine(header(agentHook('red-unit',
    'reproduction brief', 'Reproduce the case docs/7-rework/module-a/steps.md noticed on WK03.')), 'Assigned items: none'));
  await t.test('a bold Steps line is read too', () => hasLine(header(agentHook('rework-step', 'one step', `**Steps:** WK03
Apply docs/7-rework/module-a/steps.md. It waited on WK01.`)), 'Assigned items: WK03'));
  for (const line of ['- Steps: WK03', '**Steps**: WK03', 'steps: WK03']) {
    await t.test(`a Steps line written as '${line}' is read`, () => hasLine(header(agentHook('red-unit', 'cover', `${line}
Write the covers in docs/7-rework/module-a/steps.md. It waited on WK01.`)), 'Assigned items: WK03'));
  }
  await t.test('a range on the Steps line assigns every ID in it', () => hasLine(header(agentHook('rework-step', 'steps',
    `Steps: WK01-WK03
Apply docs/7-rework/module-a/steps.md.`)), 'Assigned items: WK01 WK02 WK03'));
});

test('the assignment hook on a failing class handed to green-system', async (t) => {
  mkdirSync(join(P, 'docs/8-failing'), { recursive: true });
  copyFileSync(join(TESTS, 'fixtures/plan/good/docs/1-add-widget/plan.md'), join(P, 'docs/8-failing/plan.md'));
  const PLAN = 'The plan is docs/8-failing/plan.md.';
  const failing = (text: string): string | null => agentHook('green-system', 'a failing class', text);

  for (const id of ['GU01', 'GI02', 'GS01']) {
    await t.test(`the green step ${id} that owns the class is assigned`, () => hasLine(header(failing(
      `Steps: ${id}\nFailing class: WidgetTest\n${PLAN}`)), `Assigned items: ${id}`));
  }
  await t.test('a class no step owns is assigned no item', () => {
    const out = failing(`Failing class: LegacyWidgetTest\n${PLAN}`);
    assert.equal(output(out).permissionDecision, 'allow');
    hasLine(header(out), 'Assigned items: none');
    hasLine(header(out), 'Work file: docs/8-failing/plan.md');
  });
  await t.test('a system step named in prose is not assigned', () => hasLine(header(failing(
    `Failing class: LegacyWidgetTest\n${PLAN} The system steps modified what GS01 names.`)), 'Assigned items: none'));
  await t.test('nor is one named in prose beside the Steps line', () => hasLine(header(failing(
    `Steps: GU01\nFailing class: WidgetTest\n${PLAN} GS01 modified Widget.`)), 'Assigned items: GU01'));
  for (const line of ['- Failing class: WidgetTest', '**Failing class:** WidgetTest', 'failing class: WidgetTest']) {
    await t.test(`the line written as '${line}' is read`, () => hasLine(header(failing(`${line}\n${PLAN}`)),
      'Assigned items: none'));
  }
  await t.test('an ID the plan does not hold is denied', () => {
    assert.match(output(failing(`Steps: GU99\nFailing class: WidgetTest\n${PLAN}`)).permissionDecisionReason ?? '',
      /GU99 is not an item/);
  });
  await t.test('a red step on the Steps line is no owner: no item is assigned', () => hasLine(header(failing(
    `Steps: RU01\nFailing class: WidgetTest\n${PLAN}`)), 'Assigned items: none'));
  await t.test('without the line a unit step is still denied', () => {
    const out = output(failing(`Steps: GU01\n${PLAN}`));
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason ?? '', /no assigned item IDs match green-system/);
  });
  await t.test('without the line a system step is assigned as before', () => hasLine(header(failing(
    `Steps: GS01\n${PLAN}`)), 'Assigned items: GS01'));
  await t.test('the line means nothing to another agent', () => {
    assert.equal(output(agentHook('green-unit', 'a failing class', `Failing class: WidgetTest\n${PLAN}`))
      .permissionDecision, 'deny');
  });
});

// ---------------------------------------------------------------- the commit-message and archive hooks

/** Runs a hook that refuses a command: "deny: <reason>" or "allow". */
function decide(name: string, command: string): string {
  const line = call(name, { tool_input: { command }, cwd: PP });
  return line === null ? 'allow' : `deny: ${output(line).permissionDecisionReason}`;
}

const commit = (command: string): string => decide('deny-plan-step-in-commit-message', command);
const archive = (command: string): string => decide('deny-archive-with-stubs', command);

test('the commit-message hook', async (t) => {
  // Each command and the ids the hook must name for it.
  const refused: [string, string][] = [
    ["git commit -m 'Implements ST01 and GU07'", 'ST01, GU07'],
    ['git commit -m "closes DN03"', 'DN03'],
    ["git commit -m'RL12 resolved'", 'RL12'],
    ['git commit --message="see BB01"', 'BB01'],
    ['git commit --message=FS01', 'FS01'],
    ['git -C sub commit -m "UP01"', 'UP01'],
    ['git add -A && git commit -m "after WK02"', 'WK02'],
    ["git commit -am 'RQ01 met'", 'RQ01'],
    ['git commit -m "scripts by hand, CV01"', 'CV01'],
    ['git commit -m "measured PM01"', 'PM01'],
    ['git commit -m "tuned PX01, closes BP01"', 'PX01, BP01'],
  ];
  for (const [c, ids] of refused) {
    await t.test(`refused: ${c}`, () => assert.match(commit(c), new RegExp(`^deny: .*names ${ids}\\. `)));
  }
  for (const c of ['git commit -m "Q3 planning, A4 paper, P1 incident, D1 done"',
    'git commit -m "rq01 is not an id"',
    'git commit -m "ST1 is one digit"',
    'git commit -m "aST01b is inside a word"',
    'git commit -m "Fix the widget" -- docs/7-add-widget/plan.md',
    'git log --grep ST01',
    'echo ST01 > note.txt']) {
    await t.test(`allowed: ${c}`, () => assert.equal(commit(c), 'allow'));
  }
  await t.test('a message file is read', () => assert.match(commit('git commit -F msg.txt'), /^deny: .*names RF02\./));
  await t.test('a --file= message file is read',
    () => assert.match(commit('git commit --file=msg.txt'), /^deny: .*names RF02\./));
  await t.test('a CRLF message file is read like an LF one', () => {
    const dir = tempDir();
    writeFileSync(`${dir}/msg.txt`, 'Tidy up\r\n\r\nDone as RF02\r\n');
    assert.match(commit(`git commit -F ${posix(dir)}/msg.txt`), /^deny: .*names RF02\./);
  });
  await t.test('a heredoc body is read',
    () => assert.match(commit('git commit -F - <<EOF\nRetry\n\nsee AT01\nEOF'), /^deny: .*names AT01\./));
  await t.test('a PowerShell here-string body is read',
    () => assert.match(commit("git commit -m @'\nRetry\n\nsee AT01\n'@"), /^deny: .*names AT01\./));
  await t.test('a double-quoted here-string body is read',
    () => assert.match(commit('git commit -m @"\nRetry\n\nsee AT01\n"@'), /^deny: .*names AT01\./));
  await t.test('an email in a message is not a here-string',
    () => assert.equal(commit('git commit -m "mail me@host"'), 'allow'));
  await t.test('each id is named once', () => assert.match(commit('git commit -m "DF01 DF02 DF01"'), /names DF01, DF02\./));
  await t.test('an empty command is ignored', () => assert.equal(commit(''), 'allow'));
  await t.test('a PowerShell payload is refused as a Bash one is', () => {
    const line = call('deny-plan-step-in-commit-message',
      { tool_name: 'PowerShell', tool_input: { command: "git commit -m 'Implements ST01'" }, cwd: PP });
    assert.match(output(line).permissionDecisionReason ?? '', /names ST01\./);
  });
});

test('the archive hook', async (t) => {
  const stub = sdlc(P, 'plan', 'stub', 'src/Widget.java', '--file', 'docs/4-widget/mod/plan.md',
    '--log', 'docs/4-widget/mod/plan-log.md');
  assert.equal(stub.code, 0, stub.err);
  await t.test("the fixture's log records the stub", () => {
    assert.match(readFileSync(join(P, 'docs/4-widget/mod/plan-log.md'), 'utf8'), /^- `src\/Widget\.java`$/m);
  });
  await t.test('mv into docs/implemented with a marker left is refused', () => assert.match(
    archive('mv docs/4-widget docs/implemented/'), /^deny: The task is not finished.*plan-log.md: .*Widget/));
  await t.test('git mv is refused the same way',
    () => assert.match(archive('git mv docs/4-widget docs/implemented/4-widget'), /^deny: /));
  await t.test('a chained archive is refused',
    () => assert.match(archive('git add -A && mv docs/4-widget/ docs/implemented/'), /^deny: /));
  await t.test("PowerShell's Move-Item is refused the same way",
    () => assert.match(archive('Move-Item docs/4-widget docs/implemented/'), /^deny: /));
  await t.test('named parameters, backslashes and any case are refused too',
    () => assert.match(archive('move-item -Path docs\\4-widget -Destination docs\\implemented\\'), /^deny: /));
  await t.test('the mi alias is refused', () => assert.match(archive('mi docs/4-widget docs/implemented/'), /^deny: /));
  await t.test('a PowerShell payload is refused as a Bash one is', () => {
    const line = call('deny-archive-with-stubs',
      { tool_name: 'PowerShell', tool_input: { command: 'Move-Item docs/4-widget docs/implemented/' }, cwd: PP });
    assert.match(output(line).permissionDecisionReason ?? '', /^The task is not finished/);
  });
  await t.test('a word that merely starts with mi is not a move',
    () => assert.equal(archive('mkdir docs/implemented/x'), 'allow'));
  await t.test('a move elsewhere is not the hook\'s business',
    () => assert.equal(archive('mv docs/4-widget docs/old/'), 'allow'));
  await t.test('a commit is not the hook\'s business',
    () => assert.equal(archive('git commit -m "archive docs/implemented"'), 'allow'));
  await t.test('a directory the tree does not hold is ignored',
    () => assert.equal(archive('mv docs/9-none docs/implemented/'), 'allow'));
  cpSync(join(TESTS, 'fixtures/hooks/clean'), P, { recursive: true });
  await t.test('the archive is allowed once the marker is gone',
    () => assert.equal(archive('mv docs/4-widget docs/implemented/'), 'allow'));
});

// ---------------------------------------------------------------- the allow hook

interface Allow {
  cwd?: string;
  project?: string;
  vars?: Vars;
}

/** The allow hook prints "allow" or nothing: its decision, or ''. The cwd defaults to docs/, the project to P. */
function allowHook(option: string, command: string, { cwd = `${PP}/docs`, project = PP, vars = {} }: Allow = {}): string {
  const line = call('allow-plugin-scripts', { tool_input: { command }, cwd },
    { CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS: option, CLAUDE_PROJECT_DIR: project, ...vars });
  return line === null ? '' : output(line).permissionDecision ?? '';
}

test('the allow hook with allowScripts', async (t) => {
  const allowed = [
    `bash ${R}/scripts/plan/plan.sh validate docs/4-widget/mod/plan.md`,
    `${R}/scripts/design/design.sh settled docs/4-widget`,
    `bash ${R}/scripts/findings/findings.sh add-bug docs/4-widget --summary "a 'quoted' crash"`,
    `bash ${R}/scripts/findings/findings.sh close docs/4-widget RX01 --status fixed`,
    `bash "${R}/scripts/fix/fix.sh" task docs/4-widget/`,
    `bash '${R}/scripts/rework/rework.sh' status docs/4-widget/`,
    `bash ${R}/scripts/cost/cost.sh report 2>&1`,
  ];
  if (ON_WINDOWS) allowed.push(`bash ${mixed(R)}/scripts/upgrade/upgrade.sh status docs/4-widget/`);
  for (const c of allowed) {
    await t.test(`allowScripts on allows: ${c}`, () => assert.equal(allowHook('true', c), 'allow'));
  }
  mkdirSync(join(P, 'scripts/plan'), { recursive: true });
  copyFileSync(join(ROOT, 'plugin/scripts/plan/plan.sh'), join(P, 'scripts/plan/plan.sh'));
  const plan = `bash ${R}/scripts/plan/plan.sh validate x`;
  await t.test('allowScripts off says nothing', () => assert.equal(allowHook('false', plan), ''));
  await t.test('allowScripts unset says nothing', () => assert.equal(allowHook('', plan), ''));
  await t.test('a cwd outside the project says nothing', () => assert.equal(allowHook('true', plan, { cwd: R }), ''));
  await t.test('no project dir says nothing',
    () => assert.equal(allowHook('true', plan, { cwd: PP, project: '' }), ''));
});

test('the allow hook shim', async (t) => {
  const shim = `${R}/scripts/hooks/allow-plugin-scripts.sh`;
  const payload = JSON.stringify({ tool_input: { command: `bash ${R}/scripts/plan/plan.sh validate x` } });
  // Was "no jq says nothing" while the hooks needed jq; the shim now needs only node.
  await t.test('no node says nothing', () => {
    const r = spawnSync(BASH, ['-c','PATH=/nonexistent "$BASH" "$0"', shim],
      { input: payload, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS: 'true' } });
    assert.equal(r.status, 0);
    assert.equal(r.stdout + r.stderr, '');
  });
  await t.test('the shim runs the hook', () => {
    const r = spawnSync(BASH, [shim], {
      input: JSON.stringify({ tool_input: { command: `bash ${R}/scripts/plan/plan.sh validate x` }, cwd: `${PP}/docs` }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS: 'true', CLAUDE_PROJECT_DIR: PP },
    });
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'allow');
  });
});

test("the allow hook with the user's file", async (t) => {
  // The user's own file turns it on where the host has no plugin options; a project file does nothing.
  const home = `${tempDir()}/copilot-home`;
  mkdirSync(home);
  writeFileSync(`${home}/tdd-sdlc.json`, '{"allowScripts": true}\n');
  const claude = { vars: { COPILOT_HOME: home } };
  const copilot = { vars: { COPILOT_HOME: home, COPILOT_CLI: '1' } };
  const plan = `bash ${R}/scripts/plan/plan.sh validate x`;

  await t.test("on Claude Code the user's file alone allows nothing", () => assert.equal(allowHook('', plan, claude), ''));
  await t.test("on Copilot the user's file allows", () => assert.equal(allowHook('', plan, copilot), 'allow'));
  await t.test("an option set to false beats the user's file", () => assert.equal(allowHook('false', plan, copilot), ''));
  await t.test("the user's file allows the Copilot git form", () => assert.equal(
    allowHook('', `${GITRUN} "${R}/scripts/plan/plan.sh" validate docs/4-widget/mod/plan.md`, copilot), 'allow'));
  if (ON_WINDOWS) {
    await t.test('the git form with the project and the cwd spelled differently is allowed', () => assert.equal(
      allowHook('', `${GITRUN} "${R}/scripts/plan/plan.sh" validate x`,
        { ...copilot, cwd: `${PP}/docs`, project: mixed(PP) }), 'allow'));
  }
  await t.test('the git form still refuses a human gate', () => assert.equal(
    allowHook('', `${GITRUN} "${R}/scripts/design/design.sh" approve x docs/4-widget`, copilot), ''));
  await t.test('another git alias is left to the user', () => assert.equal(
    allowHook('', `git -c alias.x='!bash' x "${R}/scripts/plan/plan.sh" validate x`, copilot), ''));
  await t.test('a second -c is left to the user', () => assert.equal(allowHook('',
    `git -c core.pager=evil -c alias.run-script='!bash' run-script "${R}/scripts/plan/plan.sh" x`, copilot), ''));
  await t.test('the git form still refuses a pricing refresh', () => assert.equal(
    allowHook('', `${GITRUN} "${R}/scripts/cost/cost.sh" refresh-pricing`, copilot), ''));

  // Git runs the alias from the repository's top level: a project below it is left to the user.
  mkdirSync(join(P, 'docs/sub'));
  const sub = { ...copilot, cwd: `${PP}/docs/sub`, project: `${PP}/docs/sub` };
  await t.test('the git form from a project inside a larger repository is left to the user',
    () => assert.equal(allowHook('', `${GITRUN} "${R}/scripts/plan/plan.sh" validate x`, sub), ''));
  await t.test('the bash form there is allowed', () => assert.equal(allowHook('', plan, sub), 'allow'));
  rmSync(join(P, 'docs/sub'), { recursive: true });

  // PowerShell strips typographic quotes, splits at Unicode spaces, and reads @ and # itself.
  for (const q of ['\u2018', '\u2019', '\u201a', '\u201b', '\u201c', '\u201d', '\u201e']) {
    await t.test(`a typographic quote is left to the user: ${q}approve${q}`, () => assert.equal(
      allowHook('', `${GITRUN} "${R}/scripts/design/design.sh" ${q}approve${q} x docs/4-widget`, copilot), ''));
  }
  for (const s of ['\u00a0', '\u0085', '\u1680', '\u2000', '\u2003', '\u200a', '\u2028', '\u2029', '\u202f',
    '\u205f', '\u3000']) {
    await t.test(`a Unicode space is left to the user: ${Buffer.from(s).toString('hex')}`, () => assert.equal(
      allowHook('', `${GITRUN} "${R}/scripts/design/design.sh" ${s}approve x docs/4-widget`, copilot), ''));
  }
  await t.test('a Unicode space in the script path is left to the user', () => assert.equal(
    allowHook('', `bash "${R}/scripts\u00a0/plan/plan.sh" validate x`, copilot), ''));
  await t.test('a .. in the script path is left to the user', () => assert.equal(
    allowHook('', `bash ${R}/scripts/hooks/../plan/plan.sh validate x`, copilot), ''));
  for (const c of [`${GITRUN} "${R}/scripts/plan/plan.sh" validate @PWD`,
    `${GITRUN} "${R}/scripts/plan/plan.sh" validate x #y`,
    `bash ${R}/scripts/plan/plan.sh validate x!y`,
    `bash ${R}/scripts/plan/plan.sh validate %TEMP%`]) {
    await t.test(`a word outside the plain set is left to the user: ${c}`, () => assert.equal(allowHook('', c, copilot), ''));
  }
  await t.test('text outside ASCII in a quoted argument is allowed', () => assert.equal(allowHook('',
    `bash ${R}/scripts/findings/findings.sh add-bug docs/4-widget --summary "падает при входе"`, copilot), 'allow'));

  // Windows PowerShell splits an unquoted word at a comma.
  for (const c of [`bash ${R}/scripts/design/design.sh ,approve x`,
    `${GITRUN} "${R}/scripts/cost/cost.sh" ,refresh-pricing`,
    `bash ${R}/scripts/findings/findings.sh close docs/4-widget RX01 --status ,wontfix,`,
    `bash ${R}/scripts/plan/plan.sh validate x,/etc/passwd`]) {
    await t.test(`an unquoted comma is left to the user: ${c}`, () => assert.equal(allowHook('', c, copilot), ''));
  }
  await t.test('a comma inside quotes is allowed', () => assert.equal(allowHook('',
    `bash ${R}/scripts/findings/findings.sh add-bug docs/4-widget --summary "slow, then fails"`, copilot), 'allow'));
  if (ON_WINDOWS) {
    await t.test('a cwd and a script path in another case are allowed', () => assert.equal(allowHook('',
      `bash "${mixed(R).toLowerCase()}/scripts/plan/plan.sh" validate x`,
      { ...copilot, cwd: windows(`${PP}/docs`).toLowerCase() }), 'allow'));
  }

  // Copilot's own payload: the shell tool reported as Bash, its extra fields, a Windows cwd.
  const cwd = ON_WINDOWS ? windows(PP) : PP;
  await t.test("Copilot's payload is allowed", () => {
    const line = call('allow-plugin-scripts', {
      hook_event_name: 'PreToolUse', cwd, tool_name: 'Bash',
      tool_input: { command: `${GITRUN} "${R}/scripts/plan/plan.sh" status`, description: 'Run plan', mode: 'sync',
        initial_wait: 600 },
    }, { ...copilot.vars, CLAUDE_PROJECT_DIR: cwd });
    assert.equal(output(line).permissionDecision, 'allow');
  });

  writeFileSync(join(P, '.tdd-sdlc.json'), '{"allowScripts": true}\n');
  writeFileSync(`${home}/tdd-sdlc.json`, '{"allowScripts": false}\n');
  await t.test("a user's file set to false says nothing, whatever the project holds",
    () => assert.equal(allowHook('', plan, copilot), ''));
  rmSync(join(P, '.tdd-sdlc.json'));
  writeFileSync(`${home}/tdd-sdlc.json`, 'allowScripts: true\n');
  await t.test("a malformed user's file says nothing", () => assert.equal(allowHook('', plan, copilot), ''));
  rmSync(home, { recursive: true });
  await t.test("no user's file says nothing", () => assert.equal(allowHook('', plan, copilot), ''));
});

test('the allow hook leaves the rest to the user', async (t) => {
  for (const c of [`bash ${R}/scripts/plan/plan.sh validate x; rm -rf docs`,
    `bash ${R}/scripts/plan/plan.sh validate x && git push`,
    `bash ${R}/scripts/plan/plan.sh validate $(whoami)`,
    `bash ${R}/scripts/plan/plan.sh validate x | tee y`,
    `bash ${R}/scripts/hooks/record-agent-cost.sh`,
    `bash ${R}/scripts/plan/../design/plan.sh x`,
    `bash ${PP}/scripts/plan/plan.sh validate x`,
    `bash ${R}/scripts/plan/plan.shx validate`,
    'bash scripts/plan/plan.sh validate x',
    `bash ${R}/scripts/design/design.sh approve "ds-usova" docs/4-widget`,
    `bash ${R}/scripts/cost/cost.sh refresh-pricing`,
    `bash ${R}/scripts/findings/findings.sh init /c/Users/x/evil.md --title x`,
    `bash ${R}/scripts/findings/findings.sh init C:/Users/x/evil.md`,
    `bash ${R}/scripts/findings/findings.sh init ~/evil.md`,
    `bash ${R}/scripts/findings/findings.sh init docs/../../evil.md`,
    `bash ${R}/scripts/plan/plan.sh stubs --file=/etc/plan.md`,
    `bash ${R}/scripts/plan/plan.sh validate \`whoami\``,
    `bash ${R}/scripts/plan/plan.sh validate x > out.md`,
    `bash ${R}/scripts/plan/plan.sh validate < in.md`,
    `bash ${R}/scripts/plan/plan.sh validate {a,b}`,
    `bash ${R}/scripts/plan/plan.sh validate x\\ y`,
    `bash ${R}/scripts/plan/plan.sh validate x\nrm -rf docs`,
    `bash ${R}/scripts/plan/plan.sh validate x\r`,
    `bash ${R}/scripts/plan/plan.sh\tvalidate x`,
    `bash -c '${R}/scripts/plan/plan.sh validate x'`,
    `bash --rcfile x ${R}/scripts/plan/plan.sh validate x`,
    `X=1 bash ${R}/scripts/plan/plan.sh validate x`,
    `BASH_ENV=evil.sh bash ${R}/scripts/plan/plan.sh validate x`,
    `bash "${R}/scripts/plan/plan.sh"x validate`,
    `bash "${R}/scripts/plan/plan.sh validate x`,
    `bash ${R}/scripts/plan/plan.sh validate x 2>&1 `,
    `bash ${R}/scripts/plan/plan validate x`,
    `bash ${R}/scripts/plan/plan.sh tick RU01 --file .?/other/plan.md`,
    `bash ${R}/scripts/plan/plan.sh tick RU01 --file [.][.]/x.md`,
    `bash ${R}/scripts/plan/plan.sh validate docs/*`,
    `bash ${R}/scripts/design/design.sh appr?ve x docs/4-widget`,
    `bash ${R}/scripts/plan/plan.sh validate =bash`,
    `bash ${R}/scripts/plan/plan.sh stubs --file=~/plan.md`,
    `bash ${R}/scripts/plan/plan.sh stubs --file=C:/plan.md`,
    `bash ${R}/scripts/findings/findings.sh close docs/4-widget RX01 --status wontfix`,
    `bash ${R}/scripts/findings/findings.sh close docs/4-widget RX01 --status=wontfix`]) {
    await t.test(`allowScripts on leaves to the user: ${c}`, () => assert.equal(allowHook('true', c), ''));
  }
});
