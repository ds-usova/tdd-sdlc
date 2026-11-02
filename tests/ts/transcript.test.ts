// The transcript rules both readers share: the stop hook's (agentUsage, copilotUsage, costLine) and the report's
// (readTranscript, sessionUsage, sessionCost, transcriptEvents). Each test feeds one input to both and pins what
// each makes of it, so a rule they share is seen to agree and a place they differ stays as it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Io } from '../../plugin/scripts/src/core/io.ts';
import type { Obj } from '../../plugin/scripts/src/core/json.ts';
import { jsonLines, jsonObject, toJson } from '../../plugin/scripts/src/core/json.ts';
import { linesOfFile } from '../../plugin/scripts/src/core/files.ts';
import { active, span } from '../../plugin/scripts/src/core/time.ts';
import { agentUsage, copilotUsage, readTranscript } from '../../plugin/scripts/src/core/transcript.ts';
import { NotUtc, transcriptEvents } from '../../plugin/scripts/src/core/transcript-events.ts';
import { recordAgentCost } from '../../plugin/scripts/src/hooks/agent-cost.ts';
import { costLine } from '../../plugin/scripts/src/hooks/agent-cost-line.ts';
import { claudeCode, copilot as copilotHost, detectHost } from '../../plugin/scripts/src/hooks/agent-host.ts';
import type { Run } from '../../plugin/scripts/src/hooks/agent-run.ts';
import { parseHeader } from '../../plugin/scripts/src/hooks/assignment-header.ts';
import type { HookEnv } from '../../plugin/scripts/src/hooks/hook.ts';
import { sessionCost, sessionUsage } from '../../plugin/scripts/src/cost/sessions.ts';
import { ROOT } from './helpers.ts';
import { repo, tempDir } from './support/repo.ts';

/** Asserts the value prints as the JSON pinned under the label, key order included. */
function pinned(label: string, v: unknown): void {
  assert.equal(JSON.stringify(v), PINS[label], label);
}

const PLUGIN = join(ROOT, 'plugin').replace(/\\/g, '/');

const user = (content: unknown, timestamp: unknown, extra: Obj = {}): Obj =>
  ({ type: 'user', timestamp, ...extra, message: { content } }) as Obj;
const turn = (id: string | null, timestamp: unknown, usage?: Obj, model = 'claude-x'): Obj =>
  ({ type: 'assistant', timestamp, message: { ...(id === null ? {} : { id }), model, ...(usage ? { usage } : {}), content: [] } }) as Obj;
const at = (hms: string): string => `2026-09-08T${hms}Z`;

function io(): Io & { said: string[] } {
  const said: string[] = [];
  return { cwd: '.', repoRoot: '.', out: () => {}, err: (l) => said.push(l), said };
}

/** The intervals as [state, started, ended, seconds]. */
function intervals(rows: Obj[], from: string, to: string): (string | number)[][] {
  return transcriptEvents(rows, 'lane', from, to).map((e) => [e.state, e.started, e.ended, e.seconds]);
}

function run(rows: Obj[], copilot = false): Run {
  return {
    id: 'x1', session: 's', agent: 'red-unit', parent: '', metaModel: 'meta-model', host: copilot ? copilotHost : claudeCode, rows, prompt: 'go',
    header: parseHeader('go'), plan: '', task: 'docs/7-a', root: '/x',
  };
}

// ---------------------------------------------------------------- Claude Code token sums

const SUMS = [
  user('go', at('14:00:00')),
  turn('m1', at('14:00:10'), { input_tokens: 5, output_tokens: 1, cache_creation_input_tokens: 7 }),
  turn('m2', at('14:00:12'), {
    input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 10,
    cache_creation: { ephemeral_5m_input_tokens: 2, ephemeral_1h_input_tokens: 3 },
  }, 'claude-y'),
  // m1 again, written after m2 and stamped before it: its last line wins.
  turn('m1', at('14:00:11'), { input_tokens: 5, output_tokens: 4, cache_creation_input_tokens: 7 }),
  turn(null, at('14:00:14')),
  turn('m3', at('14:00:20'), { input_tokens: 2, cache_creation: { ephemeral_1h_input_tokens: 4 }, cache_creation_input_tokens: 99 }),
  turn('m4', at('14:00:21'), { input_tokens: 1, cache_creation: { ephemeral_5m_input_tokens: null }, cache_creation_input_tokens: 50 }),
  turn('m0', at('14:00:22'), { output_tokens: 1 }, 'claude-y'),
];

