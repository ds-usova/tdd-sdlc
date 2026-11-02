// cost.sh: turns the cost lines the hooks appended during a run into the task's review/cost.md and
// review/activity.html, and refreshes the plugin's rates table before a release. See scripts/cost/README.md.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fromRoot, isDir, isFile, resolvePath, writeAtomic } from '../core/files.ts';
import { gitDir } from '../core/git.ts';
import { jsonLines } from '../core/json.ts';
import { nativePath, scriptsDir, slashed } from '../core/paths.ts';
import type { Io } from '../core/io.ts';
import { oneInFlight } from '../core/in-flight.ts';
import { die, reason } from '../core/io.ts';
import type { LaneRows } from './activity.ts';
import { agentLane, fillTemplate, itemTitles, pageData, pageOffset, sessionLane } from './activity.ts';
import { utcStamp } from '../core/time.ts';
import type { Fetcher } from './pricing-pages.ts';
import { curlFetcher } from './pricing-pages.ts';
import type { PricingFiles, Rates } from './rates-cache.ts';
import { ensureRates } from './rates-cache.ts';
import { refreshPricing } from './refresh-pricing.ts';
import type { RecordedLine } from '../core/cost-line.ts';
import type { Agent } from './agents.ts';
import { agentOf, isCurrent, latestPerAgent } from './agents.ts';
import type { ModelUsage, SessionCost, SessionWindow } from './sessions.ts';
import { sessionCost, sessionIds, sessionUsage, sessionWindow, unavailableSession } from './sessions.ts';
import type { PricedBy } from './render.ts';
import { renderReport } from './render.ts';
import type { Transcript } from '../core/transcript.ts';
import { readTranscript } from '../core/transcript.ts';
import { eventsOrNone, transcriptEvents } from '../core/transcript-events.ts';

const USAGE = `Usage:
  <plugin>/scripts/cost/cost.sh report [--no-activity] [--activity-timeout <seconds>]
                                       [<task directory> | <cost.jsonl>]
  <plugin>/scripts/cost/cost.sh refresh-pricing

Commands:
  report           Read the task's review/cost.jsonl and write review/cost.md and activity.html beside it.
  refresh-pricing  Fetch the published rates and rewrite the plugin's own pricing.json, beside the
                   script, dated today. Run before a release.

Options of report:
  --no-activity                 Write cost.md only.
  --activity-timeout <seconds>  Give up on activity.html after this long; 300 by default. cost.md is
                                written first either way.

The task is named as a directory, as its review/cost.jsonl, or not at all when one task under docs/
carries a cost.jsonl. An archived task under docs/implemented/ is named explicitly.

Exit codes: 0 done, with or without activity.html - 1 no cost lines to report on, or the fetch failed -
2 bad usage - 70 an internal error.`;

/** What a report needs from outside its arguments. Tests pass their own. */
export interface CostEnv {
  /** scripts/cost: the template and the plugin's rates table. */
  costDir: string;
  /** The per-user cache of fetched rates. */
  cacheFile: string;
  fetcher: Fetcher;
  now: () => Date;
  /** Reads a session's intervals from its transcript rows. */
  events: typeof transcriptEvents;
}

/** The parsed command line of `report`. */
interface ReportOptions {
  target: string;
  activity: boolean;
  /** Seconds the activity page may take. */
  activityLimit: number;
}


/** The real environment: the files beside the script, the user's cache, curl and the clock. */
export function processEnv(): CostEnv {
  const cacheHome = nativePath(process.env.XDG_CACHE_HOME || join(process.env.HOME || homedir(), '.cache'));
  return {
    costDir: slashed(join(scriptsDir(), 'cost')),
    cacheFile: join(cacheHome, 'tdd-sdlc', 'pricing.json'),
    fetcher: curlFetcher,
    now: () => new Date(),
    events: transcriptEvents,
  };
}

function pricingFiles(env: CostEnv): PricingFiles {
  return { bundled: `${env.costDir}/pricing.json`, cache: env.cacheFile };
}

/** The `cost` entry of sdlc.mjs. */
export const cost = {
  run(io: Io, argv: string[]): number {
    return runCost(io, argv, processEnv());
  },
};

