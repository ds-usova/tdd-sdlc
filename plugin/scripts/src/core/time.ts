// Moments as the scripts write and read them: UTC to the second, the machine's offset from UTC, and the seconds
// between two of them.

import { pad2 } from './text.ts';

const STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/;

/** "2026-09-08T14:12:00Z": a moment in UTC to the second. */
export function utcStamp(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Seconds since 1970 for "2026-09-08T14:12:00.000Z". Only the date and the time of day are read; a
 * fraction and a zone after them are ignored. -1 when the text does not start with a timestamp.
 */
export function epoch(s: string): number {
  const [y, mo, d, h, mi, se] = STAMP.exec(s)?.slice(1).map(Number) ?? [];
  if (y === undefined || mo === undefined) return -1;
  return Date.UTC(y, mo - 1, d, h, mi, se) / 1000;
}

/** The machine's UTC offset at that moment: a sign, two digits of hours, two of minutes. "+0200". */
export function offsetOf(d: Date): string {
  const minutes = -d.getTimezoneOffset();
  const a = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${pad2(Math.floor(a / 60))}${pad2(a % 60)}`;
}

/** Whole seconds from one UTC timestamp to another; 0 when either is not one, or the second is earlier. */
export function span(from: string, to: string): number {
  const a = epoch(from);
  const b = epoch(to);
  return a < 0 || b < 0 ? 0 : Math.max(b - a, 0);
}

/** The active part of the wall time: the wall time less every idle window. */
export function active(seconds: number, idle: [string, string][]): number {
  let gap = 0;
  for (const [from, to] of idle) {
    const a = epoch(from);
    const b = epoch(to);
    if (a >= 0 && b > a) gap += b - a;
  }
  return Math.max(seconds - gap, 0);
}