test('repeated ids, missing usage and both cache TTLs: the hook sums every message, the report each model', () => {
  const u = agentUsage(SUMS);
  pinned('sums.hook', u);
  const s = sessionUsage(SUMS, at('14:00:00'), at('14:00:22'));
  pinned('sums.report', s);
});

test('the report sums a window by its first 19 characters, both ends in; the hook sums every line', () => {
  const rows = [
    turn('m1', '2026-09-08T13:59:59.999Z', { input_tokens: 1 }),
    turn('m2', '2026-09-08T14:00:00.500Z', { input_tokens: 2 }),
    turn('m3', '2026-09-08T14:10:00.999Z', { input_tokens: 4 }),
    turn('m4', '2026-09-08T14:10:01.000Z', { input_tokens: 8 }),
    turn('m5', undefined, { input_tokens: 16 }),
  ];
  pinned('window.hook', agentUsage(rows));
  pinned('window.report', sessionUsage(rows, '2026-09-08T14:00:00.900Z', '2026-09-08T14:10:00.000Z'));
});

test('an empty transcript sums to nothing in both', () => {
  pinned('empty.hook', agentUsage([]));
  pinned('empty.report', sessionUsage([], at('14:00:00'), at('14:10:00')));
  pinned('empty.line', toJson(jsonObject(costLine(run([]), agentUsage([]), 0, '+0200', () => {}))));
});

// ---------------------------------------------------------------- the idle rule

const IDLE = [
  user('go', at('14:00:00')),
  turn('m1', at('14:00:10'), { input_tokens: 1 }),
  user('resume one', at('14:10:00')),
  turn('m2', at('14:10:00')),
  user('resume equal', at('14:10:00')),
  turn('m3', at('14:10:05')),
  user('resume early', at('14:09:00')),
  { type: 'progress', timestamp: '' } as Obj,
  user('after an empty timestamp', at('14:12:00')),
  { type: 'progress', timestamp: 5 } as Obj,
  user('after a number', at('14:13:00')),
  user('This session is being continued from a previous conversation.', at('14:14:00'), { isCompactSummary: true }),
  user([{ type: 'tool_result', tool_use_id: 't1' }], at('14:14:30')),
  turn('m4', at('14:15:00')),
];

test('the idle rule: the hook keeps every resume as found, the timeline cuts and drops', () => {
  const u = agentUsage(IDLE);
  pinned('idle.hook', [u.idle, u.started, u.ended, span(u.started, u.ended), active(span(u.started, u.ended), u.idle)]);
  pinned('idle.events', intervals(IDLE, at('14:00:00'), at('14:15:00')));
  pinned('idle.events.cut', intervals(IDLE, at('14:05:00'), at('14:12:30')));
});

test('a resume stamped with a trailing newline: the hook trims it, the timeline refuses it', () => {
  const rows = [user('go', at('14:00:00')), turn('m1', at('14:00:10')), user('resume', `${at('14:05:00')}\n`)];
  const u = agentUsage(rows);
  pinned('newline.hook', [u.idle, u.started, u.ended]);
  assert.throws(() => transcriptEvents(rows, 'lane', at('14:00:00'), at('14:06:00')), NotUtc);
});

test('a timestamp with an offset: the hook reads its clock as UTC, the timeline refuses it, the report compares text', () => {
  const rows = [
    user('go', '2026-09-08T16:00:00+02:00'),
    turn('m1', '2026-09-08T16:00:10+02:00', { input_tokens: 1 }),
    user('resume', '2026-09-08T16:05:00+02:00'),
    turn('m2', '2026-09-08T16:05:10+02:00', { output_tokens: 2 }),
  ];
  const u = agentUsage(rows);
  pinned('offset.hook', [u.idle, u.started, u.ended, span(u.started, u.ended), active(span(u.started, u.ended), u.idle)]);
  assert.throws(() => transcriptEvents(rows, 'lane', at('14:00:00'), at('14:10:00')), NotUtc);
  pinned('offset.report.utc', sessionUsage(rows, at('14:00:00'), at('14:10:00')));
  pinned('offset.report.local', sessionUsage(rows, at('16:00:00'), at('16:05:10')));
});

test('a model turn of exactly ten minutes is model work; a second more is a pause', () => {
  const rows = [
    user('go', at('14:00:00')),
    turn('m1', at('14:10:00')),
    user([{ type: 'text', text: 'more' }], at('14:10:00')),
    turn('m2', at('14:20:01')),
  ];
  pinned('pause.events', transcriptEvents(rows, 'lane', at('14:00:00'), at('14:20:01')).map((e) => [e.state, e.summary, e.seconds]));
  pinned('pause.hook', agentUsage(rows).idle);
});

