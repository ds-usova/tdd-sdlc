// The "**Format:** <n>" line every work file carries under its title.

/** The work-file format number this plugin reads. scripts/README.md, "Formats", lists them. */
const FORMAT = 2;

/**
 * What is wrong with a file's Format line, or null when it names the format this plugin reads.
 * A file with no such line predates format 2; it is reported as such rather than failing on its symptoms.
 * `name` is the file as the message prints it.
 */
export function formatLineProblem(name: string, lines: string[]): string | null {
  const line = lines.find((l) => /^\*\*Format:\*\*[ \t]*[0-9]/.test(l));
  const found = line ? /^\*\*Format:\*\*[ \t]*([0-9]+)/.exec(line)![1] : '';
  if (!found) {
    return `${name}: no **Format:** line - written before format ${FORMAT} (ids were one letter: D3, B7). `
      + `Migrate the ids by hand and add "**Format:** ${FORMAT}" under the title, or archive it as it is`;
  }
  if (found !== String(FORMAT)) return `${name}: **Format:** ${found}, and this plugin reads format ${FORMAT}`;
  return null;
}
