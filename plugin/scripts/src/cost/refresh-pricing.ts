// `cost.sh refresh-pricing`, run before a release: rewrites the plugin's own pricing.json from the published pages.

import type { Io } from '../core/io.ts';
import { die, reason } from '../core/io.ts';
import { fromRoot, writeAtomic } from '../core/files.ts';
import { utcStamp } from '../core/time.ts';
import type { Json, Obj } from '../core/json.ts';
import { compare, isObject, toJson } from '../core/json.ts';
import type { Fetcher } from './pricing-pages.ts';
import { fetchRows, rowsToModels } from './pricing-pages.ts';
import type { PricingFiles } from './rates-cache.ts';
import { readObject } from './rates-cache.ts';

/** One model on one line, a space after every colon and comma, as the file has always been written. */
function modelLine(id: string, m: Json | undefined): string {
  return `    ${toJson(id)}:${toJson(m)}`.replace(/:/g, ': ').replace(/,/g, ', ');
}

/**
 * Fetches, and rewrites the plugin's table as the rows merged over it, dated today, one model per line.
 * Prints the file and the models added or changed.
 */
export function refreshPricing(io: Io, files: PricingFiles, fetcher: Fetcher, now: Date): number {
  const rows = fetchRows(fetcher);
  if ('error' in rows) die(`fetching current rates failed: ${rows.error}`, 1);
  const bundled = readObject(files.bundled);
  if (!bundled) die(`could not parse ${files.bundled}`, 1);
  const before = isObject(bundled.models) ? bundled.models : {};
  const after = rowsToModels(rows.rows, bundled) as Obj;
  const entries = Object.entries(after).map(([id, m]) => modelLine(id, m)).join(',\n');
  // The second source URL goes on its own line, under the first.
  const source = toJson(bundled.source).replace('","', '",\n             "');
  const content = `{
  "dated": "${utcStamp(now).split('T')[0]}",
  "source": ${source},
  "models": {
${entries}
  }
}
`;
  try {
    writeAtomic(files.bundled, content);
  } catch (e) {
    die(`could not write ${files.bundled}: ${reason(e)}`);
  }
  io.out(fromRoot(io, files.bundled));
  for (const id of Object.keys(after)) if (!(id in before)) io.out(`  added    ${id}`);
  for (const id of Object.keys(after)) {
    if (id in before && compare(before[id], after[id]) !== 0) io.out(`  changed  ${id}`);
  }
  return 0;
}
