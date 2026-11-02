// Words and short strings the formats share: separators, trimming, articles, placeholders, padding and cutting.

/** The middot a step header and a "from:" line separate on. */
export const SEP = '·';
/** The em dash "abandoned —" is written with, and a table cell with no value holds. */
export const DASH = '—';

/** Trims spaces and tabs at both ends. */
export function trim(s: string): string {
  return s.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
}

/** A path as a work file writes it, without its backticks. */
export function bare(path: string): string {
  return trim(path.replace(/`/g, ''));
}

/** "an extract step", "a copy step". */
export function withArticle(word: string): string {
  return (/^[aeiou]/.test(word) ? 'an ' : 'a ') + word;
}

const FILLERS = new Set(['', '-', '--', '—', '–', '...', '…', 'TBD', 'tbd', 'TODO', 'todo', 'N/A', 'n/a']);

/** Empty, or a filler that stands for nothing: a dash, an ellipsis, TBD, TODO or N/A. */
export function isFiller(value: string): boolean {
  return FILLERS.has(value);
}

/**
 * A value the author left unfilled: filler, or a template slot such as "<class>". A step agent does what the
 * line says, so a dash is no instruction.
 */
export function isPlaceholder(value: string): boolean {
  return isFiller(value) || value.startsWith('<');
}

/** Two digits at least: 1 → "01". */
export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** The first n characters, counted by code point: an emoji is one. */
export function firstChars(s: string, n: number): string {
  const chars = Array.from(s);
  return chars.length <= n ? s : chars.slice(0, n).join('');
}
