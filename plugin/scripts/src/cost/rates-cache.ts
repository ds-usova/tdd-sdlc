// Where a report's rates come from, and when they are fetched.
//
// Two tables hold them. The plugin ships pricing.json beside the script. A fetched copy is cached per user
// and merged over it, refreshed only when a report needs it: a model neither table prices, a cache older
// than a week. A failed fetch is stamped in the cache and not tried again for a day.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { reason } from '../core/io.ts';
import { writeAtomic } from '../core/files.ts';
import { daysSince } from './format.ts';
import { utcStamp } from '../core/time.ts';
import type { Json, Obj } from '../core/json.ts';
import { deepMerge, isObject, onlyString, or, parseJson } from '../core/json.ts';
import { own } from '../core/lookup.ts';
import type { Fetcher } from './pricing-pages.ts';
import { fetchRows, rowsToModels } from './pricing-pages.ts';
import type { Rate } from './rates.ts';
import { bareId, rateTable } from './rates.ts';

/** Where the two tables live. */
export interface PricingFiles {
  /** The plugin's own table, beside the script. */
  bundled: string;
  /** The per-user cache of fetched rates. */
  cache: string;
}

export function readObject(path: string): Obj | null {
  try {
    const v = parseJson(readFileSync(path, 'utf8'));
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

/** The plugin's table with the cache merged over it. An unreadable cache is ignored. */
function currentRates(files: PricingFiles): Obj {
  const bundled = readObject(files.bundled) ?? {};
  const cache = existsSync(files.cache) ? readObject(files.cache) : null;
  if (!cache) return bundled;
  return { ...cache, models: deepMerge(or(bundled.models, {}), or(cache.models, {})) };
}

/** Writes a JSON file through a sibling temp file. The reason when it could not, else ''. Never throws. */
function writeJson(path: string, value: Json): string {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeAtomic(path, JSON.stringify(value, null, 2) + '\n');
    return '';
  } catch (e) {
    return reason(e) || 'unknown error';
  }
}

/** Whether a table prices the id, as written or without its date. */
function hasRate(rates: Obj, id: string): boolean {
  const models = isObject(rates.models) ? rates.models : {};
  const priced = (m: Json | undefined): boolean => isObject(m) && (m.missing === undefined || m.missing === null);
  return priced(own(models, id)) || priced(own(models, bareId(id)));
}

/** The date a `missing` entry carries for the id, or ''. */
function missingSince(rates: Obj, id: string): string {
  const models = isObject(rates.models) ? rates.models : {};
  const m = own(models, id);
  return isObject(m) ? onlyString(m.missing) : '';
}

/** Whether the report should fetch: a needed model unpriced, or the cache older than a week. */
function shouldFetch(rates: Obj, needed: string[], today: Date): boolean {
  const fetched = onlyString(rates.fetched);
  const failed = onlyString(rates.fetch_failed);
  // A failure less than a day old holds every fetch back.
  if (failed && daysSince(failed, today) <= 1) return false;
  for (const id of needed) {
    if (hasRate(rates, id)) continue;
    // A model the last fetch found missing is looked for again after a day.
    const since = missingSince(rates, id);
    if (!since || daysSince(since, today) > 1) return true;
  }
  // No cache yet is a fetch. Its age is its fetch, or its failed fetch when it has never been fetched.
  const stamp = fetched || failed;
  return !stamp || daysSince(stamp, today) > 7;
}

/** The sentence naming where the rates came from, and the table to price at. */
export interface Rates {
  line: string;
  table: Map<string, Rate>;
}

/** Decides whether to fetch, fetches, and returns the rates and the line that names them. */
export function ensureRates(files: PricingFiles, needed: string[], fetcher: Fetcher, now: Date): Rates {
  let rates = currentRates(files);
  let failed = onlyString(rates.fetch_failed);
  if (shouldFetch(rates, needed, now)) {
    const result = fetchIntoCache(files, needed, fetcher, now);
    if ('error' in result) {
      failed = `${utcStamp(now)} ${result.error}`;
      writeJson(files.cache, { ...currentRates(files), fetch_failed: failed });
    } else {
      failed = '';
    }
    rates = currentRates(files);
  }
  const fetched = onlyString(rates.fetched);
  const dated = onlyString((readObject(files.bundled) ?? {}).dated);
  // A failure is named while it still holds the fetch back: this run's, or one less than a day old.
  const why = failed && daysSince(failed, now) <= 1
    ? ` (fetching current rates failed: ${failed.slice(failed.indexOf(' ') + 1)})`
    : '';
  let line: string;
  if (fetched && !failed) line = `Rates: fetched ${fetched.split('T')[0]}.`;
  else if (fetched) line = `Rates: cached copy from ${fetched.split('T')[0]}${why}.`;
  else line = `Rates: the plugin's table, dated ${dated || 'unknown'}${why}.`;
  return { line, table: rateTable(rates) };
}

/**
 * Fetches, and rewrites the cache as the fetched rows merged over the plugin's table, with a `missing`
 * entry, dated today, for every needed model neither lists.
 */
function fetchIntoCache(files: PricingFiles, needed: string[], fetcher: Fetcher, now: Date): { error: string } | { ok: true } {
  const rows = fetchRows(fetcher);
  if ('error' in rows) return rows;
  const today = utcStamp(now).replace(/T.*/s, '');
  const models = rowsToModels(rows.rows, readObject(files.bundled) ?? {}) as Obj;
  for (const id of needed) {
    const known = or(own(models, id), null) !== null || or(own(models, bareId(id)), null) !== null;
    if (!known) models[id] = { missing: today };
  }
  const cache = { dated: today, fetched: utcStamp(now), fetch_failed: null, models };
  const why = writeJson(files.cache, cache);
  return why === '' ? { ok: true } : { error: `could not write the cache: ${why}` };
}
