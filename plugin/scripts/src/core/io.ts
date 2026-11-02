// What a command needs from the outside world: where it runs, and where its output goes.
// Commands never touch process.stdout or process.exit, so a test can run one and read what it printed.

export interface Io {
  /** The directory the command was run from. Relative paths are read against it. */
  cwd: string;
  /** The repository's top directory, or cwd outside a repository. */
  repoRoot: string;
  out(line: string): void;
  err(line: string): void;
}

/** Ends a command with an exit code. The message, if any, goes to stderr. */
export class Exit extends Error {
  readonly code: number;
  constructor(code: number, message = '') {
    super(message);
    this.code = code;
  }
}

/** Stops the command: exit code 2 (bad usage) unless another is given. */
export function die(message: string, code = 2): never {
  throw new Exit(code, message);
}

/** What went wrong, from anything a `catch` caught: an Error's message, or the value itself as text. */
export function reason(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
