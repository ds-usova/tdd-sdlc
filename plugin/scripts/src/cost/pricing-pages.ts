// The published pages the rates are read from: the pricing page's model table and the models overview's
// comparison table. Fetching them with curl, and reading them into rows.

import { spawnSync } from 'node:child_process';
import type { Json, Obj } from '../core/json.ts';
import { deepMerge, or } from '../core/json.ts';
import { short } from './format.ts';

const PRICING_PAGE = 'https://platform.claude.com/docs/en/about-claude/pricing.md';
const MODELS_PAGE = 'https://platform.claude.com/docs/en/models/overview.md';

/** Fetches one page: its text, or why it could not. An empty reason means the fetcher had none to give. */
export type Fetcher = (url: string) => { text: string } | { error: string };

/** Fetches with curl: the one on PATH, which on Windows is the curl.exe Windows ships or Git's. */
export function curlFetcher(url: string): { text: string } | { error: string } {
  return curlResult(spawnSync('curl', ['-fsSL', '--max-time', '10', url], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
}

/** What spawnSync returns for one curl run, as far as curlResult reads it. */
export interface CurlRun {
  error?: Error & { code?: string };
  status: number | null;
  stdout: string;
  stderr: string;
}

/** A curl run read as a page or a reason. Only a curl that could not be started is "not installed". */
export function curlResult(r: CurlRun): { text: string } | { error: string } {
  if (r.error?.code === 'ENOENT' || r.status === 127) return { error: 'curl is not installed' };
  // A timeout or an overflowed buffer also sets error: it names itself.
  if (r.error) return { error: r.error.message };
  if (r.status !== 0) return { error: (r.stderr ?? '').replace(/\n.*/s, '').replace(/\r$/, '') };
  return { text: r.stdout };
}

/** Fetches the pricing page, then the models page, and reads them into rows. */
export function fetchRows(fetcher: Fetcher): { rows: PageRow[] } | { error: string } {
  const pricing = fetcher(PRICING_PAGE);
  if ('error' in pricing) return { error: pricing.error || 'curl failed on the pricing page' };
  const models = fetcher(MODELS_PAGE);
  if ('error' in models) return { error: models.error || 'curl failed on the models page' };
  const rows = parsePages(pricing.text, models.text);
  return rows.length ? { rows } : { error: 'no model table on the pricing page' };
}

/** The multipliers of the input rate a model takes where its rates name none. */
export const DEFAULT_MULTIPLIERS = { cacheRead: 0.1, write5m: 1.25, write1h: 2 } as const;

/** One model as the pages give it. Multipliers are relative to the input rate; null when not given. */
export interface PageRow {
  id: string;
  input: number;
  output: number;
  cacheRead: number | null;
  write5m: number | null;
  write1h: number | null;
  window: number | null;
}

/** The cells of a markdown table row, without the outer pipes, trimmed. */
function cells(line: string): string[] {
  return line.replace(/^[ \t]*\|/, '').replace(/\|[ \t]*$/, '').split('|').map((c) => c.trim());
}

/** "Claude Opus 4.1 ([retired ...](...))" → "Claude Opus 4.1". */
function modelName(cell: string): string {
  return cell.replace(/ *\(.*$/, '').replace(/[*`]/g, '').trim();
}

/** "Claude Opus 4.1" → "claude-opus-4-1". */
function derivedId(name: string): string {
  return name.toLowerCase().replace(/[. ]+/g, '-');
}

/** "$12.50 / MTok" → 12.5. null where no dollar figure is in the cell. */
function dollars(cell: string | undefined): number | null {
  const m = /\$([0-9]+(\.[0-9]+)?)/.exec(cell ?? '');
  return m ? Number(m[1]) : null;
}

/** "1M tokens" → 1000000, "200K tokens" → 200000. */
function windowOf(cell: string): number | null {
  const m = /([0-9]+(\.[0-9]+)?)[ ]*([MK])/.exec(cell);
  if (!m) return null;
  return Math.trunc(Number(m[1]) * (m[3] === 'M' ? 1000000 : 1000));
}

function backticked(cell: string): string {
  return /`([^`]+)`/.exec(cell)?.[1] ?? '';
}

const isRow = (line: string): boolean => /^[ \t]*\|/.test(line);

/**
 * Reads the pricing page's model table and the models overview's comparison table into one row per model
 * id. Which page is which is read from the tables. A row it cannot read is dropped.
 */
export function parsePages(pricingPage: string, modelsPage: string): PageRow[] {
  const lines = [...pricingPage.split('\n'), ...modelsPage.split('\n')].map((l) => l.replace(/\r$/, ''));
  const priced: { name: string; input: number; output: number; cr: number | null; c5: number | null; c1: number | null }[] = [];
  const ids = new Map<string, string>();
  const aliases = new Map<string, string>();
  const windows = new Map<string, number | null>();
  let col = { input: 0, output: 0, c5: 0, c1: 0, hit: 0 };
  let inPricing = false;
  let skipRule = false;
  let inModels = false;
  let names: string[] = [];

  for (const line of lines) {
    // The pricing table: a header naming "Base input", the rule line, then one row per model.
    if (isRow(line) && /base input/.test(line.toLowerCase())) {
      col = { input: 0, output: 0, c5: 0, c1: 0, hit: 0 };
      cells(line).forEach((h, i) => {
        const l = h.toLowerCase();
        if (/base input/.test(l)) col.input = i + 1;
        else if (/5m cache write/.test(l)) col.c5 = i + 1;
        else if (/1h cache write/.test(l)) col.c1 = i + 1;
        else if (/cache hit/.test(l)) col.hit = i + 1;
        else if (/^output/.test(l)) col.output = i + 1;
      });
      inPricing = col.input > 0 && col.output > 0;
      skipRule = true;
      continue;
    }
    if (inPricing && isRow(line)) {
      if (skipRule) { skipRule = false; continue; }
      const c = cells(line);
      const at = (i: number): string | undefined => (i ? c[i - 1] : undefined);
      const [first] = c;
      if (first === undefined) continue;
      const name = modelName(first);
      const input = dollars(at(col.input));
      const output = dollars(at(col.output));
      if (name === '' || input === null || output === null || input === 0) continue;
      const ratio = (i: number): number | null => {
        const d = dollars(at(i));
        return d === null ? null : Number(short(d / input));
      };
      priced.push({ name, input, output, cr: ratio(col.hit), c5: ratio(col.c5), c1: ratio(col.c1) });
      continue;
    }
    if (inPricing) inPricing = false;

    // The models table: the header names the models; three rows carry the id, the alias and the window.
    if (isRow(line) && /Claude/.test(line) && /feature/.test(line.toLowerCase())) {
      names = cells(line).map(modelName);
      inModels = true;
      continue;
    }
    if (inModels && isRow(line)) {
      const [label, ...values] = cells(line);
      if (label === undefined) continue;
      const l = label.toLowerCase();
      for (const [i, cell] of values.entries()) {
        const name = names[i + 1] ?? '';
        if (/claude api id/.test(l)) ids.set(name, backticked(cell));
        else if (/claude api alias/.test(l)) aliases.set(name, backticked(cell));
        else if (/context window/.test(l)) windows.set(name, windowOf(cell));
      }
      continue;
    }
    if (inModels) inModels = false;
  }

  const rows: PageRow[] = [];
  for (const p of priced) {
    const id = ids.get(p.name) || derivedId(p.name);
    const row = { input: p.input, output: p.output, cacheRead: p.cr, write5m: p.c5, write1h: p.c1, window: windows.get(p.name) ?? null };
    rows.push({ id, ...row });
    const alias = aliases.get(p.name) ?? '';
    if (alias && alias !== id) rows.push({ id: alias, ...row });
  }
  return rows;
}

/** The rows as a models object merged over the plugin's: a multiplier at its default is left out. */
export function rowsToModels(rows: PageRow[], bundled: Obj): Json {
  const fetched: Obj = {};
  for (const r of rows) {
    const m: Obj = { input: r.input, output: r.output };
    if (r.cacheRead !== null && r.cacheRead !== DEFAULT_MULTIPLIERS.cacheRead) m.cache_read = r.cacheRead;
    if (r.write5m !== null && r.write5m !== DEFAULT_MULTIPLIERS.write5m) m.cache_write_5m = r.write5m;
    if (r.write1h !== null && r.write1h !== DEFAULT_MULTIPLIERS.write1h) m.cache_write_1h = r.write1h;
    if (r.window !== null) m.window = r.window;
    fetched[r.id] = m;
  }
  return deepMerge(or(bundled.models, {}), fetched);
}
