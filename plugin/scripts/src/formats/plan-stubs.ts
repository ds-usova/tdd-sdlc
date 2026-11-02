// The plan log's Stubs section: the marker an unimplemented stub's intent comment starts with, and the files
// stabilization stubbed. The marker travels in the file, so a check months later reads the token the run used.

import type { Io } from '../core/io.ts';
import { die } from '../core/io.ts';
import { exists, fromRoot, isFile, readLines, readRawLines, repoRelative, writeLines } from '../core/files.ts';
import { clean } from '../core/lines.ts';
import { baseName } from '../core/paths.ts';
import { sectionLines, sectionRange } from '../core/sections.ts';

const STUBS = '## Stubs';
const DEFAULT_MARKER = 'stub-intent:';

/** The marker the Stubs section records; empty when it records none. */
function stubMarker(logLines: string[]): string {
  for (const l of sectionLines(logLines, STUBS) ?? []) {
    const marker = /^Marker: `(.*)`[ \t\v\f]*$/.exec(l)?.[1];
    if (marker !== undefined) return marker;
  }
  return '';
}

/** The files the Stubs section records, relative to the repository root. */
function stubFiles(logLines: string[]): string[] {
  return (sectionLines(logLines, STUBS) ?? []).flatMap((l) => /^- `([^`]*)`/.exec(l)?.[1] ?? []);
}

/** "file:line:text" for each line of a recorded file still carrying the marker; with a class, only its file. */
export function stubsLeft(io: Io, logLines: string[], target = ''): string[] {
  const marker = stubMarker(logLines);
  if (marker === '') return [];
  const left: string[] = [];
  for (const f of stubFiles(logLines)) {
    const name = baseName(f);
    if (f === '' || (target && name !== target && !name.startsWith(target + '.'))) continue;
    const path = `${io.repoRoot}/${f}`;
    if (!isFile(io, path)) continue;
    readLines(io, path).forEach((line, i) => {
      if (line.includes(marker)) left.push(`${f}:${i + 1}:${line}`);
    });
  }
  return left;
}

/**
 * `stub`: records the files stabilization stubbed in the log. The first call writes the section with the marker;
 * later calls append. No path records that it stubbed nothing, as an empty section.
 */
export function recordStubs(io: Io, log: string, paths: string[], marker: string): number {
  const rels = paths.map((f) => {
    if (!exists(io, f)) die(`no such file: ${f}`);
    return repoRelative(io, f, false);
  });
  const raw = readRawLines(io, log);
  const lines = () => raw.map(clean);
  const recorded = sectionRange(lines(), STUBS);
  if (!recorded) {
    raw.push('', STUBS, '', `Marker: \`${marker || DEFAULT_MARKER}\``, '');
  } else if (marker && marker !== stubMarker(lines())) {
    // A run that used one token is checked with that token.
    die(`the Stubs section already records marker \`${stubMarker(lines())}\`; --marker cannot change it`);
  }
  let end = sectionRange(lines(), STUBS)![1];
  const said: string[] = [];
  for (const rel of rels) {
    if (stubFiles(lines()).includes(rel)) {
      said.push(`already recorded: ${rel}`);
      continue;
    }
    raw.splice(++end, 0, `- \`${rel}\``);
    said.push(`recorded: ${rel}`);
  }
  if (!recorded || said.some((s) => s.startsWith('recorded: '))) writeLines(io, log, raw);
  for (const s of said) io.out(s);
  return 0;
}

/** `stubs`: every recorded file still carrying the marker. Exit 1 while any does. */
export function checkStubs(io: Io, log: string): number {
  if (!isFile(io, log)) die(`no plan log at ${fromRoot(io, log)}`, 1);
  const lines = readLines(io, log);
  if (!sectionRange(lines, STUBS)) {
    io.out(`${fromRoot(io, log)}: no Stubs section - nothing recorded to check`);
    return 0;
  }
  const left = stubsLeft(io, lines);
  if (left.length) {
    io.out(`stub marker \`${stubMarker(lines)}\` still present:`);
    for (const l of left) io.out(`  ${l}`);
    return 1;
  }
  io.out(`no stub marker remains in the ${stubFiles(lines).filter((f) => f !== '').length} recorded file(s)`);
  return 0;
}