test("the hook's cost line for a Claude Code run, byte for byte", () => {
  const rows = [...IDLE.slice(0, 7), turn('m9', at('14:09:30'), { input_tokens: 3, output_tokens: 1 })];
  const u = agentUsage(rows);
  pinned('claude.line', toJson(jsonObject(costLine(run(rows), u, 12, '+0200', () => {}))));
});

// ---------------------------------------------------------------- Copilot CLI

const MARKER = { type: 'session.start', id: 'e0', timestamp: at('14:00:00'), data: { producer: 'copilot-agent' } };

// Prices in nano-AIU per thousand tokens, near a current model's: a call costs cents.
const priced = (out: number, input = 0): Obj => ({
  copilotUsage: {
    tokenDetails: [
      { tokenType: 'input', tokenCount: input, costPerBatch: 333333333, batchSize: 1000 },
      { tokenType: 'output', tokenCount: out, costPerBatch: 1666666667, batchSize: 1000 },
      { tokenType: 'cache_write', tokenCount: 3, costPerBatch: 416666667, batchSize: 1000 },
    ],
  },
});

/** A usage record; agentId undefined makes it the session's own. */
function call(id: string | undefined, agentId: string | null | undefined, timestamp: string, usage: Obj): Obj {
  return {
    type: 'session.usage_record', ...(id === undefined ? {} : { id }), ...(agentId === undefined ? {} : { agentId }),
    timestamp, data: { usage },
  } as Obj;
}

/** The calls both readers get: the hook as agent a1's, the report as the session's own. */
function calls(agentId: string | undefined): Obj[] {
  return [
    call('c1', agentId, at('14:00:05'), {
      model: 'gpt-a', inputTokens: 1000, cacheReadTokens: 600, cacheWriteTokens: 100, cacheTtlSeconds: 300,
      outputTokens: 50, maxPromptTokens: 128000, ...priced(50, 300),
    }),
    // A compaction: its events carry no usage; the call it makes is a usage record like any other.
    { type: 'session.compaction_start', timestamp: at('14:00:06'), ...(agentId ? { agentId } : {}) } as Obj,
    { type: 'session.compaction_complete', timestamp: at('14:00:07'), data: { compactionTokensUsed: { input: 500 } } } as Obj,
    call('c2', agentId, at('14:00:08'), { model: 'gpt-a', inputTokens: 500, outputTokens: 20 }),
    // Less input than cache read and write together.
    call('c3', agentId, at('14:00:09'), {
      model: 'gpt-b', inputTokens: 200, cacheReadTokens: 150, cacheWriteTokens: 100, cacheTtlSeconds: 3600,
      outputTokens: 5, maxPromptTokens: 64000, ...priced(5),
    }),
    // The same event id twice.
    call('c3', agentId, at('14:00:10'), { model: 'gpt-b', inputTokens: 10, outputTokens: 1, maxPromptTokens: 64000, ...priced(1) }),
    // No id, no tokens, no window.
    call(undefined, agentId, at('14:00:11'), { model: 'gpt-b', ...priced(0) }),
    // tokenDetails false.
    call('c5', agentId, at('14:00:12'), { model: 'gpt-c', inputTokens: 30, outputTokens: 3, copilotUsage: { tokenDetails: false } }),
  ];
}

function copilotLog(lines: (Obj | string)[]): string {
  const dir = tempDir();
  writeFileSync(`${dir}/events.jsonl`, `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`);
  return `${dir}/events.jsonl`;
}

