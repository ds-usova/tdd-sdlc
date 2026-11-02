// Reading a text as lines; writing a file through a sibling temp file, and saying why when the write fails.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { linesOfFile, writeAtomic, writeLines } from '../../plugin/scripts/src/core/files.ts';
import { clean, cleanLines, linesOf, splitLines, unended } from '../../plugin/scripts/src/core/lines.ts';
import { tempDir } from './support/repo.ts';

test('an atomic write replaces the file and leaves nothing beside it', () => {
  const dir = tempDir();
  writeAtomic(`${dir}/a.md`, 'one\n');
  writeAtomic(`${dir}/a.md`, 'two\n');
  assert.equal(readFileSync(`${dir}/a.md`, 'utf8'), 'two\n');
  assert.deepEqual(readdirSync(dir), ['a.md']);
});

test('an atomic write over a directory throws the reason with its cause and leaves no temp file', () => {
  const dir = tempDir();
  mkdirSync(`${dir}/a.md`);
  assert.throws(() => writeAtomic(`${dir}/a.md`, 'x'),
    (e: unknown) => e instanceof Error && e.message !== '' && e.cause instanceof Error);
  assert.deepEqual(readdirSync(dir), ['a.md']);
});

test('a work file that cannot be written dies naming the file and the reason, and leaves no temp file', () => {
  const dir = tempDir();
  mkdirSync(`${dir}/plan.md`);
  const io = { cwd: dir, repoRoot: dir, out: () => {}, err: () => {} };
  assert.throws(() => writeLines(io, 'plan.md', ['# Plan']), { code: 2, message: /^could not write plan\.md: \S/ });
  assert.deepEqual(readdirSync(dir), ['plan.md']);
});

test('a text splits into its lines, CRLF or LF, without the empty one a final newline leaves', () => {
  assert.deepEqual(linesOf('a\r\nb\n\nc\r\n'), ['a', 'b', '', 'c']);
  assert.deepEqual(linesOf('a\nb'), ['a', 'b']);
  assert.deepEqual(linesOf(''), []);
});

test('a line loses one carriage return at its end, and none in its middle', () => {
  assert.equal(unended('a\r'), 'a');
  assert.equal(unended('a\r\r'), 'a\r');
  assert.equal(unended('a\rb'), 'a\rb');
  assert.equal(unended('\r'), '');
  assert.equal(unended(''), '');
});

test('a text splits on newlines only, keeping its carriage returns and its empty lines but the last', () => {
  assert.deepEqual(splitLines('a\r\n\nb\rc\n'), ['a\r', '', 'b\rc']);
  assert.deepEqual(splitLines('\n'), ['']);
  assert.deepEqual(splitLines(''), []);
});

test('a line is cleaned of a carriage return and of a byte order mark wherever the text puts it', () => {
  const bom = String.fromCharCode(0xFEFF);
  assert.equal(clean(`${bom}a\r`), 'a');
  assert.deepEqual(cleanLines(`${bom}a\r\n${bom}b\r\n`), ['a', 'b']);
  assert.deepEqual(linesOf(`${bom}a\n`), [`${bom}a`]);
});

/** The lines linesOfFile reads from a file holding `text`, `chunk` bytes at a time. */
function fileLines(text: string, chunk: number): string[] {
  const path = `${tempDir()}/t.jsonl`;
  writeFileSync(path, text);
  return [...linesOfFile(path, chunk)];
}

test('a file read by chunks keeps a character whose bytes a chunk border splits', () => {
  for (const chunk of [1, 2, 3, 5]) {
    assert.deepEqual(fileLines('aé€😀z\nb\n', chunk), ['aé€😀z', 'b'], `chunk of ${chunk}`);
  }
});

test('a file read by chunks gives its last line when no newline ends it', () => {
  assert.deepEqual(fileLines('a\nbc', 2), ['a', 'bc']);
});

test('an empty file read by chunks has no line', () => {
  assert.deepEqual(fileLines('', 4), []);
});

test('a CRLF file read by chunks gives its lines without the carriage return, the empty one too', () => {
  for (const chunk of [1, 2, 3]) {
    assert.deepEqual(fileLines('a\r\nbb\r\n\r\nc\r\n', chunk), ['a', 'bb', '', 'c'], `chunk of ${chunk}`);
  }
});

test('a file read by chunks drops the byte order mark before its first line only', () => {
  const bom = String.fromCharCode(0xFEFF);
  assert.deepEqual(fileLines(`${bom}{"a":1}\n${bom}x\n`, 2), ['{"a":1}', `${bom}x`]);
});
