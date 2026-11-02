// The cost report: pricing, the per-agent rows, the totals, and one full report against the goldens.
// tests/ts/cases/cost.test.ts covers the same, with the hooks that write cost.jsonl.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Io } from '../../plugin/scripts/src/core/io.ts';
import type { Obj } from '../../plugin/scripts/src/core/json.ts';
import { field, num } from '../../plugin/scripts/src/core/json.ts';
import type { CostEnv } from '../../plugin/scripts/src/cost/cost.ts';
import { report, runCost } from '../../plugin/scripts/src/cost/cost.ts';
import { fixed } from '../../plugin/scripts/src/cost/format.ts';
import type { CurlRun, Fetcher } from '../../plugin/scripts/src/cost/pricing-pages.ts';
import { curlResult, parsePages } from '../../plugin/scripts/src/cost/pricing-pages.ts';
import { price, rateTable } from '../../plugin/scripts/src/cost/rates.ts';
import { ensureRates } from '../../plugin/scripts/src/cost/rates-cache.ts';
import { refreshPricing } from '../../plugin/scripts/src/cost/refresh-pricing.ts';
import type { RecordedLine } from '../../plugin/scripts/src/core/cost-line.ts';
import { totalUsd } from '../../plugin/scripts/src/core/cost-line.ts';
import { epoch } from '../../plugin/scripts/src/core/time.ts';
import type { Agent } from '../../plugin/scripts/src/cost/agents.ts';
import { agentOf } from '../../plugin/scripts/src/cost/agents.ts';
import type { TimedAgent } from '../../plugin/scripts/src/cost/intervals.ts';
import { idleOf } from '../../plugin/scripts/src/cost/intervals.ts';
import { unavailableSession } from '../../plugin/scripts/src/cost/sessions.ts';
import { planSums, taskTotal } from '../../plugin/scripts/src/cost/summary.ts';
import { renderReport } from '../../plugin/scripts/src/cost/render.ts';
import type { Tokens } from '../../plugin/scripts/src/core/transcript.ts';
import { copilotNano, readTranscript } from '../../plugin/scripts/src/core/transcript.ts';
import { NotUtc, transcriptEvents } from '../../plugin/scripts/src/core/transcript-events.ts';
import { ROOT, TESTS, fixture } from './helpers.ts';

const FX = join(TESTS, 'fixtures', 'cost');
const COST_DIR = join(ROOT, 'plugin', 'scripts', 'cost').replace(/\\/g, '/');
const PAGES = {
  pricing: readFileSync(join(FX, 'pages', 'pricing.md'), 'utf8'),
  models: readFileSync(join(FX, 'pages', 'models.md'), 'utf8'),
};
const NOW = new Date('2026-09-08T13:30:00Z');

function tokens(t: Partial<Tokens>): Tokens {
  return { input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0, ...t };
}

/** A fetcher and the number of pages it was asked for. */
interface Counted {
  fetch: Fetcher;
  calls: number;
}

/** Answers from the fixture's pages. */
function pagesFetcher(): Counted {
  const c: Counted = {
    calls: 0,
    fetch: (url) => {
      c.calls++;
      return { text: url.includes('/pricing') ? PAGES.pricing : PAGES.models };
    },
  };
  return c;
}

/** Fails the way an unresolved host does. */
function offlineFetcher(): Counted {
  const c: Counted = {
    calls: 0,
    fetch: () => {
      c.calls++;
      return { error: 'curl: (6) Could not resolve host' };
    },
  };
  return c;
}

function quietIo(dir: string): Io & { lines: string[] } {
  const lines: string[] = [];
  return { cwd: dir, repoRoot: dir, out: (l) => lines.push(l), err: () => {}, lines };
}

// ---------------------------------------------------------------- numbers

test('dollars round as printf does: a tie goes to the even digit', () => {
  assert.equal(fixed(0.125, 2), '0.12');
  assert.equal(fixed(0.375, 2), '0.38');
  assert.equal(fixed(0.135, 2), '0.14');
  assert.equal(fixed(0.0000625, 6), '0.000063');
  assert.equal(fixed(2.5, 6), '2.500000');
});

// ---------------------------------------------------------------- pricing

