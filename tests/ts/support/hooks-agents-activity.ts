// Helpers for tests/ts/cases/hooks and shims: a path spelled as each Windows shell writes it.

/** A path as Git Bash writes it: C:\x or C:/x becomes /c/x. Unchanged off Windows. */
export function posix(path: string): string {
  return path.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
}

/** A path as `cygpath -m` writes it: /c/x becomes C:/x. */
export function mixed(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/([a-z])\//, (_, d: string) => `${d.toUpperCase()}:/`);
}

/** A path as `cygpath -w` writes it: /c/x becomes C:\x. */
export function windows(path: string): string {
  return mixed(path).replace(/\//g, '\\');
}

export const ON_WINDOWS = process.platform === 'win32';
