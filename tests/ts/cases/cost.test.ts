// The two cost hooks and the cost report on the cost fixture. good/ is copied to a temp directory: a git
// repository under repo/ holding docs/7-add-widget, and the session's transcripts under projects/sess-1/.
// The agent transcripts the recorder is fed sit under agents/, the cost records the report is fed under
// records/; tests/fixtures/cost/README.md lists them. The rates cache lives in a temp directory too, so a
// run never touches the user's own. The report's golden is priced by pricing.json from the fixture, seeded
// into that cache, so neither the network nor the plugin's bundled table can move it.
//
// The hooks and the report run in-process. The report's fetcher is a fake: OFFLINE fails the way an unresolved
// host does, PAGES answers from fixtures/cost/pages/. Both note each URL asked for.
// The tests run in order, each seeing what the one before wrote.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { Exit } from '../../../plugin/scripts/src/core/io.ts';
import type { Fetcher } from '../../../plugin/scripts/src/cost/pricing-pages.ts';
import { processEnv, runCost } from '../../../plugin/scripts/src/cost/cost.ts';
import { TESTS, fixture, sdlc } from '../helpers.ts';
import { PLUGIN, hook, lastLine } from '../support/case-files.ts';
import { read, repo, tempDir } from '../support/repo.ts';

type Rec = { [key: string]: any };

const FX = join(TESTS, 'fixtures', 'cost').replace(/\\/g, '/');
const F = fixture('cost/good');
const CALLS: string[] = []; // every URL either fake was asked for
const OFFLINE: Fetcher = (url) => {
  CALLS.push(url);
  return { error: 'curl: (6) Could not resolve host: platform.claude.com' };
};
const PAGES: Fetcher = (url) => {
  CALLS.push(url);
  if (url.endsWith('/about-claude/pricing.md')) return { text: read(`${FX}/pages/pricing.md`) };
  if (url.endsWith('/models/overview.md')) return { text: read(`${FX}/pages/models.md`) };
  return { error: 'curl: (22) The requested URL returned error: 404' };
};
const CACHE = `${tempDir()}/cache`;
const CACHE_FILE = `${CACHE}/tdd-sdlc/pricing.json`;
process.env.XDG_CACHE_HOME = CACHE;

const CWD = `${F}/repo`;
repo(CWD);
const SUB = `${F}/projects/sess-1/subagents`;
const TRANSCRIPT = `${F}/projects/sess-1/session.jsonl`;
const JSONL = `${CWD}/docs/7-add-widget/review/cost.jsonl`;
const MD = `${CWD}/docs/7-add-widget/review/cost.md`;
const HTML = `${CWD}/docs/7-add-widget/review/activity.html`;
const SESS = `${CWD}/.git/tdd-sdlc/sessions/sess-1`;

const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- helpers

/** Runs the mapper on a Bash call, the session's old mapping removed first. */
function map(command: string, now = new Date()): void {
  rmSync(SESS, { force: true });
  hook('map-session-to-task', { session_id: 'sess-1', transcript_path: TRANSCRIPT, cwd: CWD, tool_input: { command } },
    {}, now);
}

const mapped = () => (existsSync(SESS) ? 'mapped' : 'none');

/** Line n (from 1) of a file. */
const lineOf = (path: string, n: number) => read(path).split('\n')[n - 1];

/** Writes the session's mapping by hand: the task, the transcript, the span and the offset. */
function mapping(): void {
  writeFileSync(SESS, ['docs/7-add-widget', TRANSCRIPT, '2026-09-08T13:40:00Z', '2026-09-08T14:40:00Z', '+0200']
    .map((l) => `${l}\n`).join(''));
}

/** Puts agents/ID.jsonl, and ID.meta.json when there is one, into the session's subagents/. */
function agent(id: string): void {
  for (const f of readdirSync(`${FX}/agents`).filter((n) => n.startsWith(`${id}.`))) {
    copyFileSync(`${FX}/agents/${f}`, `${SUB}/agent-${f}`);
  }
}

/** Runs the recorder for a Claude Code agent that stopped. */
function rec(session: string, id: string, type: string): void {
  hook('record-agent-cost', {
    session_id: session, agent_id: id, agent_type: type, agent_transcript_path: `${SUB}/agent-${id}.jsonl`, cwd: CWD,
  });
}

/** Appends records/NAME.jsonl for each name to the task's cost.jsonl. */
function records(...names: string[]): void {
  for (const n of names) appendFileSync(JSONL, read(`${FX}/records/${n}.jsonl`));
}

/** How many lines a file holds, as `wc -l` counts them. */
const lineCount = (path: string) => (read(path).match(/\n/g) ?? []).length;