test("a Copilot log: the report reads the session's own calls, the hook an agent's", () => {
  const path = copilotLog([
    MARKER,
    { type: 'user.message', timestamp: at('14:00:01'), data: { content: 'go' } },
    ...calls(undefined),
    // A sub-agent's call, and one whose agent is null.
    call('s1', 'a1', at('14:00:13'), { model: 'gpt-a', inputTokens: 9999 }),
    call('s2', null, at('14:00:14'), { model: 'gpt-a', inputTokens: 7, outputTokens: 7 }),
    '{"type":',
    '[1,2]',
  ]);
  const said = io();
  const read = readTranscript(said, 'abcdefgh-1', path);
  pinned('copilot.read', [read.copilot, read.rows, said.said]);
  const usage = sessionUsage(read.rows, at('14:00:00'), at('14:00:14'));
  pinned('copilot.report', usage);
  pinned('copilot.cost', sessionCost('s', { transcript: path, from: at('14:00:00'), to: at('14:00:14'), offset: '+0200' }, usage, new Map()));

  const rows = [MARKER as Obj, { type: 'user.message', agentId: 'a1', timestamp: at('14:00:01'), data: { content: 'go' } } as Obj,
    ...calls('a1'), call('o1', undefined, at('14:00:13'), { model: 'gpt-a', inputTokens: 9999 }),
    { type: 'tool.execution_start', agentId: 'a1', timestamp: at('14:00:20') } as Obj];
  const hook = copilotUsage(rows, 'a1');
  pinned('copilot.hook', hook);
  pinned('copilot.line', toJson(jsonObject(costLine(run(rows, true), hook, 0, '+0200', () => {}))));
});

/** The same calls read by the hook, as agent a1's, and by the report, as the session's own. */
function bothWays(make: (agentId: string | undefined) => Obj[]): { hook: ReturnType<typeof copilotUsage>; report: ReturnType<typeof sessionUsage> } {
  const read = readTranscript(io(), 's', copilotLog([MARKER, ...make(undefined)]));
  return { hook: copilotUsage(make('a1'), 'a1'), report: sessionUsage(read.rows, at('14:00:00'), at('14:59:00')) };
}

test('dollars: the hook sums nano-AIU and divides once, the report divides each call and rounds the session', () => {
  const both = bothWays((a) => [
    call('c1', a, at('14:00:05'), { model: 'gpt-a', inputTokens: 1000, outputTokens: 50, ...priced(50, 300) }),
    call('c2', a, at('14:00:06'), { model: 'gpt-a', inputTokens: 700, outputTokens: 70, ...priced(70, 700) }),
    call('c3', a, at('14:00:07'), { model: 'gpt-a', inputTokens: 10, outputTokens: 1, ...priced(1, 10) }),
  ]);
  pinned('dollars', both);
  pinned('dollars.cost', sessionCost('s', { transcript: '', from: at('14:00:00'), to: at('14:59:00'), offset: '' }, both.report, new Map()).usd);
});

test('less input than cache read and write: the hook peaks at the input, the report at their sum', () => {
  pinned('peak', bothWays((a) => [call('c1', a, at('14:00:05'), {
    model: 'gpt-b', inputTokens: 200, cacheReadTokens: 150, cacheWriteTokens: 100, cacheTtlSeconds: 3600, outputTokens: 5,
  })]));
});

test('tokenDetails false: the hook has no dollars, the report prices the call at nothing', () => {
  pinned('false', bothWays((a) => [call('c1', a, at('14:00:05'), { model: 'gpt-c', inputTokens: 30, copilotUsage: { tokenDetails: false } })]));
});

test('one event id twice and a call with no tokens: the hook counts both, the report neither twice nor empty', () => {
  pinned('dup', bothWays((a) => [
    call('c1', a, at('14:00:05'), { model: 'gpt-b', inputTokens: 20, outputTokens: 2, maxPromptTokens: 64000, ...priced(2) }),
    call('c1', a, at('14:00:06'), { model: 'gpt-b', inputTokens: 10, outputTokens: 1, maxPromptTokens: 64000, ...priced(1) }),
    call(undefined, a, at('14:00:07'), { model: 'gpt-b', ...priced(0) }),
  ]));
});

test("a last call without a window: the hook's window is null, the report's the last one written", () => {
  pinned('window', bothWays((a) => [
    call('c1', a, at('14:00:05'), { model: 'gpt-b', inputTokens: 20, maxPromptTokens: 64000 }),
    call('c2', a, at('14:00:06'), { model: 'gpt-b', inputTokens: 10 }),
  ]));
});

// ---------------------------------------------------------------- reading a file