export function runCost(io: Io, argv: string[], env: CostEnv): number {
  const command = argv[0] ?? '';
  if (command === '') {
    io.out(USAGE);
    return 2;
  }
  if (command === '--help' || command === '-h') {
    io.out(USAGE);
    return 0;
  }
  const options: ReportOptions = { target: '', activity: true, activityLimit: 300 };
  const args = argv.slice(1);
  for (let a = args.shift(); a !== undefined; a = args.shift()) {
    if (a === '-h' || a === '--help') {
      io.out(USAGE);
      return 0;
    }
    if (a === '--no-activity') {
      options.activity = false;
    } else if (a === '--activity-timeout') {
      const n = args.shift() ?? '';
      if (!/^[0-9]+$/.test(n)) die('--activity-timeout takes a whole number of seconds');
      options.activityLimit = Number(n);
    } else {
      if (options.target !== '') die(`the task is named once: ${options.target} and ${a}`);
      options.target = a;
    }
  }
  const files = pricingFiles(env);
  if (command === 'report') {
    const template = `${env.costDir}/activity-template.html`;
    if (!existsSync(template)) die(`no activity template beside the script: ${template}`);
    if (!existsSync(files.bundled)) die(`no pricing table beside the script: ${files.bundled}`);
    return report(io, options, env);
  }
  if (command === 'refresh-pricing') {
    if (!existsSync(files.bundled)) die(`no pricing table beside the script: ${files.bundled}`);
    if (options.target !== '') die('refresh-pricing takes no task');
    return refreshPricing(io, files, env.fetcher, env.now());
  }
  die(`unknown command '${command}' (try --help)`);
}

// ---------------------------------------------------------------- finding the task

function absolute(io: Io, path: string): string {
  return slashed(resolve(resolvePath(io, path)));
}

/**
 * The task's cost.jsonl: named as a directory or as the file itself, or the one task under docs/ that
 * carries one. An archived task under docs/implemented/ is named explicitly.
 */
export function findJsonl(io: Io, given: string): string {
  if (given !== '') {
    let jsonl: string;
    if (given.endsWith('.jsonl')) jsonl = given;
    else if (isDir(io, given)) jsonl = `${absolute(io, given)}/review/cost.jsonl`;
    else jsonl = `${given}/review/cost.jsonl`;
    if (!isFile(io, jsonl)) die(`no cost lines yet: ${fromRoot(io, jsonl)} does not exist`, 1);
    return absolute(io, jsonl);
  }
  return oneInFlight(io, {
    file: 'review/cost.jsonl',
    depth: 3,
    noun: 'task',
    none: `no <n>-<task>/review/cost.jsonl under ${io.repoRoot}/docs - name the task directory`,
    noneCode: 1,
    several: (count, noun) => `docs/ holds ${count} ${noun}s with cost lines - name one:`,
    item: (path) => `  ${fromRoot(io, path)}`,
  });
}

// ---------------------------------------------------------------- report

/** A session the file names, with its window and transcript read once. */
interface Session {
  id: string;
  window: SessionWindow | null;
  transcript: Transcript | null;
  usage: ModelUsage[];
}

function loadSessions(io: Io, lines: RecordedLine[]): Session[] {
  const dir = gitDir(io.repoRoot);
  return sessionIds(lines).map((id) => {
    const window = sessionWindow(dir, id, lines);
    if (!window) return { id, window, transcript: null, usage: [] };
    let transcript: Transcript;
    try {
      transcript = readTranscript(io, id, window.transcript);
    } catch (e) {
      io.err(`session ${id.slice(0, 8)}: transcript not read: ${reason(e)}`);
      return { id, window: null, transcript: null, usage: [] };
    }
    return { id, window, transcript, usage: sessionUsage(transcript.rows, window.from, window.to) };
  });
}

/**
 * How the report is priced. Copilot CLI records the dollars it priced each call at; those are taken as
 * they are. Rates are looked up, and fetched when needed, only for the rest.
 */