/** The last line of a file. */
const lastOf = (path: string) => lastLine(read(path).replace(/\n$/, ''));

/** Drops a file's last line. */
function dropLast(path: string): void {
  writeFileSync(path, read(path).replace(/[^\n]*\n$/, ''));
}

/** The JSON lines of a file. */
const jsonLines = (path: string): Rec[] => read(path).split('\n').filter((l) => l !== '').map((l) => JSON.parse(l));

/** Runs the cost report with a fake fetcher. Everything it printed, in order. */
function report(fetcher: Fetcher, ...args: string[]): { code: number; all: string } {
  const all: string[] = [];
  const io = { cwd: CWD, repoRoot: CWD, out: (l: string) => all.push(l), err: (l: string) => all.push(l) };
  let code: number;
  try {
    code = runCost(io, ['report', ...args], { ...processEnv(), fetcher });
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    if (e.message) all.push(e.message);
    code = e.code;
  }
  return { code, all: all.join('\n') };
}

/** The report's last line, with a fetch that fails. */
const reportOffline = () => lastLine(report(OFFLINE, 'docs/7-add-widget').all);
/** The report's last line, with a fetch that answers from the fixture's pages. */
const reportFetching = () => lastLine(report(PAGES, 'docs/7-add-widget').all);

/** The URLs the fakes were asked for so far, each by its last segment. */
const calls = () => CALLS.map((l) => l.replace(/.*\//, ''));

const readJson = (path: string): Rec => JSON.parse(read(path));
const writeJson = (path: string, value: Rec) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Compares text with a golden file; UPDATE_GOLDEN=1 rewrites the golden instead. */
function golden(goldenPath: string, actual: string): void {
  if (process.env.UPDATE_GOLDEN === '1') writeFileSync(goldenPath, actual);
  else assert.equal(actual, read(goldenPath));
}

// ---------------------------------------------------------------- the mapper: which commands map a session to a task

test('a framework call maps the session', () => {
  map('bash /x/scripts/plan/plan.sh status docs/7-add-widget/plan.md');
  assert.equal(mapped(), 'mapped');
});

test('the mapping has five lines', () => {
  assert.equal(lineCount(SESS), 5);
});

test('line 1 is the task directory', () => {
  assert.equal(lineOf(SESS, 1), 'docs/7-add-widget');
});

const MAPS = [
  'bash "C:/x y/scripts/plan/plan.sh" status docs/7-add-widget',
  "bash 'C:/xy/plan.sh' status docs/7-add-widget",
  'cd x\nbash /p/plan.sh status docs/7-add-widget',
  'FOO=1 bash /p/plan.sh status docs/7-add-widget',
  'FOO=1 /p/plan.sh status docs/7-add-widget',
  'echo x | plan.sh status docs/7-add-widget',
  'cd /r && bash /p/plan.sh status docs/7-add-widget',
  'git -c alias.run-script=\'!bash\' run-script "C:/x y/scripts/plan/plan.sh" status docs/7-add-widget',
];
for (const c of MAPS) {
  test(`maps: ${c.replace(/\n/g, ' ')}`, () => {
    map(c);
    assert.equal(mapped(), 'mapped');
  });
}

test('a backslash path maps', () => {
  map('bash C:\\plug\\scripts\\plan\\plan.sh task docs\\7-add-widget');
  assert.equal(mapped(), 'mapped');
});

test('a backslash path is stored with slashes', () => {
  assert.equal(lineOf(SESS, 1), 'docs/7-add-widget');
});

test('a PowerShell call maps as a Bash one does', () => {
  rmSync(SESS, { force: true });
  hook('map-session-to-task', {
    session_id: 'sess-1', transcript_path: TRANSCRIPT, cwd: CWD, tool_name: 'PowerShell',
    tool_input: { command: "& 'C:\\plug\\scripts\\plan\\plan.sh' status docs\\7-add-widget" },
  });
  assert.equal(lineOf(SESS, 1), 'docs/7-add-widget');
});

const NOT_MAPS = [
  'vim docs/7-add-widget/plan.sh',
  'cat docs/7-add-widget/cost.sh',
  'git show HEAD:docs/7-add-widget/plan.sh',
  'plan.sh status docs/implemented/3-old/plan.md',
];
for (const c of NOT_MAPS) {
  test(`does not map: ${c}`, () => {
    map(c);
    assert.equal(mapped(), 'none');
  });
}

for (const c of ['bash /x/scripts/findings/findings.sh check docs/7-add-widget',
  'bash /x/scripts/findings/findings.sh check docs/7-add-widget/review/findings.md']) {
  test(`findings.sh maps like every other script: ${c}`, () => {
    map(c);
    assert.equal(lineOf(SESS, 1), 'docs/7-add-widget');
  });
}

for (const c of ['bash /x/scripts/findings/findings.sh check docs/implemented/3-old/review/findings.md',
  'bash /x/scripts/findings/findings.sh check']) {
  test(`findings.sh naming no task in flight does not map: ${c}`, () => {
    map(c);
    assert.equal(mapped(), 'none');
  });
}

test('a later call refreshes line 4', () => {
  const first = new Date();
  map('bash /x/scripts/plan/plan.sh status docs/7-add-widget/plan.md', first);
  const line4 = lineOf(SESS, 4);
  // A second call, a second later, without removing the mapping first.
  hook('map-session-to-task', {
    session_id: 'sess-1', transcript_path: TRANSCRIPT, cwd: CWD, tool_input: { command: 'cost.sh report docs/7-add-widget' },
  }, {}, new Date(first.getTime() + 1000));
  assert.notEqual(lineOf(SESS, 4), line4);
  mapping();
});

// ---------------------------------------------------------------- the recorder: where an agent's cost is filed

const docsDirs = () => readdirSync(`${CWD}/docs`).join(' ');

test('a prompt citing another task before its own plan files under its own', () => {
  const n0 = lineCount(JSONL);
  agent('bk');
  rec('sess-1', 'bk', 'green-unit');
  assert.equal(lineCount(JSONL), n0 + 1);
});

test('no directory is created for the cited task', () => {
  assert.equal(docsDirs(), '7-add-widget');
});

test('the record carries the parent from the meta file', () => {
  assert.match(lastOf(JSONL), /"id":"bk","parent":"a1"/);
});

test('the record carries the plan', () => {
  assert.match(lastOf(JSONL), /"plan":"docs\/7-add-widget\/module-a\/plan.md"/);
});

test('a backslash plan path records the plan', () => {
  agent('ws');
  rec('sess-1', 'ws', 'green-unit');
  assert.match(lastOf(JSONL), /"id":"ws".*"plan":"docs\/7-add-widget\/module-a\/plan.md"/);
});

test('a resumed agent records its wall time and its active time', () => {
  agent('rs');
  rec('sess-1', 'rs', 'red-system');
  assert.match(lastOf(JSONL), /"seconds":1320,"active":240,/);
});

test('and its idle window, from its last turn to the resume', () => {
  assert.match(lastOf(JSONL), /"idle":\[\["2026-09-08T14:12:00.000Z","2026-09-08T14:30:00.000Z"\]\]/);
});

test('a resume gap is paused rather than delegated waiting', () => {
  assert.match(lastOf(JSONL), /"state":"paused".*"summary":"waiting for resume"/);
});

test('a long gap is paused', () => {
  agent('lg');
  rec('sess-1', 'lg', 'red-unit');
  assert.match(lastOf(JSONL), /"state":"paused".*"summary":"Long gap between input and response/);
  dropLast(JSONL);
});

test('a bare task directory files without a plan', () => {
  agent('gr');
  rec('sess-1', 'gr', 'grill-design');
  assert.match(lastOf(JSONL), /"id":"gr".*"agent":"grill-design"/);
});

test('a bare task directory record has no plan', () => {
  assert.doesNotMatch(lastOf(JSONL), /"id":"gr".*"plan":/);
});

let activityLine = '';

test('activity keeps parallel calls from one assistant message', () => {
  agent('ac');
  rec('sess-1', 'ac', 'green-unit');
  activityLine = lastOf(JSONL);
  dropLast(JSONL);
  const callIds = (JSON.parse(activityLine).activity as Rec[])
    .map((a) => a.call).filter((c) => c).map((c: string) => c.replace(/\r/g, '')).sort();
  assert.deepEqual(callIds, ['ac-bash', 'ac-open', 'ac-read']);
});

test('activity keeps a bounded shell command summary', () => {
  assert.match(activityLine, /npm test -- --runInBand/);
});

test('an unmatched tool call is unknown', () => {
  assert.match(activityLine, /"state":"unknown".*"call":"ac-open"/);
});

test('an unmatched tool call is a marker rather than the rest of the lane', () => {
  assert.match(activityLine, /"call":"ac-open".*"seconds":1/);
});

test('activity does not keep tool output', () => {
  assert.doesNotMatch(activityLine, /test output is not retained/);
});

test('the assignment records the workflow and item ids', () => {
  assert.match(activityLine, /"assignment":\{"workflow":"implement-plan".*"items":\["RU01","RU02"\]/);
});

test('the assignment keeps a bounded prompt preview', () => {
  assert.match(activityLine, /"prompt_preview":"Workflow: implement-plan/);
});

test("the record keeps a relaunch's reason", () => {
  assert.match(activityLine, /"reason":"the first run left RU02 red. See RL1."/);
});

test('the assignment measures the selected plan brief', () => {
  assert.match(activityLine, /"brief_chars":[1-9][0-9]*/);
});

test('a prompt naming a task the tree does not hold records nothing', () => {
  const n0 = lineCount(JSONL);
  agent('np');
  rec('sess-1', 'np', 'red-unit');
  assert.equal(lineCount(JSONL), n0);
});

test('and creates no directory', () => {
  assert.equal(docsDirs(), '7-add-widget');
});

test('a stop with no agent transcript and no Copilot log records nothing', () => {
  // No agent_transcript_path, and a transcript_path that is not a Copilot CLI events log.
  const n0 = lineCount(JSONL);
  agent('ex');
  hook('record-agent-cost', {
    hook_event_name: 'SubagentStop', session_id: 'sess-1', agent_id: 'ex', agent_type: 'tdd-sdlc:red-unit',
    transcript_path: `${SUB}/agent-ex.jsonl`, cwd: CWD, stop_reason: 'end_turn',
  });
  assert.equal(lineCount(JSONL), n0);
});

test("the mapped task wins over another task's plan cited first", () => {
  mkdirSync(`${CWD}/docs/3-old-task`);
  const n0 = lineCount(JSONL);
  agent('ex');
  rec('sess-1', 'ex', 'red-unit');
  assert.equal(lineCount(JSONL), n0 + 1);
});

test('the other task gets no review directory', () => {
  assert.equal(existsSync(`${CWD}/docs/3-old-task/review`), false);
});

test("only another task's plan path files there", () => {
  agent('ot');
  rec('sess-1', 'ot', 'red-unit');
  assert.equal(existsSync(`${CWD}/docs/3-old-task/review/cost.jsonl`), true);
  rmSync(`${CWD}/docs/3-old-task`, { recursive: true });
});

test('an empty session id records nothing', () => {
  const n0 = lineCount(JSONL);
  agent('es');
  rec('', 'es', 'red-unit');
  assert.equal(lineCount(JSONL), n0);
});

// ---------------------------------------------------------------- the report: a golden rendering
// A known set of records, priced by the fixture's own rates table, seeded into the cache as fetched today
// so nothing is fetched and the bundled table is not read.

test('a fresh cache holding every model is not fetched again', () => {
  records('orph', 'p2', 'self', 'tiny', 'gap');
  mapping();
  mkdirSync(`${CACHE}/tdd-sdlc`, { recursive: true });
  const seeded = readJson(`${FX}/pricing.json`);
  seeded.fetched = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  seeded.fetch_failed = null;
  writeJson(CACHE_FILE, seeded);
  assert.equal(reportOffline(), `Rates: fetched ${today()}.`);
});

test('the report matches the golden rendering', () => {
  // Three values carry the moment of the run and are replaced before the comparison: the task total
  // span's length and end, which runs to now while the task is open, though its start stands; the rates
  // line's date; the written-at line's timestamp. Only the timestamp goes: the offset named beside it is
  // the one the records carry, not the machine's, so it stands and the golden pins it.
  const md = read(MD)
    .replace(/^(\| \$[0-9.]+\*? \| )[^(\n]*\(15:40 → [0-9:]+\) \|$/gm, '$1<dur> (15:40 → <now>) |')
    .replace(/^Rates: fetched .*/gm, 'Rates: fetched <date>.')
    .replace(/^(Written by .* at )[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]+ \(/gm, '$1<clock> (');
  golden(`${FX}/cost.golden.md`, md);
});

test('the report writes the interactive activity page', () => {
  assert.equal(existsSync(HTML), true);
});

/** The data the activity page carries: the base64 line after its activity-data tag, decoded. */
function activityData(): Rec {
  const lines = read(HTML).split('\n');
  const b64 = lines[lines.findIndex((l) => l.includes('id="activity-data"')) + 1];
  assert.ok(b64 !== undefined, 'the page carries no activity data');
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

test('the activity page carries schema 3', () => {
  assert.equal(activityData().schema, 3);
});

test('the activity page includes a recorded tool interval', () => {
  assert.match(JSON.stringify(activityData().events), /"state":"tool".*"tool":"Bash"/);
});

test('the activity page has an agent lane', () => {
  assert.match(JSON.stringify(activityData().lanes), /"kind":"agent"/);
});

test('the activity page links an assignment to its agent lane', () => {
  assert.match(JSON.stringify(activityData().lanes), /"assignment":\{"workflow":"implement-plan".*"items":\["RU01","RU02"\]/);
});

test('the activity page names each assigned plan item', () => {
  assert.match(JSON.stringify(activityData().item_titles), /"RU01":"Add the first focused unit test"/);
});

test("the activity page carries each agent's model", () => {
  assert.match(JSON.stringify(activityData().lanes), /"agent_type":"[^"]*","model":"claude-/);
});

test('the activity page lists escalations to another model', () => {
  assert.match(read(HTML), /id="escalations-gantt"/);
});

test('the activity page names what is worth a look', () => {
  assert.match(read(HTML), /id="worth-list"/);
});

test('the activity page groups the run into phases', () => {
  assert.match(read(HTML), /id="gantt"/);
});

test('the activity page lists returns to an earlier phase', () => {
  assert.match(read(HTML), /id="returns-gantt"/);
});

test('the activity page cuts idle stretches over five minutes', () => {
  assert.match(read(HTML), /const idleGap = 5 \* 60 \* 1000;/);
});

test('the activity page lists repeated shell commands', () => {
  assert.match(read(HTML), /id="repeated-body"/);
});

test('the activity page lists the longest tool calls', () => {
  assert.match(read(HTML), /id="longest-body"/);
});

test('the activity page matches the visual golden', () => {
  golden(`${FX}/activity.golden.html`, read(HTML));
});

// The page sorts agents into phases in the browser, so the golden cannot see it. Run its own phaseOf over
// every agent the plugin ships, bare and with the plugin prefix, so a renamed agent cannot fall into
// "Other agents" unnoticed.

/** `type=phase` for every shipped agent, bare and prefixed, by the template's own phaseOf. */
function phases(): string[] {
  const template = read(`${PLUGIN}/scripts/cost/activity-template.html`).split('\n');
  const start = template.findIndex((l) => l.startsWith('      function phaseOf('));
  const end = template.findIndex((l, i) => i > start && l === '      }');
  const phaseOf = new Function(`${template.slice(start, end + 1).join('\n')}; return phaseOf;`)() as (lane: Rec) => string;
  const names = readdirSync(`${PLUGIN}/agents`).filter((n) => n.endsWith('.md')).map((n) => basename(n, '.md'));
  return names.flatMap((n) => [n, `tdd-sdlc:${n}`]).map((type) => `${type}=${phaseOf({ kind: 'agent', agent_type: type })}`);
}

test('every shipped agent falls into a named phase', () => {
  assert.deepEqual(phases().filter((p) => p.endsWith('=other')), []);
});

test('a red step agent falls into red', () => {
  assert.ok(phases().includes('tdd-sdlc:red-unit=red'));
});

test('a green step agent falls into green', () => {
  assert.ok(phases().includes('tdd-sdlc:green-system=green'));
});

test('a rework step agent falls into rework steps', () => {
  assert.ok(phases().includes('tdd-sdlc:rework-step=step'));
});

test('a rework module agent is a pipeline', () => {
  assert.ok(phases().includes('tdd-sdlc:rework-module=pipeline'));
});

let page = Buffer.alloc(0);

test('identical inputs render byte-identical activity HTML', () => {
  page = readFileSync(HTML);
  reportOffline();
  assert.ok(readFileSync(HTML).equals(page));
});

test('--no-activity says the page was not written', () => {
  const out = report(OFFLINE, '--no-activity', 'docs/7-add-widget').all;
  assert.match(out, /^activity.html not written: --no-activity$/m);
});

test('--no-activity leaves the page as it was', () => {
  assert.ok(readFileSync(HTML).equals(page));
});

let timedOut = { code: -1, all: '' };

test('a page past its time limit still exits 0', () => {
  timedOut = report(OFFLINE, '--activity-timeout', '0', 'docs/7-add-widget');
  assert.equal(timedOut.code, 0);
});

test('a page past its time limit names the lane', () => {
  assert.match(timedOut.all, /^activity.html not written: session sess-1 ran past the 0-second limit$/m);
});

test('a page past its time limit still writes cost.md', () => {
  assert.match(timedOut.all, /review\/cost.md$/m);
});

test('the report names each lane as it reads it', () => {
  assert.match(timedOut.all, /^activity: session sess-1$/m);
});

test('a page past its time limit leaves the page as it was', () => {
  assert.ok(readFileSync(HTML).equals(page));
});

test('a time limit that is not a number is bad usage', () => {
  assert.equal(sdlc(CWD, 'cost', 'report', '--activity-timeout', 'soon').code, 2);
});

test('the Markdown report has no timeline section', () => {
  assert.doesNotMatch(read(MD), /^## Timelines$/m);
});

test('a token-free synthetic message is absent from the report', () => {
  assert.doesNotMatch(read(MD), /<synthetic>/);
});

test("the type row's time is the running time, an idle window left out", () => {
  assert.match(read(MD), /^\| red-system \| 2 \| .* \| 5m \| /m);
});

test('a 40-second agent is shown in seconds', () => {
  assert.match(read(MD), /`module-b\/plan.md` \| 1 \| \$[0-9.]* \| 40s/);
});

test('the task total is not starred when every agent is priced', () => {
  assert.match(read(MD), /^\| \$[0-9.]+ \| [0-9]+m \(/m);
});

// ---------------------------------------------------------------- long plan names remain readable

test('a long plan name remains intact', () => {
  records('long');
  reportOffline();
  assert.match(read(MD), /example-application-backend\/plan.md/);
});

// ---------------------------------------------------------------- a session with priced and unpriced volume

test('a mixed session keeps its priced subtotal', () => {
  appendFileSync(TRANSCRIPT, `${JSON.stringify({
    type: 'assistant', timestamp: '2026-09-08T14:39:40.000Z',
    message: { model: 'claude-x', usage: { input_tokens: 10, output_tokens: 20 } },
  })}\n`);
  reportOffline();
  assert.match(read(MD), /^\| session .* \| 1 \| \$[0-9.]+\* \|/m);
});

test('a mixed session names only its unpriced model', () => {
  assert.match(read(MD), /^\* excludes 1 unpriced agent \(claude-x\)$/m);
  dropLast(TRANSCRIPT);
});

// ---------------------------------------------------------------- offline with no cache: the plugin's own table

test("offline, the rates line names the plugin's table and the curl error", () => {
  rmSync(CACHE, { recursive: true, force: true });
  assert.match(reportOffline(), /^Rates: the plugin's table, dated .*\(fetching current rates failed: curl: \(6\)/);
});

// ---------------------------------------------------------------- a model in no table

test('a row mixing a priced and an unpriced agent is starred', () => {
  records('gr2', 'unk', 'rp', 'ad');
  reportOffline();
  assert.match(read(MD), /^\| grill-design \| 3 \| \$[0-9.]+\* \| [0-9]+% \| \$[0-9.]+\* /m);
});

test('the task total is starred', () => {
  assert.match(read(MD), /^\| \$[0-9.]+\* \| /m);
});

test('the footnote names the unpriced model', () => {
  assert.match(read(MD), /^\* excludes 1 unpriced agent \(claude-x\)$/m);
});

// ---------------------------------------------------------------- the rates cache: when a fetch is tried again
// The rates line reads the same whether a fetch was tried or held back, so the fake's call log is what tells
// the two apart.

test('a failed fetch is stamped in the cache', () => {
  assert.ok(readJson(CACHE_FILE).fetch_failed);
});

let callsBefore = 0;

test('a stale cache is retried, fails, and stands, saying so', () => {
  const cache = readJson(CACHE_FILE);
  cache.fetched = '2026-08-01T00:00:00Z';
  cache.fetch_failed = null;
  writeJson(CACHE_FILE, cache);
  callsBefore = calls().length;
  assert.match(reportOffline(), /^Rates: cached copy from 2026-08-01 \(fetching current rates failed: curl/);
});

test('the stale cache was in fact retried, once', () => {
  assert.equal(calls().length, callsBefore + 1);
});

test('a failure within a day leaves the same line', () => {
  assert.match(reportOffline(), /^Rates: cached copy from 2026-08-01 \(fetching current rates failed: curl/);
});

test('and that failure is not retried', () => {
  assert.equal(calls().length, callsBefore + 1);
});

test('a cache that only ever failed, 40 days old, is retried', () => {
  const cache = readJson(CACHE_FILE);
  cache.fetched = null;
  cache.fetch_failed = '2026-08-01T00:00:00Z old failure';
  writeJson(CACHE_FILE, cache);
  reportOffline();
  assert.notEqual(readJson(CACHE_FILE).fetch_failed, '2026-08-01T00:00:00Z old failure');
});

// ---------------------------------------------------------------- a fetch that succeeds
// The two pages come from the fixture, so the network is never asked. The fetch is made once and not again
// the same day.

const stamp = () => {
  const cache = readJson(CACHE_FILE);
  return cache.fetched ?? cache.fetch_failed;
};
const fetched = { one: '', two: '', stamp1: '', stamp2: '', calls1: [] as string[] };

test('the rates line says fetched today', () => {
  rmSync(CACHE, { recursive: true, force: true });
  CALLS.length = 0;
  fetched.one = reportFetching();
  fetched.stamp1 = stamp();
  fetched.calls1 = calls();
  fetched.two = reportFetching();
  fetched.stamp2 = stamp();
  assert.equal(fetched.one, `Rates: fetched ${today()}.`);
});

test("the fetch read the fixture's pages, never the network", () => {
  assert.deepEqual(fetched.calls1, ['pricing.md', 'overview.md']);
});

test('a second run the same day does not fetch again', () => {
  assert.equal(fetched.stamp2, fetched.stamp1);
});

test('and asks for no page the second time', () => {
  assert.deepEqual(calls(), fetched.calls1);
});

test('and prints the same rates line', () => {
  assert.equal(fetched.two, fetched.one);
});

test('an unknown model is recorded as missing', () => {
  assert.match(JSON.stringify(readJson(CACHE_FILE).models['claude-x']), /"missing"/);
});

// ---------------------------------------------------------------- Copilot CLI
// The session's events.jsonl holds every agent's model calls, each priced by Copilot.

const CLOG = `${FX}/copilot/session-state/sess-c/events.jsonl`;
const CJ = `${CWD}/docs/8-copilot/review/cost.jsonl`;
const CSESS = `${CWD}/.git/tdd-sdlc/sessions/sess-c`;

/** The one line Copilot's stop wrote. */
const copilotLine = () => {
  const [line] = jsonLines(CJ);
  assert.ok(line, `${CJ} holds no line`);
  return line;
};

test("on Copilot the mapping names the session's events log", () => {
  mkdirSync(`${CWD}/docs/8-copilot`);
  hook('map-session-to-task', {
    session_id: 'sess-c', cwd: CWD, tool_input: { command: 'bash /p/plan.sh status docs/8-copilot' },
  }, { COPILOT_CLI: '1', COPILOT_HOME: `${FX}/copilot` });
  assert.equal(lineOf(CSESS, 2), CLOG);
  writeFileSync(CSESS, ['docs/8-copilot', CLOG, '2026-09-08T15:00:00Z', '2026-09-08T15:02:00Z', '+0200']
    .map((l) => `${l}\n`).join(''));
});

test("Copilot's stop records one line", () => {
  hook('record-agent-cost', {
    hook_event_name: 'SubagentStop', session_id: 'sess-c', agent_id: 'cp1', agent_type: 'tdd-sdlc:red-unit',
    parent_agent_id: 'sess-c', transcript_path: CLOG, cwd: CWD,
  });
  assert.equal(lineCount(CJ), 1);
});

test("its tokens are the agent's usage records, cache taken out of input", () => {
  assert.equal(JSON.stringify(copilotLine().tokens),
    '{"input":200,"output":300,"cache_read":4900,"cache_create_5m":5900,"cache_create_1h":0}');
});

test('its turns, peak context and model', () => {
  const r = copilotLine();
  assert.equal(`${r.turns} ${r.peak_ctx} ${r.model}`, '2 6000 claude-haiku-4.5');
});

test("its dollars are Copilot's nano-AIU, in millionths: read, write, out", () => {
  const usd = copilotLine().usd;
  assert.equal([usd.read, usd.write, usd.out].map((d: number) => Math.round(d * 1e6)).join(' '), '690 7375 1500');
});

test("its window is Copilot's prompt limit", () => {
  assert.equal(copilotLine().window, 128000);
});

test("its span is the agent's own events", () => {
  const r = copilotLine();
  assert.equal(`${r.started} ${r.ended} ${r.seconds}`, '2026-09-08T15:00:10.000Z 2026-09-08T15:01:12.000Z 62');
});

test('a child of the session has no parent', () => {
  assert.equal(copilotLine().parent ?? null, null);
});

test('the plan and the assignment come from its prompt', () => {
  const r = copilotLine();
  assert.equal(`${r.plan} ${r.assignment.workflow} ${r.assignment.items.join(',')}`,
    'docs/8-copilot/plan.md implement-plan RU01');
});

let copilotOut = '';
let copilotMd = '';

test('a Copilot report fetches no rates', () => {
  rmSync(CACHE, { recursive: true, force: true });
  CALLS.length = 0;
  copilotOut = report(OFFLINE, 'docs/8-copilot').all;
  copilotMd = read(`${CWD}/docs/8-copilot/review/cost.md`);
  assert.equal(calls().length, 0);
});

test("and names Copilot's prices", () => {
  assert.equal(lastLine(copilotOut), 'Rates: as Copilot CLI priced each call.');
});

test('the session row is priced from its own calls', () => {
  assert.match(copilotMd,
    /^\| session \(own turns\) \| 1 \| \$0\.06 \| 86% \| \$0\.00 \| \$0\.05 \| \$0\.00 \| 2m \| gpt-6-luna \|/m);
});

test("the agent row from the agent's", () => {
  assert.match(copilotMd, /^\| red-unit \| 1 \| \$0\.01 \| 14% \| \$0\.00 \| \$0\.01 \| \$0\.00 \| 1m \| claude-haiku-4\.5 \|/m);
});

test("the session's volume is its own calls, against Copilot's window", () => {
  assert.match(copilotMd, /^\| session \(own turns\) \| 2 \| 110 \| 100 \| 21k \| 20k \| 21k \| 8% \|/m);
});

test("and the agent's", () => {
  assert.match(copilotMd, /^\| red-unit \| 2 \| 200 \| 300 \| 6k \| 5k \| 6k \| 5% \|/m);
});

test('the task total sums both', () => {
  assert.match(copilotMd, /^\| \$0\.07 \|/m);
});

test('nothing is left unpriced', () => {
  assert.doesNotMatch(copilotMd, /^\* excludes/m);
});

test("the legend names Copilot's prices", () => {
  assert.match(copilotMd, /^- `\$`: what Copilot CLI priced the calls at/m);
});

test('not API rates', () => {
  assert.doesNotMatch(copilotMd, /at API rates/);
});

// A task priced both ways: one Copilot agent priced by Copilot, one Copilot agent whose calls carry no price,
// one Claude Code agent.

const MJ = `${CWD}/docs/9-mixed/review/cost.jsonl`;

/** Runs the recorder for a Copilot agent that stopped. */
function crec(id: string, type: string): void {
  hook('record-agent-cost', {
    session_id: 'sess-c', agent_id: id, agent_type: `tdd-sdlc:${type}`, parent_agent_id: 'sess-c',
    transcript_path: CLOG, cwd: CWD,
  });
}

const mixedLine = (id: string) => jsonLines(MJ).find((r) => r.id === id) as Rec;

test('a write cached for an hour counts at the 1-hour TTL', () => {
  mkdirSync(`${CWD}/docs/9-mixed`);
  crec('cp2', 'green-unit');
  const t = mixedLine('cp2').tokens;
  assert.equal(`${t.cache_create_5m} ${t.cache_create_1h}`, '0 2990');
});

test('a call Copilot did not price leaves the line without dollars', () => {
  crec('cp3', 'stabilize');
  const r = mixedLine('cp3');
  assert.equal(`${r.usd ?? null} ${r.window}`, 'null 128000');
});

test('a call without a TTL counts at the 5-minute TTL', () => {
  const t = mixedLine('cp3').tokens;
  assert.equal(`${t.cache_create_5m} ${t.cache_create_1h}`, '1990 0');
});

test('an agent with no call in the log records nothing', () => {
  crec('cp9', 'green-unit');
  assert.equal(lineCount(MJ), 2);
});

/** records/tiny.jsonl's lines, changed by `edit`. */
function tinyAs(edit: (r: Rec) => void): string {
  return jsonLines(`${FX}/records/tiny.jsonl`).map((r) => { edit(r); return `${JSON.stringify(r)}\n`; }).join('');
}

let mixed = { last: '', md: '' };

test('the rates line names both sources', () => {
  appendFileSync(MJ, tinyAs((r) => { r.id = 'cl1'; r.plan = 'docs/9-mixed/plan.md'; delete r.assignment; }));
  mixed = { last: lastLine(report(OFFLINE, 'docs/9-mixed').all), md: read(`${CWD}/docs/9-mixed/review/cost.md`) };
  assert.match(mixed.last, /Copilot CLI rows: as Copilot priced each call\.$/);
});

test('the legend says which rows Copilot priced', () => {
  assert.match(mixed.md, /^- A row run on Copilot CLI carries the price Copilot/m);
});

test('the Copilot-priced agent keeps its price', () => {
  assert.match(mixed.md, /^\| green-unit \| 1 \| \$0\.01 \|/m);
});

test('the Claude Code agent is priced at the rates', () => {
  assert.match(mixed.md, /^\| implement-plan-module \| 1 \| \$[0-9]/m);
});

test('the unpriced Copilot call is left out, by name', () => {
  assert.match(mixed.md, /^\* excludes 1 unpriced agent \(claude-haiku-4\.5\)/m);
});

test('its context is against the window Copilot recorded', () => {
  assert.match(mixed.md, /^\| stabilize \| 1 \| [0-9].* \| 2% \|/m);
});

// A Copilot-priced task beside a line with neither a model nor dollars is not wholly Copilot-priced.

test('a line Copilot did not price keeps the rates line', () => {
  const dir = `${CWD}/docs/10-nomodel/review`;
  mkdirSync(dir, { recursive: true });
  const copilot = jsonLines(CJ).map((r) => `${JSON.stringify({ ...r, plan: 'docs/10-nomodel/plan.md' })}\n`).join('');
  const bare = tinyAs((r) => { r.id = 'nm1'; r.plan = 'docs/10-nomodel/plan.md'; delete r.assignment; delete r.model; });
  writeFileSync(`${dir}/cost.jsonl`, copilot + bare);
  assert.notEqual(lastLine(report(OFFLINE, 'docs/10-nomodel').all), 'Rates: as Copilot CLI priced each call.');
});
