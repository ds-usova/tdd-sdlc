// Fenced blocks: the one rule every reader uses to tell an example from content.
//
// A fence opens on a line whose first text, after any spaces and tabs, is three or more backticks or tildes.
// Anything may follow the opener. It closes only on a line of the same character at the opening length or longer,
// as in Markdown, with nothing after it. Every line in between is the block's, a marker-looking line included.

import { trim } from './text.ts';

/** The marker a fence line starts with after its indent - "```", "~~~~" - and what follows it. Null for other lines. */
export function fenceMarker(text: string): { run: string; rest: string } | null {
  const m = /^[ \t]*(`{3,}|~{3,})/.exec(text);
  const run = m?.[1];
  if (!m || run === undefined) return null;
  return { run, rest: trim(text.slice(m[0].length)) };
}

export type FenceLine ='open' | 'close' | 'inside';

/** Tracks the fenced block a reader is in, line by line. One instance per file read. */
export class Fences {
  private open: { char: string; len: number; line: number } | null = null;

  /** What the line is to the fences; null when it is outside every block. */
  read(text: string, n: number): FenceLine | null {
    const marker = fenceMarker(text);
    if (!this.open) {
      if (!marker) return null;
      this.open = { char: marker.run.charAt(0), len: marker.run.length, line: n };
      return 'open';
    }
    const { char, len } = this.open;
    if (marker && marker.run.charAt(0) === char && marker.run.length >= len && marker.rest === '') {
      this.open = null;
      return 'close';
    }
    return 'inside';
  }

  /** Advances past the line, as `read` does; true when it is inside a fence or is one of its two marker lines. */
  consume(text: string, n: number): boolean {
    return this.read(text, n) !== null;
  }

  /** The line the block still open was opened on; null when none is. Everything below it went unread. */
  get unclosedAt(): number | null {
    return this.open?.line ?? null;
  }
}