test('a Claude Code transcript is read cut to what the report reads', () => {
  const dir = tempDir();
  writeFileSync(`${dir}/t.jsonl`, [
    '\uFEFF' + JSON.stringify(user('a prompt', at('14:00:00'), { uuid: 'u1', cwd: '/x' })),
    '{"type":"assistant","timestamp":',
    '"just a string"',
    JSON.stringify({ type: 'summary', summary: 'no timestamp' }),
    JSON.stringify({
      type: 'assistant', timestamp: at('14:00:05'), requestId: 'r',
      message: {
        id: 'm1', model: 'claude-x', role: 'assistant', usage: { input_tokens: 1 },
        content: [
          { type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'hi' },
          { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' }, caller: 'x' }, 'odd',
        ],
      },
    }),
    JSON.stringify({ type: 'user', timestamp: at('14:00:06'), message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'big' }] } }),
    JSON.stringify({ type: 'system', timestamp: at('14:00:07'), message: 'not an object' }),
    JSON.stringify({ timestamp: at('14:00:08'), message: { content: null } }),
    '',
  ].join('\r\n'));
  const said = io();
  const read = readTranscript(said, 'abcdefgh-1', `${dir}/t.jsonl`);
  pinned('claude.read', [read.copilot, read.rows, said.said]);
  pinned('claude.hookrows', jsonLines(linesOfFile(`${dir}/t.jsonl`)).length);
});

test('an empty transcript reads as no rows, not Copilot', () => {
  const dir = tempDir();
  writeFileSync(`${dir}/t.jsonl`, '');
  const said = io();
  const read = readTranscript(said, 'abcdefgh-1', `${dir}/t.jsonl`);
  pinned('emptyfile.read', [read.copilot, read.rows, said.said]);
});

// ---------------------------------------------------------------- is this a Copilot log

function stopEnv(): HookEnv {
  return {
    pluginRoot: PLUGIN, vars: {}, now: () => new Date('2026-09-08T14:00:00Z'), offset: () => '+0200',
    script: () => ({ code: 1, out: [], err: [] }), warn: () => {},
  };
}

/** Stops Copilot agent a1 on a session log whose first line is `first`; true when a cost line was written. */
function copilotStop(first: string): { recorded: boolean; report: boolean } {
  const dir = tempDir();
  repo(dir);
  mkdirSync(`${dir}/docs/7-a/m`, { recursive: true });
  writeFileSync(`${dir}/docs/7-a/m/plan.md`, '# Plan\n');
  const log = `${dir}/events.jsonl`;
  writeFileSync(log, [
    first,
    JSON.stringify({ type: 'user.message', agentId: 'a1', timestamp: at('14:00:01'), data: { content: 'Run docs/7-a/m/plan.md.' } }),
    JSON.stringify(call('c1', 'a1', at('14:00:05'), { model: 'gpt-a', inputTokens: 10, outputTokens: 1 })),
  ].join('\n'));
  recordAgentCost({ session_id: 's', agent_id: 'a1', agent_type: 'red-unit', transcript_path: log, cwd: dir }, stopEnv());
  return { recorded: existsSync(`${dir}/docs/7-a/review/cost.jsonl`), report: readTranscript(io(), 's', log).copilot };
}

test('a Copilot log is known by its first line: the hook reads only its first 64 KB, the report all of it', () => {
  const short = JSON.stringify(MARKER);
  const long = JSON.stringify({ type: 'session.start', pad: 'x'.repeat(70000), data: { producer: 'copilot-agent' } });
  pinned('first.short', copilotStop(short));
  pinned('first.bom', copilotStop(`\uFEFF${short}`));
  pinned('first.crlf', copilotStop(`${short}\r`));
  pinned('first.long', copilotStop(long));
  pinned('first.blank', copilotStop(`\n${short}`));
});

test('the host is Copilot CLI only when the agent transcript is missing and the session log is Copilot\'s', () => {
  const log = copilotLog([MARKER]);
  const dir = tempDir();
  writeFileSync(`${dir}/agent-x1.jsonl`, '{}\n');
  writeFileSync(`${dir}/session.jsonl`, '{"type":"user"}\n');
  assert.equal(detectHost(`${dir}/none.jsonl`, log), copilotHost);
  assert.equal(detectHost(`${dir}/agent-x1.jsonl`, log), claudeCode);
  assert.equal(detectHost(`${dir}/none.jsonl`, `${dir}/session.jsonl`), claudeCode);
  assert.equal(detectHost(`${dir}/none.jsonl`, `${dir}/none-either.jsonl`), claudeCode);
});

// ---------------------------------------------------------------- what each reader made of its input, pinned before
// the two readers became one

