// The fence rule every reader shares: core/fences.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Fences } from '../../plugin/scripts/src/core/fences.ts';

/** What each line is to the fences, in order. */
function kinds(lines: string[]): (string | null)[] {
  const fences = new Fences();
  return lines.map((line, i) => fences.read(line, i + 1));
}

test('an indented opener with an info string opens; a bare closer of the same marker closes', () => {
  assert.deepEqual(kinds(['  ~~~ts', 'x', '~~~', 'y']), ['open', 'inside', 'close', null]);
});

test('a closer of the other character, a shorter length or with text after it stays inside', () => {
  assert.deepEqual(kinds(['````', '~~~~', '```', '```` x', '````']),
    ['open', 'inside', 'inside', 'inside', 'close']);
});

test('a fence left open names the line it opened on', () => {
  const fences = new Fences();
  ['a', '```', 'b'].forEach((line, i) => fences.read(line, i + 1));
  assert.equal(fences.unclosedAt, 2);
});

test('a longer closer of the same character closes', () => {
  assert.deepEqual(kinds(['```', 'x', '````', 'y']), ['open', 'inside', 'close', null]);
});

test('a shorter closer of the same character stays inside', () => {
  assert.deepEqual(kinds(['````', '```', '````']), ['open', 'inside', 'close']);
});

test('a four-backtick block holds a three-backtick line and its info string', () => {
  assert.deepEqual(kinds(['````md', '```ts', 'x', '```', '````']), ['open', 'inside', 'inside', 'inside', 'close']);
});

test('a longer closer of the other character stays inside', () => {
  assert.deepEqual(kinds(['```', '~~~~', '~~~~~', '```']), ['open', 'inside', 'inside', 'close']);
});

test('a longer marker with text after it stays inside', () => {
  assert.deepEqual(kinds(['```', '```` x', '`````ts', '```']), ['open', 'inside', 'inside', 'close']);
});

test('a longer closer followed by spaces and tabs closes', () => {
  assert.deepEqual(kinds(['~~~', '~~~~ \t', 'y']), ['open', 'close', null]);
});
