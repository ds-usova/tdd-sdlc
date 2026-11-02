// A text's lines: splitting it, and taking off the carriage return a CRLF checkout leaves and the byte order
// mark some Windows editors put first in a file.

/** A text's lines as written, without their newlines. The one empty line a final newline leaves is dropped. */
export function splitLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** A line without the carriage return a CRLF line end leaves on it. */
export function unended(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/** A line without the byte order mark some Windows editors put first in a file. */
export function unmark(line: string): string {
  return line.startsWith('\uFEFF') ? line.slice(1) : line;
}

/**
 * A text's lines, CRLF or LF, without their line ends. The one empty line a final newline leaves is dropped
 * before the carriage returns are, so a text ending "\n\r" keeps its last line.
 */
export function linesOf(text: string): string[] {
  return splitLines(text).map(unended);
}

/**
 * A line without the carriage return a CRLF checkout leaves on it, nor the byte order mark. The raw line keeps
 * both, so rewriting the file keeps them.
 */
export function clean(line: string): string {
  return unended(unmark(line));
}

/** A file's text as lines, CRLF or LF, without line ends or a byte order mark. */
export function cleanLines(text: string): string[] {
  return linesOf(text).map(unmark);
}