test('a model is priced at its rates, looked up without its date when the id has one', () => {
  const table = rateTable({ models: { 'claude-opus-5': { input: 5, output: 25, window: 1000000 } } });
  const priced = price(table, 'claude-opus-5-20990101', tokens({ input: 1000, cacheRead: 10000, cache5m: 1000, cache1h: 1000, output: 2000 }));
  // read: (1000 + 10000 × 0.1) × $5/M; write: (1000 × 1.25 + 1000 × 2) × $5/M; out: 2000 × $25/M.
  assert.deepEqual(priced, { read: 0.01, write: 0.01625, out: 0.05, window: '1000000' });
  assert.equal(price(table, 'claude-x', tokens({ input: 1 })), null);
});

test('a model the cache marks missing is not priced', () => {
  const table = rateTable({ models: { 'claude-x': { input: 1, output: 1, missing: '2026-09-08' } } });
  assert.equal(price(table, 'claude-x', tokens({ input: 1 })), null);
});

test('the published pages give one row per model id and alias, with the multipliers and the window', () => {
  const rows = parsePages(PAGES.pricing, PAGES.models);
  assert.equal(rows.length, 18);
  assert.deepEqual(rows.find((r) => r.id === 'claude-fable-5-1'),
    { id: 'claude-fable-5-1', input: 10, output: 50, cacheRead: 0.025, write5m: 1.25, write1h: 2, window: 1000000 });
  assert.deepEqual(rows.filter((r) => r.id.startsWith('claude-haiku-4-5')).map((r) => [r.id, r.window]),
    [['claude-haiku-4-5-20251001', 200000], ['claude-haiku-4-5', 200000]]);
});

test('a fractional window is read whole: 1.5M is 1,500,000 tokens', () => {
  const pricing = '| Model | Base Input Tokens | Output Tokens |\n|---|---|---|\n| Claude Big 1 | $3 / MTok | $15 / MTok |\n';
  const models = '| Feature | Claude Big 1 |\n|---|---|\n| **Context window** | 1.5M tokens |\n';
  assert.equal(parsePages(pricing, models)[0]?.window, 1500000);
});

test('a fresh cache that prices every model is not fetched again', () => {
  const dir = fixture('cost/good');
  const cache = `${dir}/cache/pricing.json`;
  mkdirSync(`${dir}/cache`);
  writeFileSync(cache, JSON.stringify({ fetched: '2026-09-08T10:00:00Z', models: { 'claude-x': { input: 1, output: 1 } } }));
  const fetcher = offlineFetcher();
  const rates = ensureRates({ bundled: `${COST_DIR}/pricing.json`, cache }, ['claude-x', 'claude-opus-5'], fetcher.fetch, NOW);
  assert.equal(fetcher.calls, 0);
  assert.equal(rates.line, 'Rates: fetched 2026-09-08.');
});

