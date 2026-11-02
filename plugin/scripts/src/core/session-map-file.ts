// The session mapping: one file per session under <git dir>/tdd-sdlc/sessions, named after the session id.
// The map-session-to-task hook writes it; the stop hook and the cost report read it.
//
// Five lines: the task, the session transcript, the time of the first framework call, the time of the latest,
// and the machine's UTC offset at the latest.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { linesOf } from './lines.ts';
import { nativePath } from './paths.ts';

interface Mapping {
  task: string;
  transcript: string;
  first: string;
  latest: string;
  offset: string;
}

export function sessionsDir(gitDir: string): string {
  return `${gitDir}/tdd-sdlc/sessions`;
}

/** A session's mapping; null when it has none. A missing line reads as ''. */
export function readMapping(gitDir: string, session: string): Mapping | null {
  let lines: string[];
  try {
    lines = linesOf(readFileSync(nativePath(`${sessionsDir(gitDir)}/${session}`), 'utf8'));
  } catch {
    return null;
  }
  const [task = '', transcript = '', first = '', latest = '', offset = ''] = lines;
  return { task, transcript, first, latest, offset };
}

/** Writes a session's mapping. False when the directory cannot be made; a failed write is left to the next call. */
export function writeMapping(gitDir: string, session: string, m: Mapping): boolean {
  const dir = nativePath(sessionsDir(gitDir));
  try { mkdirSync(dir, { recursive: true }); } catch { return false; }
  try {
    writeFileSync(`${dir}/${session}`, [m.task, m.transcript, m.first, m.latest, m.offset].map((l) => `${l}\n`).join(''));
  } catch { /* the next call writes it */ }
  return true;
}
