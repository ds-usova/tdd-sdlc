// Reading and writing work files, and a file of any size read line by line.
//
// Paths stay as the user wrote them, with forward slashes, because messages print them back. They are
// resolved against the command's working directory only when a file is opened.

import {
  closeSync, existsSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { Io } from './io.ts';
import { die, reason } from './io.ts';
import { cleanLines, splitLines, unended, unmark } from './lines.ts';
import { asOnDisk, below, isDirAt, isFileAt, nativePath, slashed } from './paths.ts';

/** The path Node opens: a Git Bash spelling made native, a relative one read against the working directory. */
export function resolvePath(io: Io, path: string): string {
  const native = nativePath(path);
  return isAbsolute(native) ? native : join(io.cwd, native);
}

/** The path made absolute and normal, with forward slashes, so it compares with repoRoot. */
export function absolutePath(io: Io, path: string): string {
  return slashed(resolve(io.cwd, nativePath(path)));
}

/** Whether a file sits at the path, read against the command's working directory. */
export function isFile(io: Io, path: string): boolean {
  return isFileAt(resolvePath(io, path));
}

/** Whether a directory sits at the path, read against the command's working directory. */
export function isDir(io: Io, path: string): boolean {
  return isDirAt(resolvePath(io, path));
}

export function exists(io: Io, path: string): boolean {
  return existsSync(resolvePath(io, path));
}

/**
 * A file's lines as written, without their line ends. A carriage return stays on the line: rewriting
 * the file keeps it. Use `clean` before reading what a line says.
 */
export function readRawLines(io: Io, path: string): string[] {
  return splitLines(readFileSync(resolvePath(io, path), 'utf8'));
}

/**
 * A file's lines read `chunkSize` bytes at a time, CRLF or LF, without line ends, nor the byte order mark before
 * the first. A file of any size reads: Node cannot hold a string past about 512 MB, and a transcript can be larger.
 */
export function* linesOfFile(path: string, chunkSize = 1 << 20): Generator<string> {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(chunkSize);
    const decoder = new StringDecoder('utf8');
    let first = true;
    const finish = (line: string): string => {
      const ended = unended(line);
      if (!first) return ended;
      first = false;
      return unmark(ended);
    };
    // A line may span many chunks: its pieces wait here, so no chunk is searched twice.
    let pending: string[] = [];
    for (let n = readSync(fd, buffer, 0, chunkSize, null); n > 0; n = readSync(fd, buffer, 0, chunkSize, null)) {
      const text = decoder.write(buffer.subarray(0, n));
      let start = 0;
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
        pending.push(text.slice(start, end));
        yield finish(pending.join(''));
        pending = [];
        start = end + 1;
      }
      if (start < text.length) pending.push(text.slice(start));
    }
    pending.push(decoder.end());
    const last = pending.join('');
    if (last !== '') yield finish(last);
  } finally {
    closeSync(fd);
  }
}

/** A file's lines, CRLF or LF, without line ends or a byte order mark. */
export function readLines(io: Io, path: string): string[] {
  return cleanLines(readFileSync(resolvePath(io, path), 'utf8'));
}

/**
 * Writes a file at a path Node opens through a sibling temp file, so a failed write never leaves half a file.
 * On failure the temp file is removed and an Error is thrown whose message is the reason and whose cause is
 * the error itself.
 */
export function writeAtomic(target: string, text: string): void {
  const tmp = `${target}.sdlc-tmp.${process.pid}`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, target);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* nothing to remove */ }
    throw new Error(reason(e), { cause: e });
  }
}

/**
 * Rewrites a file through a sibling temp file, so a failed write never leaves half a file. The file keeps
 * its line ending: it is CRLF when its first line ends with a carriage return. A line written without
 * one then gets one too.
 */
export function writeLines(io: Io, path: string, lines: string[]): void {
  const crlf = lines[0]?.endsWith('\r') ?? false;
  const ended = (line: string): string => (crlf && !line.endsWith('\r') ? `${line}\r\n` : `${line}\n`);
  try {
    writeAtomic(resolvePath(io, path), lines.map(ended).join(''));
  } catch (e) {
    die(`could not write ${path}: ${reason(e)}`);
  }
}

/** The path with the repository's top directory taken off, for messages. */
export function fromRoot(io: Io, path: string): string {
  return below(io.repoRoot, path) || path;
}


/** A path inside the repository, relative to its top; "." for the top itself when `top` is allowed. */
export function repoRelative(io: Io, path: string, top: boolean): string {
  const rel = below(io.repoRoot, absolutePath(io, path));
  if (top && rel === '') return '.';
  if (!rel) die(`${path} is outside the repository`);
  return rel;
}

/** The same, spelled as the disk lists it, for a path that is recorded and compared with later ones. */
export function recordedPath(io: Io, path: string): string {
  return asOnDisk(io.repoRoot, repoRelative(io, path, true));
}