test('a failed fetch falls back to the plugin\'s table, says why, and is not retried within a day', () => {
  const dir = fixture('cost/good');
  const files = { bundled: `${COST_DIR}/pricing.json`, cache: `${dir}/cache/pricing.json` };
  const fetcher = offlineFetcher();
  // claude-x is in no table, so only the failure's stamp holds the second fetch back.
  const first = ensureRates(files, ['claude-opus-5', 'claude-x'], fetcher.fetch, NOW);
  assert.match(first.line, /^Rates: the plugin's table, dated .* \(fetching current rates failed: curl: \(6\) Could not resolve host\)\.$/);
  assert.match(JSON.parse(readFileSync(files.cache, 'utf8')).fetch_failed, /^2026-09-08T13:30:00Z curl/);
  const second = ensureRates(files, ['claude-opus-5', 'claude-x'], fetcher.fetch, NOW);
  assert.equal(fetcher.calls, 1);
  assert.equal(second.line, first.line);
  assert.ok(price(second.table, 'claude-opus-5', tokens({ output: 1000000 })));
});

test('a fetch records a needed model that no table lists as missing', () => {
  const dir = fixture('cost/good');
  const files = { bundled: `${COST_DIR}/pricing.json`, cache: `${dir}/cache/pricing.json` };
  const rates = ensureRates(files, ['claude-x'], pagesFetcher().fetch, NOW);
  assert.equal(rates.line, 'Rates: fetched 2026-09-08.');
  assert.deepEqual(JSON.parse(readFileSync(files.cache, 'utf8')).models['claude-x'], { missing: '2026-09-08' });
});

test('a dated model found missing is priced by its bare id and not fetched again', () => {
  const dir = fixture('cost/good');
  const files = { bundled: `${COST_DIR}/pricing.json`, cache: `${dir}/cache/pricing.json` };
  mkdirSync(`${dir}/cache`, { recursive: true });
  writeFileSync(files.cache, JSON.stringify({
    dated: '2026-09-07', fetched: '2026-09-07T10:00:00Z', fetch_failed: null,
    models: { 'claude-opus-5-20260101': { missing: '2026-09-05' } },
  }));
  const fetcher = pagesFetcher();
  const rates = ensureRates(files, ['claude-opus-5-20260101'], fetcher.fetch, NOW);
  assert.equal(fetcher.calls, 0);
  assert.ok(price(rates.table, 'claude-opus-5-20260101', tokens({ output: 1000000 })));
});

test('a cache that cannot be written names the reason in the rates line and leaves no temp file', () => {
  const dir = fixture('cost/good');
  const files = { bundled: `${COST_DIR}/pricing.json`, cache: `${dir}/cache/pricing.json` };
  mkdirSync(files.cache, { recursive: true });
  const rates = ensureRates(files, ['claude-x'], pagesFetcher().fetch, NOW);
  assert.match(rates.line, /\(fetching current rates failed: could not write the cache: \S.*\)\.$/);
  assert.deepEqual(readdirSync(`${dir}/cache`), ['pricing.json']);
});

/** What spawnSync returns for a curl that printed the page, with `over` laid on top. */
function spawned(over: Partial<CurlRun>): CurlRun {
  return { status: 0, stdout: 'the page', stderr: '', ...over };
}

/** A spawn error as Node raises it: a message and a code. */
function spawnError(code: string): Error & { code: string } {
  return Object.assign(new Error(`spawnSync curl ${code}`), { code });
}

test('a curl that is not on PATH reads as not installed', () => {
  assert.deepEqual(curlResult(spawned({ status: null, error: spawnError('ENOENT') })), { error: 'curl is not installed' });
  assert.deepEqual(curlResult(spawned({ status: 127 })), { error: 'curl is not installed' });
});

test('a curl that timed out or overflowed its buffer says so, not that curl is missing', () => {
  assert.deepEqual(curlResult(spawned({ status: null, error: spawnError('ETIMEDOUT') })), { error: 'spawnSync curl ETIMEDOUT' });
  assert.deepEqual(curlResult(spawned({ status: null, error: spawnError('ENOBUFS') })), { error: 'spawnSync curl ENOBUFS' });
});

test('a curl that failed gives the first line it printed on stderr', () => {
  const r = spawned({ status: 6, stdout: '', stderr: 'curl: (6) Could not resolve host: x\r\nmore\n' });
  assert.deepEqual(curlResult(r), { error: 'curl: (6) Could not resolve host: x' });
});

test('a curl that succeeded gives the page', () => {
  assert.deepEqual(curlResult(spawned({})), { text: 'the page' });
});

test('refresh-pricing rewrites the table one model per line, dated today, and names what changed', () => {
  const dir = fixture('cost/good');
  const bundled = `${dir}/pricing.json`;
  writeFileSync(bundled, readFileSync(`${COST_DIR}/pricing.json`, 'utf8').replace('"input": 2, "output": 10', '"input": 9, "output": 10'));
  const io = quietIo(dir);
  refreshPricing(io, { bundled, cache: `${dir}/cache.json` }, pagesFetcher().fetch, NOW);
  assert.deepEqual(io.lines, ['pricing.json', '  changed  claude-sonnet-5']);
  const text = readFileSync(bundled, 'utf8');
  assert.equal(text, readFileSync(`${COST_DIR}/pricing.json`, 'utf8').replace(/"dated": "[^"]*"/, '"dated": "2026-09-08"'));
});

// ---------------------------------------------------------------- per-agent rows

const LINE: RecordedLine = {
  id: 'a1', agent: 'red-unit', model: 'claude-opus-5', turns: 1, peak_ctx: 1000, offset: '+0200',
  tokens: { input: 1000000, output: 0, cache_read: 0, cache_create_5m: 0, cache_create_1h: 0 },
};
const TABLE = rateTable({ models: { 'claude-opus-5': { input: 5, output: 25 } } });

test('an agent line is priced at the rates, and takes its window from the line when the rates have none', () => {
  const a = agentOf({ ...LINE, window: 128000 }, TABLE);
  assert.deepEqual(a.usd, { read: 5, write: 0, out: 0 });
  assert.equal(a.window, '128000');
});

test('an agent line Copilot CLI priced keeps its dollars', () => {
  const a = agentOf({ ...LINE, usd: { read: 0.5, write: 0.25, out: 0.125 } }, TABLE);
  assert.deepEqual(a.usd, { read: 0.5, write: 0.25, out: 0.125 });
});

test('an agent on a model no table prices has no dollars', () => {
  assert.equal(agentOf({ ...LINE, model: 'claude-x' }, TABLE).usd, null);
});

// ---------------------------------------------------------------- totals

test('the task total leaves an unpriced agent out, stars the sum and names the model', () => {
  const agents = [
    agentOf({ ...LINE, started: '2026-09-08T14:00:00Z', ended: '2026-09-08T14:05:00Z' }, TABLE),
    agentOf({ ...LINE, id: 'a2', model: 'claude-x', started: '2026-09-08T14:01:00Z', ended: '2026-09-08T14:02:00Z' }, TABLE),
  ];
  const md = renderReport({
    task: '7-x', now: '2026-09-08T14:10:00Z', agents, sessions: [], skipped: 0, rates: '', pricedBy: 'rates',
  }).join('\n');
  assert.match(md, /^\| red-unit \| 2 \| \$5\.00\* \| 100% \| \$5\.00\* \| \$0\.00\* \| \$0\.00\* \| 5m \| claude-opus-5, claude-x \|$/m);
  assert.match(md, /^\| \$5\.00\* \| 10m \(16:00 → 16:10\) \|$/m);
  assert.match(md, /^\* excludes 1 unpriced agent \(claude-x\)$/m);
});

test('a type\'s time is its running time: an idle window and an overlap count once', () => {
  const agents = [
    agentOf({ ...LINE, started: '2026-09-08T14:00:00Z', ended: '2026-09-08T14:30:00Z',
      idle: [['2026-09-08T14:05:00Z', '2026-09-08T14:25:00Z']] }, TABLE),
    agentOf({ ...LINE, id: 'a2', started: '2026-09-08T14:02:00Z', ended: '2026-09-08T14:06:00Z' }, TABLE),
  ];
  const md = renderReport({ task: '7-x', now: '2026-09-08T14:30:00Z', agents, sessions: [], skipped: 0, rates: '', pricedBy: 'rates' });
  // 14:00-14:06 and 14:25-14:30: eleven minutes.
  assert.ok(md.some((l) => l.startsWith('| red-unit | 2 | $10.00 | 100% |') && l.includes('| 11m |')), md.join('\n'));
});

/** An agent as the summary reads it, its times as seconds since 1970. */
function timed(a: Agent): TimedAgent {
  return { a, start: epoch(a.started), end: epoch(a.ended), usd: a.usd ? totalUsd(a.usd) : null, idle: idleOf(a) };
}

test('an agent\'s idle windows drop the unreadable and the reversed, and merge the ones that touch', () => {
  const a = agentOf({ ...LINE, idle: [
    ['2026-09-08T14:10:00Z', '2026-09-08T14:20:00Z'], ['2026-09-08T14:05:00Z', '2026-09-08T14:10:00Z'],
    ['2026-09-08T14:40:00Z', '2026-09-08T14:30:00Z'], ['x', '2026-09-08T14:50:00Z'],
  ] }, TABLE);
  assert.deepEqual(idleOf(a), [[epoch('2026-09-08T14:05:00Z'), epoch('2026-09-08T14:20:00Z')]]);
});

test('the task total sums priced agents and sessions, counts each unpriced row once, and starts at the first start', () => {
  const runs = [
    timed(agentOf({ ...LINE, started: '2026-09-08T14:00:00Z', ended: '2026-09-08T14:05:00Z' }, TABLE)),
    timed(agentOf({ ...LINE, id: 'a2', model: 'claude-x', started: '2026-09-08T14:01:00Z', ended: '2026-09-08T14:02:00Z' }, TABLE)),
  ];
  const session = {
    ...unavailableSession('s1'), available: true, from: '2026-09-08T13:50:00Z', usd: { read: 1, write: 0.5, out: 0.25 },
    unpriced: ['gpt-x', 'gpt-y'],
  };
  assert.deepEqual(taskTotal(runs, [session]), {
    usd: 6.75, unpricedRows: 2, unpricedModels: 'claude-x,gpt-x,gpt-y', first: epoch('2026-09-08T13:50:00Z'),
  });
  assert.equal(taskTotal([], []).first, -1);
});

test('plan sums: one per plan by first start, an agent without a plan left out', () => {
  const runs = [
    timed(agentOf({ ...LINE, plan: 'docs/7-x/b/plan.md', started: '2026-09-08T14:03:00Z', ended: '2026-09-08T14:09:00Z' }, TABLE)),
    timed(agentOf({ ...LINE, id: 'a2', started: '2026-09-08T14:00:00Z', ended: '2026-09-08T14:01:00Z' }, TABLE)),
    timed(agentOf({ ...LINE, id: 'a3', model: 'claude-x', plan: 'docs/7-x/a/plan.md',
      started: '2026-09-08T14:02:00Z', ended: '2026-09-08T14:04:00Z' }, TABLE)),
  ];
  assert.deepEqual(planSums(runs).map(([plan, p]) => [plan, p.n, p.usd, p.priced, p.unpriced]), [
    ['docs/7-x/a/plan.md', 1, 0, false, true],
    ['docs/7-x/b/plan.md', 1, 5, true, false],
  ]);
});

// ---------------------------------------------------------------- the whole report

/** The cost fixture as the case holds it when it renders the goldens, with the rates seeded as fresh. */
function goldenRun(): { repo: string; env: CostEnv } {
  const dir = fixture('cost/good');
  const repo = `${dir}/repo`;
  execFileSync('git', ['init', '-q', '--template='], { cwd: repo });
  copyFileSync(join(FX, 'golden-cost.jsonl'), `${repo}/docs/7-add-widget/review/cost.jsonl`);
  mkdirSync(`${repo}/.git/tdd-sdlc/sessions`, { recursive: true });
  writeFileSync(`${repo}/.git/tdd-sdlc/sessions/sess-1`,
    `docs/7-add-widget\n${dir}/projects/sess-1/session.jsonl\n2026-09-08T13:40:00Z\n2026-09-08T14:40:00Z\n+0200\n`);
  const now = new Date('2026-09-08T15:10:00Z');
  const cacheFile = `${dir}/cache/pricing.json`;
  mkdirSync(`${dir}/cache`);
  const rates = JSON.parse(readFileSync(join(FX, 'pricing.json'), 'utf8'));
  writeFileSync(cacheFile, JSON.stringify({ ...rates, fetched: '2026-09-08T15:00:00Z', fetch_failed: null }));
  return { repo, env: { costDir: COST_DIR, cacheFile, fetcher: offlineFetcher().fetch, now: () => now, events: transcriptEvents } };
}

/** An Io that keeps what it printed to stdout and to stderr. */
function loudIo(dir: string): Io & { lines: string[]; said: string[] } {
  const lines: string[] = [];
  const said: string[] = [];
  return { cwd: dir, repoRoot: dir, out: (l) => lines.push(l), err: (l) => said.push(l), lines, said };
}

/** The lanes activity.html carries: the base64 line after its activity-data tag, decoded. */
function pageLanes(html: string): Obj[] {
  const lines = html.split('\n');
  const b64 = lines[lines.findIndex((l) => l.includes('id="activity-data"')) + 1];
  assert.ok(b64 !== undefined, 'the page carries no activity data');
  return (JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as { lanes: Obj[] }).lanes;
}

test('a bug while reading a session\'s activity is said on stderr and on its lane, and the report is still written', () => {
  const { repo, env } = goldenRun();
  const io = loudIo(repo);
  const code = report(io, { target: 'docs/7-add-widget', activity: true, activityLimit: 300 },
    { ...env, events: () => { throw new Error('boom'); } });
  assert.equal(code, 0);
  assert.deepEqual(io.lines.slice(0, 2), ['docs/7-add-widget/review/cost.md', 'docs/7-add-widget/review/activity.html']);
  assert.ok(existsSync(`${repo}/docs/7-add-widget/review/cost.md`));
  assert.deepEqual(io.said.filter((l) => l.includes('boom')), ['session sess-1: activity not read: boom']);
  const lane = pageLanes(readFileSync(`${repo}/docs/7-add-widget/review/activity.html`, 'utf8'))
    .find((l) => l.kind === 'session');
  assert.equal(lane?.label, 'session sess-1 (activity not read: boom)');
});

test('a session timestamp that is not a UTC time leaves its lane empty and says nothing', () => {
  const { repo, env } = goldenRun();
  const io = loudIo(repo);
  report(io, { target: 'docs/7-add-widget', activity: true, activityLimit: 300 },
    { ...env, events: () => { throw new NotUtc('not a UTC timestamp: soon'); } });
  assert.deepEqual(io.said.filter((l) => l.includes('soon')), []);
  const lane = pageLanes(readFileSync(`${repo}/docs/7-add-widget/review/activity.html`, 'utf8'))
    .find((l) => l.kind === 'session');
  assert.equal(lane?.label, 'session sess-1');
});

test('a transcript is read by chunks: a line across the first chunk border keeps its characters', () => {
  const dir = fixture('cost/good');
  // The euro sign's three bytes start one byte before the reader's 1 MiB chunk border.
  const head = '{"type":"assistant","timestamp":"2026-09-08T14:00:00.000Z","message":{"id":"';
  const id = `${'a'.repeat(1048575 - head.length)}€`;
  const second = { type: 'assistant', timestamp: '2026-09-08T14:01:00.000Z', message: { id: 'm2' } };
  writeFileSync(`${dir}/t.jsonl`, `${head}${id}"}}\r\n${JSON.stringify(second)}`);
  const io = loudIo(dir);
  const read = readTranscript(io, 'abcdefgh-1', `${dir}/t.jsonl`);
  assert.deepEqual(read.rows.map((r) => field(r.message, 'id')), [id, 'm2']);
  assert.deepEqual(io.said, ['reading session abcdefgh: 1 MB']);
});

test('a cost.jsonl with no trailing newline reports as one with it', () => {
  const md = (strip: boolean): string => {
    const { repo, env } = goldenRun();
    const jsonl = `${repo}/docs/7-add-widget/review/cost.jsonl`;
    if (strip) writeFileSync(jsonl, readFileSync(jsonl, 'utf8').replace(/\n+$/, ''));
    assert.equal(runCost(quietIo(repo), ['report', 'docs/7-add-widget', '--no-activity'], env), 0);
    return readFileSync(`${repo}/docs/7-add-widget/review/cost.md`, 'utf8');
  };
  assert.equal(md(true), md(false));
});

for (const [where, file, from, to] of [
  ['a cost.jsonl line', 'repo/docs/7-add-widget/review/cost.jsonl', '"input":500,', '"input":"Infinity",'],
  ['a transcript line', 'projects/sess-1/session.jsonl', '"input_tokens":500,', '"input_tokens":"Infinity",'],
] as const) {
  test(`a token count written "Infinity" in ${where} reads as 0, and the report prints no Infinity nor NaN`, () => {
    const { repo, env } = goldenRun();
    const path = `${repo}/../${file}`;
    const before = readFileSync(path, 'utf8');
    assert.ok(before.includes(from), `${file} holds no ${from}`);
    writeFileSync(path, before.replaceAll(from, to));
    assert.equal(runCost(quietIo(repo), ['report', 'docs/7-add-widget', '--no-activity'], env), 0);
    const md = readFileSync(`${repo}/docs/7-add-widget/review/cost.md`, 'utf8');
    assert.doesNotMatch(md, /Infinity|NaN/, md);
  });
}

test('a token count is a finite JSON number or a plain decimal string; anything else reads as 0', () => {
  for (const v of ['Infinity', '-Infinity', 'NaN', '1e999', '0x10', '', ' ', '12abc', 1e999, -1e999, NaN, null, true]) {
    assert.equal(num(v), 0, `num(${JSON.stringify(v) ?? String(v)})`);
  }
  for (const [v, n] of [['42', 42], ['-1.5', -1.5], ['0.000063', 0.000063], [42, 42], [-1.5, -1.5]] as const) {
    assert.equal(num(v), n, `num(${JSON.stringify(v)})`);
  }
});

test('a report outside any git repository still prices the agents', () => {
  const { repo, env } = goldenRun();
  rmSync(`${repo}/.git`, { recursive: true });
  assert.equal(spawnSync('git', ['rev-parse', '--git-dir'], { cwd: repo }).status, 128, 'the directory is in no repository');
  assert.equal(runCost(quietIo(repo), ['report', 'docs/7-add-widget', '--no-activity'], env), 0);
  assert.match(readFileSync(`${repo}/docs/7-add-widget/review/cost.md`, 'utf8'), /red-unit/);
});

test('a report takes a task written with backslashes', () => {
  const { repo, env } = goldenRun();
  const io = quietIo(repo);
  assert.equal(runCost(io, ['report', String.raw`docs\7-add-widget`, '--no-activity'], env), 0);
  assert.equal(io.lines[0], 'docs/7-add-widget/review/cost.md');
});

test('the report renders both goldens from the fixture', () => {
  const { repo, env } = goldenRun();
  const io = quietIo(repo);
  assert.equal(report(io, { target: 'docs/7-add-widget', activity: true, activityLimit: 300 }, env), 0);
  assert.deepEqual(io.lines, [
    'docs/7-add-widget/review/cost.md', 'docs/7-add-widget/review/activity.html', 'Rates: fetched 2026-09-08.',
  ]);
  // The case replaces the three values that carry the moment of the run; so does this test.
  const md = readFileSync(`${repo}/docs/7-add-widget/review/cost.md`, 'utf8')
    .replace(/^(\| \$[0-9.]+\*? \| )[^(]*\(15:40 → [0-9:]+\) \|$/m, '$1<dur> (15:40 → <now>) |')
    .replace(/^Rates: fetched .*/m, 'Rates: fetched <date>.')
    .replace(/^(Written by .* at )[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]+ \(/m, '$1<clock> (');
  assert.equal(md, readFileSync(join(FX, 'cost.golden.md'), 'utf8'));
  assert.equal(readFileSync(`${repo}/docs/7-add-widget/review/activity.html`, 'utf8'),
    readFileSync(join(FX, 'activity.golden.html'), 'utf8'));
});

test('a page past its time limit is not written, and cost.md still is', () => {
  const { repo, env } = goldenRun();
  const io = quietIo(repo);
  report(io, { target: 'docs/7-add-widget', activity: true, activityLimit: 0 }, env);
  assert.equal(io.lines[1], 'activity.html not written: session sess-1 ran past the 0-second limit');
  assert.ok(existsSync(`${repo}/docs/7-add-widget/review/cost.md`));
  assert.ok(!existsSync(`${repo}/docs/7-add-widget/review/activity.html`));
});

test('a cost.md that cannot be written dies naming it and the reason, and leaves no temp file', () => {
  const { repo, env } = goldenRun();
  const review = `${repo}/docs/7-add-widget/review`;
  mkdirSync(`${review}/cost.md`);
  const before = readdirSync(review).sort();
  assert.throws(() => report(quietIo(repo), { target: 'docs/7-add-widget', activity: false, activityLimit: 300 }, env),
    { code: 2, message: /^could not write .*cost\.md: \S/ });
  assert.deepEqual(readdirSync(review).sort(), before);
});

test('the command line: usage, a bad time limit, a task named twice', () => {
  const { repo, env } = goldenRun();
  const io = quietIo(repo);
  assert.equal(runCost(io, [], env), 2);
  assert.equal(runCost(io, ['--help'], env), 0);
  assert.throws(() => runCost(io, ['report', '--activity-timeout', 'soon'], env), { code: 2 });
  assert.throws(() => runCost(io, ['report', 'a', 'b'], env), { code: 2, message: 'the task is named once: a and b' });
  assert.throws(() => runCost(io, ['report', 'docs/nope'], env), { code: 1, message: 'no cost lines yet: docs/nope/review/cost.jsonl does not exist' });
});

// A Copilot price detail Copilot wrote in an unexpected shape. JSON reads 1e999 as Infinity.
const ODD_DETAILS = [
  '{"tokenType":"output","tokenCount":10,"costPerBatch":5}',
  '{"tokenType":"output","tokenCount":10,"costPerBatch":5,"batchSize":0}',
  '{"tokenType":"output","tokenCount":0,"costPerBatch":5,"batchSize":0}',
  '{"tokenType":"output","tokenCount":1e999,"costPerBatch":5,"batchSize":1}',
  '{"tokenType":["output"],"tokenCount":10,"costPerBatch":5,"batchSize":1}',
];

for (const odd of ODD_DETAILS) {
  test(`a Copilot price detail ${odd} adds nothing to the call's price`, () => {
    const sound = { tokenType: 'output', tokenCount: 10, costPerBatch: 2, batchSize: 1 };
    const usage = JSON.parse(`{"copilotUsage":{"tokenDetails":[${JSON.stringify(sound)},${odd}]}}`) as Obj;
    assert.deepEqual(copilotNano(usage), { read: 0, write: 0, out: 20 });
  });
}