function pricing(env: CostEnv, current: RecordedLine[], sessions: Session[], now: Date): Rates & { pricedBy: PricedBy } {
  const needed = new Set<string>();
  for (const line of current) {
    if ((line.usd === undefined || line.usd === null) && typeof line.model === 'string' && line.model !== '') needed.add(line.model);
  }
  for (const s of sessions) for (const u of s.usage) if (!u.usd && u.model !== '') needed.add(u.model);
  const hostAny = current.some((l) => l.usd !== undefined && l.usd !== null) || sessions.some((s) => s.transcript?.copilot);
  const hostAll = current.every((l) => l.usd !== undefined && l.usd !== null);
  if (hostAny && needed.size === 0 && hostAll) {
    return { pricedBy: 'copilot', line: 'Rates: as Copilot CLI priced each call.', table: new Map() };
  }
  const rates = ensureRates(pricingFiles(env), [...needed].sort(), env.fetcher, now);
  if (!hostAny) return { pricedBy: 'rates', ...rates };
  return { pricedBy: 'mixed', line: `${rates.line} Copilot CLI rows: as Copilot priced each call.`, table: rates.table };
}

/** writeAtomic, and a write that fails stops the command with exit 2. */
function writeText(path: string, content: string): void {
  try {
    writeAtomic(path, content);
  } catch (e) {
    die(`could not write ${path}: ${reason(e)}`);
  }
}

/** Writes cost.md, then activity.html unless asked not to, and prints both paths and the rates line. */
export function report(io: Io, options: ReportOptions, env: CostEnv): number {
  const jsonl = findJsonl(io, options.target);
  const reviewDir = dirname(jsonl);
  const taskDir = dirname(reviewDir);
  const taskName = basename(taskDir);
  const now = env.now();

  const lines = jsonLines(readFileSync(jsonl, 'utf8').split('\n'));
  const latest = latestPerAgent(lines);
  const current = latest.filter(isCurrent);
  if (current.length === 0) die(`${fromRoot(io, jsonl)} holds no agent lines`, 1);

  const sessions = loadSessions(io, lines);
  const rates = pricing(env, current, sessions, now);
  const agents = current.map((line) => agentOf(line, rates.table));
  const costs: SessionCost[] = sessions.map((s) =>
    s.window ? sessionCost(s.id, s.window, s.usage, rates.table) : unavailableSession(s.id));

  const md = renderReport({
    task: taskName, now: utcStamp(now), agents, sessions: costs, skipped: latest.length - current.length,
    rates: rates.line, pricedBy: rates.pricedBy,
  });
  writeText(`${reviewDir}/cost.md`, md.map((l) => l + '\n').join(''));
  io.out(`${fromRoot(io, reviewDir)}/cost.md`);

  io.out(activityPage(io, options, env, { jsonl, taskDir, taskName, agents, sessions }));
  io.out(rates.line);
  return 0;
}

/** Builds activity.html. Returns its path, or the line that says why it was not written. */
function activityPage(
  io: Io, options: ReportOptions, env: CostEnv,
  run: { jsonl: string; taskDir: string; taskName: string; agents: Agent[]; sessions: Session[] },
): string {
  if (!options.activity) return 'activity.html not written: --no-activity';
  const deadline = Date.now() + options.activityLimit * 1000;
  io.err(`activity: agent lanes from ${fromRoot(io, run.jsonl)}`);
  const lanes: LaneRows[] = run.agents.map(agentLane);
  for (const s of run.sessions) {
    if (!s.window || !s.transcript) continue;
    io.err(`activity: session ${s.id.slice(0, 8)}`);
    const { transcript, window } = s;
    // The lane is drawn without intervals when they cannot be read, and the reason is said on stderr and on the
    // lane: the page matters more than one session's timeline.
    const read = eventsOrNone(() => env.events(transcript.rows, `session:${s.id}`, window.from, window.to));
    if (read.why !== null) io.err(`session ${s.id.slice(0, 8)}: activity not read: ${read.why}`);
    lanes.push(sessionLane(s.id, s.window, read.events, read.why ?? ''));
    if (Date.now() >= deadline) {
      return `activity.html not written: session ${s.id.slice(0, 8)} ran past the ${options.activityLimit}-second limit`;
    }
  }
  const titles = itemTitles(run.agents, io.repoRoot, run.taskDir, run.taskName);
  const data = pageData(run.taskName, pageOffset(run.agents), titles, lanes);
  const page = fillTemplate(readFileSync(`${env.costDir}/activity-template.html`, 'utf8'), data);
  if (page === null) return 'activity.html not written: the page could not be rendered';
  const target = `${dirname(run.jsonl)}/activity.html`;
  writeText(target, page);
  return fromRoot(io, target);
}
