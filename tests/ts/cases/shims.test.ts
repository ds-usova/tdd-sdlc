// The shims and the hooks.json command lines, run as a host runs them: through bash, from another directory,
// by a path spelled with slashes and, on Windows, with backslashes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { BASH, ROOT } from '../helpers.ts';
import { ON_WINDOWS, posix, windows } from '../support/hooks-agents-activity.ts';
import { repo, tempDir } from '../support/repo.ts';

/** The plugin root with forward slashes: C:/x/plugin on Windows. */
const PLUGIN = `${ROOT.replace(/\\/g, '/')}/plugin`;
const SCRIPTS = ['plan', 'design', 'fix', 'rework', 'upgrade', 'findings', 'cost'];
const HOOKS = readdirSync(`${PLUGIN}/scripts/hooks`).filter((f) => f.endsWith('.sh')).map((f) => f.slice(0, -3));

/** The ways a host may spell an absolute path: with slashes everywhere, and with backslashes on Windows. */
const SPELLINGS: { name: string; spell: (path: string) => string }[] = [
  { name: 'forward-slash', spell: (path) => path },
  ...(ON_WINDOWS ? [{ name: 'backslash', spell: windows }] : []),
];

const elsewhere = tempDir();

function bash(args: string[], input = '', env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync(BASH, args, { cwd: elsewhere, input, env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** The environment of a node that reports itself as 18: a preload replaces `process.versions` before the bundle. */
const AS_18 = "Object.defineProperty(process,'versions',{value:{...process.versions,node:'18.19.0'}})";
const NODE_18: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: `--import=data:text/javascript,${AS_18}` };

test('there are six hook shims', () => assert.equal(HOOKS.length, 6));

for (const name of SCRIPTS) {
  for (const { name: how, spell } of SPELLINGS) {
    test(`${name}.sh runs by a ${how} path from another directory`, () => {
      const r = bash([spell(`${PLUGIN}/scripts/${name}/${name}.sh`), '--help']);
      assert.equal(r.code, 0, r.err);
      assert.match(r.out, new RegExp(name));
    });
  }
  test(`${name}.sh without node exits 127 and names node`, () => {
    const r = bash(['-c', 'PATH=/nonexistent "$BASH" "$0" --help', `${PLUGIN}/scripts/${name}/${name}.sh`]);
    assert.equal(r.code, 127);
    assert.match(r.err, /Node\.js/);
  });
  test(`${name}.sh on node 18 exits 127 and names both versions`, () => {
    const r = bash([`${PLUGIN}/scripts/${name}/${name}.sh`, '--help'], '', NODE_18);
    assert.equal(r.code, 127);
    assert.equal(r.out, '');
    assert.equal(r.err, `${name}.sh needs Node.js 20 or later, found 18.19.0\n`);
  });
}

for (const hook of HOOKS) {
  for (const { name: how, spell } of SPELLINGS) {
    test(`${hook}.sh by a ${how} path from another directory decides nothing on an empty payload`, () => {
      const r = bash([spell(`${PLUGIN}/scripts/hooks/${hook}.sh`)], '{}');
      assert.equal(r.code, 0, r.err);
      assert.equal(r.out, '');
      assert.equal(r.err, '');
    });
  }
  test(`${hook}.sh without node exits 0 and prints nothing`, () => {
    const r = bash(['-c', 'PATH=/nonexistent "$BASH" "$0"', `${PLUGIN}/scripts/hooks/${hook}.sh`], '{}');
    assert.equal(r.code, 0);
    assert.equal(r.out + r.err, '');
  });
  test(`${hook}.sh on node 18 exits 0, decides nothing and says why in one line`, () => {
    const r = bash([`${PLUGIN}/scripts/hooks/${hook}.sh`], '{}', NODE_18);
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
    assert.equal(r.err, `tdd-sdlc: the ${hook} hook needs Node.js 20 or later, found 18.19.0, and decided nothing\n`);
  });
}

const COMMANDS: string[] = [];
const config = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, 'utf8'));
for (const groups of Object.values(config.hooks) as { hooks: { command: string }[] }[][]) {
  for (const group of groups) for (const h of group.hooks) COMMANDS.push(h.command);
}

test('hooks.json runs every hook shim', () => assert.equal(COMMANDS.length, HOOKS.length));

/** A hooks.json command as a host fills it in: the root substituted, or the whole path written natively. */
const FILLED: { name: string; fill: (command: string) => string }[] = SPELLINGS.flatMap(({ name, spell }) => [
  { name: `a ${name} plugin root`, fill: (c: string) => c.split('${CLAUDE_PLUGIN_ROOT}').join(spell(PLUGIN)) },
  ...(name === 'backslash'
    ? [{ name: 'a backslash path throughout', fill: (c: string) => c.replace(/"\$\{CLAUDE_PLUGIN_ROOT\}([^"]*)"/,
      (_, rest: string) => `"${windows(PLUGIN + rest)}"`) }]
    : []),
]);

for (const command of COMMANDS) {
  for (const { name: how, fill } of FILLED) {
    const line = fill(command);
    const shim = /hooks\/([a-z-]+\.sh)/.exec(command)?.[1] ?? command;
    test(`the hooks.json line for ${shim} runs with ${how}`, () => {
      const r = bash(['-c', line], '{}');
      assert.equal(r.code, 0, r.err);
      assert.equal(r.err, '');
    });
  }
}

test('on windows the copilot session mapping keeps COPILOT_HOME as bash spells it', { skip: !ON_WINDOWS }, () => {
  const project = tempDir();
  repo(project);
  const home = `${posix(tempDir())}/copilot`;
  const env: NodeJS.ProcessEnv = { ...process.env, COPILOT_CLI: '1', COPILOT_HOME: home };
  delete env.MSYS2_ENV_CONV_EXCL;
  const payload = JSON.stringify({
    session_id: 'sess-shim',
    cwd: project,
    tool_input: { command: 'bash /p/scripts/plan/plan.sh status docs/7-add-widget' },
  });
  const r = bash([`${PLUGIN}/scripts/hooks/map-session-to-task.sh`], payload, env);
  assert.equal(r.code, 0, r.err);
  const mapping = readFileSync(`${project}/.git/tdd-sdlc/sessions/sess-shim`, 'utf8').split('\n');
  assert.equal(mapping[0], 'docs/7-add-widget');
  assert.equal(mapping[1], `${home}/session-state/sess-shim/events.jsonl`);
});
