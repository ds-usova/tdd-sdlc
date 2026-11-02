// The oldest Node the scripts run on, and what a call on an older one prints instead of running.
// The bundle is built for this version and typechecked against its types; this is the check at run time.
// main.ts runs it before any script or hook, so it keeps to what an old Node can run.

const NODE_FLOOR = 20;

/** Whether `version`, spelled as `process.versions.node` spells it ("18.19.0"), is older than the floor. */
export function nodeTooOld(version: string): boolean {
  // A version that names no major is let through: the check refuses only what it can read.
  return parseInt(version, 10) < NODE_FLOOR;
}

/** One stderr line and the exit code for a call on a Node older than the floor, or null when this Node will do. */
export function refuseOldNode(argv: readonly string[], version: string): { line: string; code: number } | null {
  if (!nodeTooOld(version)) return null;
  const need = `needs Node.js ${NODE_FLOOR} or later, found ${version}`;
  // A hook decides nothing and never fails the tool call; a script exits as its shim does without node.
  if (argv[0] === 'hook') return { line: `tdd-sdlc: the ${argv[1] ?? ''} hook ${need}, and decided nothing`, code: 0 };
  return { line: `${argv[0] ?? 'sdlc'}.sh ${need}`, code: 127 };
}
