// A Markdown file's "## " sections, found in its lines.

/**
 * First and last line index of the section the heading starts, up to the next "## " heading. Null when absent.
 * A line repeating the heading before the next one restarts the section.
 */
export function sectionRange(lines: string[], heading: string): [number, number] | null {
  let start = -1;
  for (const [i, line] of lines.entries()) {
    if (line.startsWith(heading)) start = i;
    else if (start >= 0 && line.startsWith('## ')) return [start, i - 1];
  }
  return start >= 0 ? [start, lines.length - 1] : null;
}

/** The lines of the section the heading starts, heading included; null when absent. */
export function sectionLines(lines: string[], heading: string): string[] | null {
  const range = sectionRange(lines, heading);
  return range ? lines.slice(range[0], range[1] + 1) : null;
}
