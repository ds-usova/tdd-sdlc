// Every agent file's frontmatter has to load on both hosts. A single-quoted YAML value ends at its first lone
// quote, so an apostrophe written once in a description breaks the agent's frontmatter.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../helpers.ts';

const AGENTS = join(ROOT, 'plugin', 'agents');

/** What is wrong with a file's frontmatter, or '' when nothing is. */
function frontmatterProblem(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  if (lines[0] !== '---') return 'no frontmatter';
  for (const line of lines.slice(1)) {
    if (line === '---') break;
    const m = /^[a-z-]+: '(.*)$/.exec(line);
    if (!m) continue;
    const value = m[1] as string;
    if (!value.endsWith("'")) return 'an unclosed quote';
    if (value.slice(0, -1).replaceAll("''", '').includes("'")) return 'a lone quote inside a single-quoted value';
  }
  return '';
}

const FILES = readdirSync(AGENTS).filter((f) => f.endsWith('.md')).sort();

test('there are agent files to check', () => {
  assert.notEqual(FILES.length, 0);
});

for (const file of FILES) {
  const name = file.slice(0, -'.md'.length);
  test(`the ${name} agent's frontmatter is well formed`, () => {
    assert.equal(frontmatterProblem(readFileSync(join(AGENTS, file), 'utf8')), '');
  });
}
