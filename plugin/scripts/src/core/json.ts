// JSON values: reading their fields, comparing, sorting and printing them. The activity page embeds a JSON
// document, and the golden page in tests/fixtures/cost pins it byte for byte. So the order of types, the order of
// keys and every escape are fixed here, not left to JSON.stringify.

import { own } from './lookup.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json } | RawNumber;

/**
 * A number printed exactly as written: "0.330200", not 0.3302. The page's dollars are six-decimal text
 * turned into numbers, and they print as that text.
 */
export class RawNumber {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

export type Obj = { [key: string]: Json };

/** A plain JSON object: not an array, not null and not a RawNumber. */
export function isObject(v: unknown): v is { [key: string]: Json } {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof RawNumber);
}

/**
 * A typed record as the JSON object it prints as. The caller vouches that every field is a JSON value, and that
 * an optional field is left unset, never set to undefined: toJson would print that as null.
 */
export function jsonObject(record: object): Obj {
  return record as Obj;
}

/** The value, or the fallback when it is missing, null or false. */
export function or<T>(v: Json | undefined, fallback: T): Json | T {
  return v === undefined || v === null || v === false ? fallback : v;
}

/** A text field: '' when missing, null or false. A string as it is, any other value as compact JSON. */
export function str(v: Json | undefined): string {
  return asText(or(v, ''));
}

/** A payload field as text: str, with carriage returns removed and trailing newlines dropped. */
export function payloadText(v: Json | undefined): string {
  return str(v).replace(/\r/g, '').replace(/\n+$/, '');
}

/** A string field; '' for any other value. */
export function onlyString(v: Json | undefined): string {
  return typeof v === 'string' ? v : '';
}

/**
 * A numeric field: a finite number, or a string written as a plain decimal number, read as its number. 0 for
 * anything else: "Infinity", "NaN", "1e999" and "0x10" would print as no count at all.
 */
export function num(v: Json | undefined): number {
  const n = numberIn(v);
  return Number.isFinite(n) ? n : 0;
}

const PLAIN_DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/;

function numberIn(v: Json | undefined): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && PLAIN_DECIMAL.test(v)) return Number(v);
  return 0;
}

/** A field of an object; undefined for anything else. */
export function field(v: Json | undefined, key: string): Json | undefined {
  return isObject(v) ? v[key] : undefined;
}

// ---------------------------------------------------------------- ordering

/** The order of types: null, false, true, numbers, strings, arrays, objects. */
function rank(v: Json | undefined): number {
  if (v === undefined || v === null) return 0;
  if (v === false) return 1;
  if (v === true) return 2;
  if (typeof v === 'number' || v instanceof RawNumber) return 3;
  if (typeof v === 'string') return 4;
  if (Array.isArray(v)) return 5;
  return 6;
}

function numberOf(v: number | RawNumber): number {
  return v instanceof RawNumber ? Number(v.text) : v;
}

/** -1, 0 or 1 by UTF-16 code units, as `<` orders strings. */
export function textOrder(x: string, y: string): number {
  if (x < y) return -1;
  return x > y ? 1 : 0;
}

/** Compares two values: by type first, then by value. A missing field counts as null. */
export function compare(a: Json | undefined, b: Json | undefined): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 3) return numberOf(a as number) - numberOf(b as number);
  if (ra === 4) return textOrder(String(a), String(b));
  if (ra === 5) {
    const x = a as Json[];
    const y = b as Json[];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = compare(x[i], y[i]);
      if (c !== 0) return c;
    }
    return x.length - y.length;
  }
  if (ra === 6) {
    // Objects compare by their sorted key lists first, then by the values key by key.
    const x = a as { [key: string]: Json };
    const y = b as { [key: string]: Json };
    const kx = Object.keys(x).sort();
    const ky = Object.keys(y).sort();
    const c = compare(kx, ky);
    if (c !== 0) return c;
    for (const k of kx) {
      const d = compare(x[k], y[k]);
      if (d !== 0) return d;
    }
  }
  return 0;
}

/** A sort key: a field read off an object may be missing. */
type Key = (Json | undefined)[];

/** Each item with its key; a missing field counts as null, as in compare. */
function keyed<T>(list: T[], key: (item: T) => Key): { item: T; k: Json[] }[] {
  return list.map((item) => ({ item, k: key(item).map((v) => v ?? null) }));
}

/** A stable sort on the key the function gives. */
export function sortBy<T>(list: T[], key: (item: T) => Key): T[] {
  return keyed(list, key)
    .sort((a, b) => compare(a.k, b.k))
    .map((x) => x.item);
}

/** Sorted by the key, the first of each equal run kept. */
export function uniqueBy<T>(list: T[], key: (item: T) => Key): T[] {
  const sorted = keyed(list, key).sort((a, b) => compare(a.k, b.k));
  return sorted.filter((x, i) => {
    const before = sorted[i - 1];
    return before === undefined || compare(before.k, x.k) !== 0;
  }).map((x) => x.item);
}

// ---------------------------------------------------------------- printing

/** A string in quotes: JSON's escapes, and DEL escaped too. */
function quote(s: string): string {
  return JSON.stringify(s).replace(/\x7f/g, '\\u007f');
}

/** Compact JSON: no spaces, no line breaks. Keys stay in the order they were set. */
export function toJson(v: Json | undefined): string {
  if (v === undefined || v === null) return 'null';
  if (v instanceof RawNumber) return v.text;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return quote(v);
  if (Array.isArray(v)) return '[' + v.map(toJson).join(',') + ']';
  return '{' + Object.keys(v).map((k) => quote(k) + ':' + toJson(v[k])).join(',') + '}';
}

/** b's fields over a's. Where both hold an object, the two are merged field by field. */
export function deepMerge(a: Json, b: Json): Json {
  if (!isObject(a) || !isObject(b)) return b;
  const out: Obj = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const mine = own(out, k);
    out[k] = mine !== undefined ? deepMerge(mine, v) : v;
  }
  return out;
}

/** Every line of a JSON-lines file that parses as an object. A broken line is skipped. */
export function jsonLines(lines: Iterable<string>): Obj[] {
  const out: Obj[] = [];
  for (const line of lines) {
    if (line === '') continue;
    const v = parseJson(line);
    if (isObject(v)) out.push(v);
  }
  return out;
}

/** Parses one JSON text; undefined when it is not JSON. A byte order mark before it is skipped. */
export function parseJson(text: string): Json | undefined {
  try {
    // Some Windows tools put a byte order mark first in a file; JSON.parse refuses it.
    return JSON.parse(text.replace(/^\uFEFF/, '')) as Json;
  } catch {
    return undefined;
  }
}

/** A string as it is, anything else as compact JSON. */
export function asText(v: Json | undefined): string {
  return typeof v === 'string' ? v : toJson(v);
}
