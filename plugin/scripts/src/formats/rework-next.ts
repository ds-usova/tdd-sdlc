// The next command: which open steps of a rework steps file can be spawned now, and as what. A stub, a tests
// step and a copy run in a wave with the others of their kind whose "needs:" are ticked; every other step runs
// alone. A "needs:" naming another file is shared/steps.md's, which runs before any module, so it counts as met.
//
// Stubs and copies only touch the new classes they fill, so they join from anywhere in the file. A tests step may
// lean on an earlier step's work without a "needs:", so a tests wave stops at the next ready step of another kind.
// No two steps of one wave share a path: the later one waits for the next wave.

import type { Session } from '../core/checklist-cli.ts';
import type { Step } from '../core/checklist.ts';
import { localRefs } from '../core/checklist.ts';
import { readLines } from '../core/files.ts';
import { die } from '../core/io.ts';
import { bare } from '../core/text.ts';

type Wave = 'stubs' | 'tests' | 'copies' | 'alone';

const ID = /WK[0-9]+/g;

function needs(step: Step): string[] {
  return step.fields.filter((f) => f.name === 'needs').flatMap((f) => localRefs(f.value, ID));
}

/** Every path the step's "files:" and "test-files:" name. */
function paths(step: Step): string[] {
  return step.fields.filter((f) => f.name === 'files' || f.name === 'test-files')
    .flatMap((f) => [f.value, ...f.items]).filter((v) => v !== '').map(bare);
}

/** A stub is a stabilize step some copy needs. */
function waveOf(step: Step, stubs: Set<string>): Wave {
  if (step.kind === 'stabilize' && stubs.has(step.id)) return 'stubs';
  if (step.kind === 'tests') return 'tests';
  if (step.kind === 'copy') return 'copies';
  return 'alone';
}

/** The wave the first ready step starts, and each step of its kind held back for sharing a path. */
function waveFrom(ready: Step[], stubs: Set<string>): { wave: Wave; spawn: Step[]; held: string[] } {
  const [first] = ready;
  if (first === undefined) return { wave: 'alone', spawn: [], held: [] };
  const wave = waveOf(first, stubs);
  if (wave === 'alone') return { wave, spawn: [first], held: [] };

  const spawn: Step[] = [];
  const held: string[] = [];
  const owner = new Map<string, string>();
  for (const st of ready) {
    if (waveOf(st, stubs) !== wave) {
      if (wave === 'tests') break;
      continue;
    }
    const shared = paths(st).find((p) => owner.has(p));
    if (shared !== undefined) {
      held.push(`  (next wave) ${st.id} shares ${shared} with ${owner.get(shared)}`);
      continue;
    }
    for (const p of paths(st)) owner.set(p, st.id);
    spawn.push(st);
  }
  return { wave, spawn, held };
}

export function next(s: Session, args: string[]): number {
  if (args.length) die(`next takes no IDs: ${args.join(' ')}`);

  const { steps, byId } = s.parsed();
  const stubs = new Set(steps.filter((st) => st.kind === 'copy').flatMap(needs));
  const open = steps.filter((st) => !st.ticked && !st.abandoned);
  if (open.length === 0) {
    s.io.out('every step is ticked or abandoned');
    return 0;
  }

  const blockers = (st: Step) => needs(st).filter((id) => !byId.get(id)?.ticked);
  const ready = open.filter((st) => blockers(st).length === 0);
  const lines = readLines(s.io, s.file);
  const header = (st: Step) => (lines[st.start - 1] ?? '').replace(/^- \[[ xX]\] /, '');

  if (ready.length === 0) {
    s.io.out('nothing eligible - every open step waits on another');
  } else {
    const { wave, spawn, held } = waveFrom(ready, stubs);
    s.io.out(`wave: ${wave}`);
    for (const st of spawn) s.io.out(header(st));
    for (const line of held) s.io.out(line);
  }
  for (const st of open) {
    const on = blockers(st);
    if (on.length === 0) continue;
    const named = on.map((id) => (byId.get(id)?.abandoned ? `${id} (abandoned)` : id));
    s.io.out(`  (waiting) ${st.id} after ${named.join(', ')}`);
  }
  return 0;
}
