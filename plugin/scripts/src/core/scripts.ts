// The plugin's scripts by name. Each is scripts/<name>/<name>.sh, a shim that runs sdlc.mjs with that name.

export const SCRIPTS = ['plan', 'design', 'rework', 'fix', 'upgrade', 'findings', 'cost'] as const;

export type Script = (typeof SCRIPTS)[number];

export function isScript(name: string): name is Script {
  return (SCRIPTS as readonly string[]).includes(name);
}
