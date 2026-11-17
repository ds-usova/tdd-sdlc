// The plan log's Suite Runs section. A full suite run measures one tree. Recorded with the tree's hash, a later
// guardrail reuses the figures while nothing moved, and reruns once something did.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { fromRoot, readLines, readRawLines, writeLines } from '../core/files.ts';
import { under } from '../core/paths.ts';
import { sectionRange } from '../core/sections.ts';
import { addEntry, entryPaths, pathList, treeHashUnder } from './plan-log-entries.ts';

const SUITE = '## Suite Runs';

type Verdict = 'green' | 'red';

interface SuiteRun {
  stage: string;
  total: number;
  skipped: number;
  verdict: Verdict;
  paths: string[];
}

/** `suite record`'s flags as typed. */
type SuiteFlags = Record<'stage' | 'total' | 'skipped' | 'verdict', string> & { paths: string[] };

/**
 * `suite record`'s flags as a run. A flag missing, a verdict other than green or red, or a count that is not a
 * whole number is a usage error.
 */
export function suiteRun(flags: SuiteFlags): SuiteRun {
  const { stage, total, skipped, verdict, paths } = flags;
  if (!stage || !total || !skipped || !verdict) die('record needs --stage, --total, --skipped and --verdict');
  if (verdict !== 'green' && verdict !== 'red') die('--verdict is green or red');
  return { stage, total: wholeNumber('--total', total), skipped: wholeNumber('--skipped', skipped), verdict, paths };
}

function wholeNumber(flag: string, value: string): number {
  if (!/^[0-9]+$/.test(value)) die(`${flag} takes a whole number`);
  return Number(value);
}

/** Appends "- <stage> · tree <hash> · total <n> · skipped <n> · <verdict> · paths: a,b" to Suite Runs. */
export function suiteRecord(io: Io, log: string, run: SuiteRun): number {
  if (run.paths.length < 1) die('record needs at least one path to hash');
  const rels = entryPaths(io, run.paths);
  const hashed = treeHashUnder(io, log, rels);
  if (typeof hashed === 'string') die(`could not hash the tree: ${hashed}`);
  const { hash } = hashed;
  const raw = readRawLines(io, log);
  const figures = `total ${run.total} · skipped ${run.skipped} · ${run.verdict}`;
  addEntry(raw, SUITE, `- ${run.stage} · tree ${hash} · ${figures} · paths: ${rels.join(',')}`);
  writeLines(io, log, raw);
  io.out(`recorded: ${run.stage} · tree ${hash.slice(0, 12)} · ${figures}`);
  return 0;
}

/** A Suite Runs entry as `suite record` writes it. Entries written before the port still parse. */
const ENTRY = /^- (.*) · tree ([0-9a-f]*) · total ([^ ]*) · skipped ([^ ]*) · ([^ ]*) · paths: (.*)$/;

interface RecordedRun extends SuiteRun {
  hash: string;
}

/** Reads one Suite Runs entry. A string is what is wrong with it. */
function parseEntry(line: string): RecordedRun | string {
  const m = ENTRY.exec(line);
  if (!m) return `'${line}' is not a Suite Runs entry - suite record writes them`;
  const [, stage = '', hash = '', total = '', skipped = '', verdict = '', paths = ''] = m;
  for (const [name, value] of [['total', total], ['skipped', skipped]] as const) {
    if (!/^[0-9]+$/.test(value)) return `the Suite Runs entry's ${name} '${value}' is not a whole number`;
  }
  if (verdict !== 'green' && verdict !== 'red') return `the Suite Runs entry's verdict '${verdict}' is neither green nor red`;
  return { stage, hash, total: Number(total), skipped: Number(skipped), verdict, paths: pathList(paths) };
}

/** The log's Suite Runs entries, each with its 1-based line, or null with no such section. */
function entries(io: Io, log: string): { line: number; text: string }[] | null {
  const lines = readLines(io, log);
  const range = sectionRange(lines, SUITE);
  if (!range) return null;
  return lines.slice(range[0], range[1] + 1).map((text, i) => ({ line: range[0] + i + 1, text }))
    .filter((e) => e.text.startsWith('- '));
}

/** "<log>:<line>: <problem>" for each Suite Runs entry that does not read. */
export function suiteProblems(io: Io, log: string): string[] {
  return (entries(io, log) ?? []).flatMap((e) => {
    const run = parseEntry(e.text);
    return typeof run === 'string' ? [`${fromRoot(io, log)}:${e.line}: ${run}`] : [];
  });
}

/** Whether two path lists share a path: one of the first is, holds or lies under one of the second. */
function overlap(a: string[], b: string[]): boolean {
  return a.some((p) => b.some((q) => under(p, q) || under(q, p)));
}

/**
 * Exit 0 with the figures of the last entry of each path list while every tree is unchanged; exit 1 once one
 * moved. A log may hold several modules' runs: lists that share no path are separate measurements, and the last
 * entry of each stands.
 * An entry that does not read stops the check where it may be the last of some list.
 */
export function suiteCheck(io: Io, log: string): number {
  const all = entries(io, log);
  if (!all) die(`no Suite Runs section in ${fromRoot(io, log)} - nothing recorded to compare`, 1);
  if (all.length === 0) die('the Suite Runs section is empty', 1);
  let last: { at: number; run: RecordedRun }[] = [];
  const unread: { at: number; line: number; why: string }[] = [];
  all.forEach((e, at) => {
    const run = parseEntry(e.text);
    if (typeof run === 'string') {
      unread.push({ at, line: e.line, why: run });
      return;
    }
    // A later run stands for every earlier one it shares a path with, however its list was spelled or ordered.
    last = [...last.filter((l) => !overlap(l.run.paths, run.paths)), { at, run }];
  });
  // An unread entry stands in no one's way once every list has a later entry. Until then it may be the newest
  // run of one of them.
  const covered = last.length === 0 ? -1 : Math.min(...last.map((l) => l.at));
  const bad = unread.find((u) => u.at > covered);
  if (bad) die(`${fromRoot(io, log)}:${bad.line}: ${bad.why}`, 1);

  let moved = false;
  for (const { run } of last) {
    const now = treeHashUnder(io, log, run.paths);
    if (typeof now === 'string') die(`could not hash the tree: ${now}`);
    const which = last.length === 1 ? '' : ` · paths: ${run.paths.join(',')}`;
    if (now.hash === run.hash) {
      io.out(`unchanged since ${run.stage}: total ${run.total}, skipped ${run.skipped}, ${run.verdict}${which}`);
    } else {
      io.out(`moved since ${run.stage} - run the suite${which}`);
      moved = true;
    }
  }
  return moved ? 1 : 0;
}
