// The rates a report prices tokens at, dollars per million tokens and the context window per model id, and the
// pricing of token counts at them. rates-cache.ts says where the table comes from.

import type { Dollars } from '../core/cost-line.ts';
import type { Obj } from '../core/json.ts';
import { isObject, or } from '../core/json.ts';
import type { Tokens } from '../core/transcript.ts';
import { round6 } from './format.ts';
import { DEFAULT_MULTIPLIERS } from './pricing-pages.ts';

/** One model's rates. The multipliers are relative to the input rate. */
export interface Rate {
  input: number;
  output: number;
  cacheRead: number;
  write5m: number;
  write1h: number;
  /** The context window in tokens, or '' when no table knows it. */
  window: string;
}

/** A model's dollars for one set of token counts, and its window. */
export interface Priced extends Dollars {
  window: string;
}

/** A model id without a trailing date: claude-opus-4-5-20251101 → claude-opus-4-5. */
export function bareId(id: string): string {
  return id.replace(/-[0-9]{8}$/, '');
}

/**
 * Prices token counts at a model's rates; null when no table prices it. An id is looked up as written,
 * then without its date. Input and cache reads are priced at the input rate and the read multiplier,
 * cache writes at their TTL's multiplier, output at the output rate. Each amount is rounded to six
 * decimals, as the report sums them.
 */
export function price(table: Map<string, Rate>, model: string, t: Tokens): Priced | null {
  const r = table.get(model) ?? table.get(bareId(model));
  if (!r) return null;
  return {
    read: round6((t.input + t.cacheRead * r.cacheRead) * r.input / 1000000),
    write: round6((t.cache5m * r.write5m + t.cache1h * r.write1h) * r.input / 1000000),
    out: round6(t.output * r.output / 1000000),
    window: r.window,
  };
}

/** The models a rates document prices, missing ones left out, with the multipliers' defaults filled in. */
export function rateTable(rates: Obj): Map<string, Rate> {
  const table = new Map<string, Rate>();
  const models = isObject(rates.models) ? rates.models : {};
  for (const [id, m] of Object.entries(models)) {
    if (!isObject(m) || (m.missing !== undefined && m.missing !== null)) continue;
    table.set(id, {
      input: Number(or(m.input, 0)),
      output: Number(or(m.output, 0)),
      cacheRead: Number(or(m.cache_read, DEFAULT_MULTIPLIERS.cacheRead)),
      write5m: Number(or(m.cache_write_5m, DEFAULT_MULTIPLIERS.write5m)),
      write1h: Number(or(m.cache_write_1h, DEFAULT_MULTIPLIERS.write1h)),
      window: m.window === undefined || m.window === null ? '' : String(m.window),
    });
  }
  return table;
}
