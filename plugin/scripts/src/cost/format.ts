// Numbers and times as the reports print them.

/**
 * `x` with `digits` decimals, rounded from the exact value of the double, a tie to the even digit. 0.125
 * prints as 0.12. JavaScript's toFixed rounds a tie up, to 0.13.
 */
export function fixed(x: number, digits: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x < 0) {
    const s = fixed(-x, digits);
    return /[1-9]/.test(s) ? '-' + s : s;
  }
  const [mantissa, exponent] = exactParts(x);
  // x = mantissa * 2^exponent. Scale by 10^digits and divide exactly, keeping the remainder.
  let num = mantissa * 10n ** BigInt(digits);
  let den = 1n;
  if (exponent >= 0) num <<= BigInt(exponent);
  else den <<= BigInt(-exponent);
  let q = num / den;
  const twice = (num % den) * 2n;
  if (twice > den || (twice === den && q % 2n === 1n)) q += 1n;
  const s = q.toString().padStart(digits + 1, '0');
  return digits === 0 ? s : s.slice(0, -digits) + '.' + s.slice(-digits);
}

/** A finite double as an integer mantissa and a power of two. */
function exactParts(x: number): [bigint, number] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  if (biased === 0) return [fraction, -1074];
  return [fraction | (1n << 52n), biased - 1075];
}

/** A number rounded to six decimals. Every dollar amount is rounded so before it is summed. */
export function round6(x: number): number {
  return Number(fixed(x, 6));
}

/** A number to six significant digits, trailing zeros dropped: 0.0833333, 12.5, 10. */
export function short(x: number): string {
  return String(Number(x.toPrecision(6)));
}

// ---------------------------------------------------------------- times

/** Whole days from the date a text starts with to `today`; a large number when it has no date. */
export function daysSince(s: string, today: Date): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return 100000;
  const then = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((now - then) / 86400000);
}

/** "2026-09-08 14:12:00" for seconds since 1970, shifted by `offset` seconds. */
export function clockStamp(seconds: number, offset: number): string {
  return new Date((seconds + offset) * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

/** "14:12" for seconds since 1970, shifted by `offset` seconds. */
export function hhmm(seconds: number, offset: number): string {
  return clockStamp(seconds, offset).slice(11, 16);
}
