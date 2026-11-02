// The plan log's Suite Runs section. A full suite run measures one tree. Recorded with the tree's hash, a later
// guardrail reuses the figures while nothing moved, and reruns once something did.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { exists, fromRoot, readLines, readRawLines, repoRelative, writeLines } from '../core/files.ts';
import { treeHash } from '../core/git.ts';
import { clean } from '../core/lines.ts';
import { sectionRange } from '../core/sections.ts';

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
  const rels = run.paths.map((f) => {
    if (!exists(io, f)) die(`no such path: ${f}`);
    return repoRelative(io, f, true);
  });
  const hash = treeHash(io.repoRoot, rels);
  if (hash === null) die('could not hash the tree - is this a git repository?');
  const raw = readRawLines(io, log);
  if (!sectionRange(raw.map(clean), SUITE)) raw.push('', SUITE, '');
  const end = sectionRange(raw.map(clean), SUITE)![1];
  const figures = `total ${run.total} · skipped ${run.skipped} · ${run.verdict}`;
  raw.splice(end + 1, 0, `- ${run.stage} · tree ${hash} · ${figures} · paths: ${rels.join(',')}`);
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
  return {
    stage, hash, total: Number(total), skipped: Number(skipped), verdict,
    paths: paths.split(',').map((p) => p.trim()).filter((p) => p),
  };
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

/** Exit 0 with the last entry's figures while the tree under its paths is unchanged; exit 1 once it moved. */
export function suiteCheck(io: Io, log: string): number {
  const all = entries(io, log);
  if (!all) die(`no Suite Runs section in ${fromRoot(io, log)} - nothing recorded to compare`, 1);
  const last = all.pop();
  if (last === undefined) die('the Suite Runs section is empty', 1);
  const run = parseEntry(last.text);
  if (typeof run === 'string') die(`${fromRoot(io, log)}:${last.line}: ${run}`, 1);
  const now = treeHash(io.repoRoot, run.paths);
  if (now === null) die('could not hash the tree');
  if (now === run.hash) {
    io.out(`unchanged since ${run.stage}: total ${run.total}, skipped ${run.skipped}, ${run.verdict}`);
    return 0;
  }
  io.out(`moved since ${run.stage} - run the suite`);
  return 1;
}