const PINS: { [label: string]: string } = {
  'sums.hook': String.raw`{"input":9,"output":7,"cacheRead":10,"cacheCreate5m":9,"cacheCreate1h":7,"turns":6,"peakCtx":16,"model":"claude-y","started":"2026-09-08T14:00:00Z","ended":"2026-09-08T14:00:22Z","idle":[],"usd":null,"window":null}`,
  'sums.report': String.raw`[{"model":"claude-x","tokens":{"input":8,"output":4,"cache5m":7,"cache1h":4,"cacheRead":0},"turns":3,"peak":12,"usd":null,"window":""},{"model":"claude-y","tokens":{"input":1,"output":3,"cache5m":2,"cache1h":3,"cacheRead":10},"turns":2,"peak":16,"usd":null,"window":""}]`,
  'window.hook': String.raw`{"input":31,"output":0,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":5,"peakCtx":16,"model":"claude-x","started":"2026-09-08T13:59:59.999Z","ended":"2026-09-08T14:10:01.000Z","idle":[],"usd":null,"window":null}`,
  'window.report': String.raw`[{"model":"claude-x","tokens":{"input":6,"output":0,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":2,"peak":4,"usd":null,"window":""}]`,
  'empty.hook': String.raw`{"input":0,"output":0,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":0,"peakCtx":0,"model":"","started":"","ended":"","idle":[],"usd":null,"window":null}`,
  'empty.report': String.raw`[]`,
  'empty.line': String.raw`"{\"id\":\"x1\",\"started\":\"\",\"ended\":\"\",\"session\":\"s\",\"agent\":\"red-unit\",\"model\":\"meta-model\",\"turns\":0,\"tokens\":{\"input\":0,\"output\":0,\"cache_read\":0,\"cache_create_5m\":0,\"cache_create_1h\":0},\"peak_ctx\":0,\"seconds\":0,\"active\":0,\"idle\":[],\"activity\":[],\"offset\":\"+0200\"}"`,
  'idle.hook': String.raw`[[["2026-09-08T14:00:10Z","2026-09-08T14:10:00Z"],["2026-09-08T14:10:00Z","2026-09-08T14:10:00Z"],["2026-09-08T14:10:05Z","2026-09-08T14:09:00Z"],["","2026-09-08T14:12:00Z"],["5","2026-09-08T14:13:00Z"],["2026-09-08T14:13:00Z","2026-09-08T14:14:00Z"]],"2026-09-08T14:00:00Z","2026-09-08T14:15:00Z",900,250]`,
  'idle.events': String.raw`[["model","2026-09-08T14:00:00Z","2026-09-08T14:00:10Z",10],["paused","2026-09-08T14:00:10Z","2026-09-08T14:10:00Z",590],["model","2026-09-08T14:10:00Z","2026-09-08T14:10:05Z",5],["paused","2026-09-08T14:12:00Z","2026-09-08T14:13:00Z",60],["paused","2026-09-08T14:13:00Z","2026-09-08T14:14:00Z",60],["model","2026-09-08T14:14:30Z","2026-09-08T14:15:00Z",30]]`,
  'idle.events.cut': String.raw`[["paused","2026-09-08T14:05:00Z","2026-09-08T14:10:00Z",300],["model","2026-09-08T14:10:00Z","2026-09-08T14:10:05Z",5],["paused","2026-09-08T14:12:00Z","2026-09-08T14:12:30Z",30]]`,
  'newline.hook': String.raw`[[["2026-09-08T14:00:10Z","2026-09-08T14:05:00Z"]],"2026-09-08T14:00:00Z","2026-09-08T14:05:00Z"]`,
  'offset.hook': String.raw`[[["2026-09-08T16:00:10+02:00","2026-09-08T16:05:00+02:00"]],"2026-09-08T16:00:00+02:00","2026-09-08T16:05:10+02:00",310,20]`,
  'offset.report.utc': String.raw`[]`,
  'offset.report.local': String.raw`[{"model":"claude-x","tokens":{"input":1,"output":2,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":2,"peak":1,"usd":null,"window":""}]`,
  'pause.events': String.raw`[["model","claude-x",600],["paused","Long gap between input and response; model activity was not observed",601]]`,
  'pause.hook': String.raw`[]`,
  'claude.line': String.raw`"{\"id\":\"x1\",\"started\":\"2026-09-08T14:00:00Z\",\"ended\":\"2026-09-08T14:09:30Z\",\"session\":\"s\",\"agent\":\"red-unit\",\"model\":\"claude-x\",\"turns\":4,\"tokens\":{\"input\":4,\"output\":1,\"cache_read\":0,\"cache_create_5m\":0,\"cache_create_1h\":0},\"peak_ctx\":3,\"seconds\":570,\"active\":0,\"idle\":[[\"2026-09-08T14:00:10Z\",\"2026-09-08T14:10:00Z\"],[\"2026-09-08T14:10:00Z\",\"2026-09-08T14:10:00Z\"],[\"2026-09-08T14:10:05Z\",\"2026-09-08T14:09:00Z\"]],\"activity\":[{\"lane\":\"x1\",\"state\":\"model\",\"tool\":\"\",\"summary\":\"claude-x\",\"started\":\"2026-09-08T14:00:00Z\",\"ended\":\"2026-09-08T14:00:10Z\",\"incomplete\":false,\"seconds\":10},{\"lane\":\"x1\",\"state\":\"paused\",\"tool\":\"\",\"summary\":\"waiting for resume\",\"started\":\"2026-09-08T14:00:10Z\",\"ended\":\"2026-09-08T14:09:30Z\",\"incomplete\":false,\"seconds\":560},{\"lane\":\"x1\",\"state\":\"model\",\"tool\":\"\",\"summary\":\"claude-x\",\"started\":\"2026-09-08T14:09:00Z\",\"ended\":\"2026-09-08T14:09:30Z\",\"incomplete\":false,\"seconds\":30}],\"offset\":\"+0200\"}"`,
  'copilot.read': String.raw`[true,[{"type":"assistant","timestamp":"2026-09-08T14:00:05Z","window":128000,"usd":{"read":0.000999999999,"write":0.000012500000009999999,"out":0.0008333333335},"message":{"id":"c1","model":"gpt-a","usage":{"input_tokens":300,"output_tokens":50,"cache_read_input_tokens":600,"cache_creation":{"ephemeral_5m_input_tokens":100}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:08Z","window":null,"usd":null,"message":{"id":"c2","model":"gpt-a","usage":{"input_tokens":500,"output_tokens":20,"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":0}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:09Z","window":64000,"usd":{"read":0,"write":0.000012500000009999999,"out":0.00008333333335},"message":{"id":"c3","model":"gpt-b","usage":{"input_tokens":0,"output_tokens":5,"cache_read_input_tokens":150,"cache_creation":{"ephemeral_1h_input_tokens":100}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:10Z","window":64000,"usd":{"read":0,"write":0.000012500000009999999,"out":0.00001666666667},"message":{"id":"c3","model":"gpt-b","usage":{"input_tokens":10,"output_tokens":1,"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":0}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:11Z","window":null,"usd":{"read":0,"write":0.000012500000009999999,"out":0},"message":{"id":null,"model":"gpt-b","usage":{"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":0}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:12Z","window":null,"usd":{"read":0,"write":0,"out":0},"message":{"id":"c5","model":"gpt-c","usage":{"input_tokens":30,"output_tokens":3,"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":0}}}},{"type":"assistant","timestamp":"2026-09-08T14:00:14Z","window":null,"usd":null,"message":{"id":"s2","model":"gpt-a","usage":{"input_tokens":7,"output_tokens":7,"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":0}}}}],["reading session abcdefgh: 0 MB"]]`,
  'copilot.report': String.raw`[{"model":"gpt-a","tokens":{"input":807,"output":77,"cache5m":100,"cache1h":0,"cacheRead":600},"turns":3,"peak":1000,"usd":null,"window":"128000"},{"model":"gpt-b","tokens":{"input":10,"output":1,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":1,"peak":10,"usd":{"read":0,"write":0.000012500000009999999,"out":0.00001666666667},"window":"64000"},{"model":"gpt-c","tokens":{"input":30,"output":3,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":1,"peak":30,"usd":{"read":0,"write":0,"out":0},"window":""}]`,
  'copilot.cost': String.raw`{"id":"s","available":true,"from":"2026-09-08T14:00:00Z","to":"2026-09-08T14:00:14Z","tokens":{"input":847,"output":81,"cache5m":100,"cache1h":0,"cacheRead":600},"turns":5,"peak":1000,"offset":"+0200","usd":{"read":0,"write":0.000013,"out":0.000017},"window":"128000","models":["gpt-a","gpt-b","gpt-c"],"unpriced":["gpt-a"]}`,
  'copilot.hook': String.raw`{"input":840,"output":79,"cacheRead":750,"cacheCreate5m":100,"cacheCreate1h":100,"turns":6,"peakCtx":1000,"model":"gpt-c","started":"2026-09-08T14:00:01Z","ended":"2026-09-08T14:00:20Z","idle":[],"usd":null,"window":null}`,
  'copilot.line': String.raw`"{\"id\":\"x1\",\"started\":\"2026-09-08T14:00:01Z\",\"ended\":\"2026-09-08T14:00:20Z\",\"session\":\"s\",\"agent\":\"red-unit\",\"model\":\"gpt-c\",\"turns\":6,\"tokens\":{\"input\":840,\"output\":79,\"cache_read\":750,\"cache_create_5m\":100,\"cache_create_1h\":100},\"peak_ctx\":1000,\"seconds\":19,\"active\":19,\"idle\":[],\"activity\":[],\"offset\":\"+0200\"}"`,
  'dollars': String.raw`{"hook":{"input":1710,"output":121,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":3,"peakCtx":1000,"model":"gpt-a","started":"2026-09-08T14:00:05Z","ended":"2026-09-08T14:00:07Z","idle":[],"usd":{"read":0.0033666666633,"write":0.00003750000002999999,"out":0.00201666666707},"window":null},"report":[{"model":"gpt-a","tokens":{"input":1710,"output":121,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":3,"peak":1000,"usd":{"read":0.0033666666633,"write":0.00003750000003,"out":0.00201666666707},"window":""}]}`,
  'dollars.cost': String.raw`{"read":0.003367,"write":0.000038,"out":0.002017}`,
  'peak': String.raw`{"hook":{"input":0,"output":5,"cacheRead":150,"cacheCreate5m":0,"cacheCreate1h":100,"turns":1,"peakCtx":200,"model":"gpt-b","started":"2026-09-08T14:00:05Z","ended":"2026-09-08T14:00:05Z","idle":[],"usd":null,"window":null},"report":[{"model":"gpt-b","tokens":{"input":0,"output":5,"cache5m":0,"cache1h":100,"cacheRead":150},"turns":1,"peak":250,"usd":null,"window":""}]}`,
  'false': String.raw`{"hook":{"input":30,"output":0,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":1,"peakCtx":30,"model":"gpt-c","started":"2026-09-08T14:00:05Z","ended":"2026-09-08T14:00:05Z","idle":[],"usd":null,"window":null},"report":[{"model":"gpt-c","tokens":{"input":30,"output":0,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":1,"peak":30,"usd":{"read":0,"write":0,"out":0},"window":""}]}`,
  'dup': String.raw`{"hook":{"input":30,"output":3,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":3,"peakCtx":20,"model":"gpt-b","started":"2026-09-08T14:00:05Z","ended":"2026-09-08T14:00:07Z","idle":[],"usd":{"read":0,"write":0.00003750000002999999,"out":0.00005000000001},"window":null},"report":[{"model":"gpt-b","tokens":{"input":10,"output":1,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":1,"peak":10,"usd":{"read":0,"write":0.000012500000009999999,"out":0.00001666666667},"window":"64000"}]}`,
  'window': String.raw`{"hook":{"input":30,"output":0,"cacheRead":0,"cacheCreate5m":0,"cacheCreate1h":0,"turns":2,"peakCtx":20,"model":"gpt-b","started":"2026-09-08T14:00:05Z","ended":"2026-09-08T14:00:06Z","idle":[],"usd":null,"window":null},"report":[{"model":"gpt-b","tokens":{"input":30,"output":0,"cache5m":0,"cache1h":0,"cacheRead":0},"turns":2,"peak":20,"usd":null,"window":"64000"}]}`,
  'claude.read': String.raw`[false,[{"type":"user","timestamp":"2026-09-08T14:00:00Z","message":{"id":null,"model":null,"usage":null,"content":""}},{"type":"assistant","timestamp":"2026-09-08T14:00:05Z","message":{"id":"m1","model":"claude-x","usage":{"input_tokens":1},"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}},"odd"]}},{"type":"user","timestamp":"2026-09-08T14:00:06Z","message":{"id":null,"model":null,"usage":null,"content":[{"type":"tool_result","tool_use_id":"t1"}]}},{"type":"system","timestamp":"2026-09-08T14:00:07Z","message":"not an object"},{"type":null,"timestamp":"2026-09-08T14:00:08Z","message":{"id":null,"model":null,"usage":null,"content":null}}],["reading session abcdefgh: 0 MB"]]`,
  'claude.hookrows': String.raw`6`,
  'emptyfile.read': String.raw`[false,[],["reading session abcdefgh: 0 MB"]]`,
  'first.short': String.raw`{"recorded":true,"report":true}`,
  'first.bom': String.raw`{"recorded":true,"report":true}`,
  'first.crlf': String.raw`{"recorded":true,"report":true}`,
  'first.long': String.raw`{"recorded":false,"report":true}`,
  'first.blank': String.raw`{"recorded":false,"report":false}`,
};
