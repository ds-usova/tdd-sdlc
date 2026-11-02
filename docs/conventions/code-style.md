# [Conventions](../conventions.md) > Code Style

How scripts and shipped prose are written, and what a cleanup pass may touch.

## Scripts and Hooks

- Code: TypeScript under `plugin/scripts/src/`, strict, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, the
  ES2022 library without the DOM's, Node's standard library only. A `.sh` is a shim that runs
  `scripts/dist/sdlc.mjs` with its name.
- Node floor: 20. Three things hold it. `@types/node` is pinned to 20, so `tsc` fails on a newer API. The bundle
  is built with `target: 'node20'`. `src/core/node-floor.ts` refuses an older Node at run time, before any script
  or hook runs. Raising it moves all three, and the shims' message.
- Shared reading lives in `src/core/`: the checklist reader, files, the format line. A format adds config and its
  own checks, never a second reader.
- Locating things: the plugin by the shim's own directory; the repository by `git rev-parse --show-toplevel`,
  falling back to the working directory. Nothing is derived from where the script was installed.
- Windows: a path read from a hook's input, a mapping file or the command line has its backslashes turned to
  slashes before it is used. Only a path is: a note or a reason stays as typed. A line read from a transcript or a
  file is stripped of `\r`.
- Exit codes: 0 done; 1 nothing matched, `validate` found problems, or a gate found something open; 2 a usage error; 3
  a check could not run: `rework.sh moved`, or a test-class lookup outside a git repository; 70 an internal error,
  with one stderr line naming the script, the command and the error; 127 when `node` is missing, from the shim, or
  older than 20, from `sdlc.mjs`. A `die` prints to stderr and exits 2 unless given another code. `validate` reports every problem it finds, naming file and line, before
  it exits.
- Hooks: exit 0 silently when `node` is absent, or when the command is not the hook's business. On a `node` older
  than 20 a hook exits 0, decides nothing and says so in one stderr line naming the hook. On an unexpected
  error a hook exits 0 and decides nothing. It says why in one stderr line naming the hook. An error in a part it
  can do without is a warning: one stderr line naming the hook and what it left out, and the hook goes on. A refusal
  is one JSON line with `permissionDecision: "deny"` and a reason that says what to do instead.
- Comments: a header comment says what the file is for; a comment inside says why a branch exists, never what
  the line does. A doc comment says what the name cannot: the contract, the edge, the reason. A declaration whose
  name says it all has none.
- Null handling: an absent field reads as empty; a script never prints a bare `null` or `undefined`.
- Logging: none. A script prints its result to stdout and its complaint to stderr.
- Stub marker: `stub-intent:`.

## Shipped Prose

Skills, agents and templates are instructions, written by the rules in
`.claude/skills/editing-the-framework/SKILL.md`: what to write, what not to, how, and the checklist before a
change is reported. Lines wrap at 120 characters there and in every prose file of this repository.

## Reference Pages

`docs/*.md` and each script's `README.md` are for a person: labelled lists, one-line bullets, a table where a
rule has conditions and outcomes, and a link wherever a fact already has a home.

## Refactoring Conventions

- Priorities: a rule stated twice, in two files or a file and a prompt; a sentence that explains where it
  should instruct; two formats doing the same thing in their own code instead of `core/`.
- Extraction targets: a rule more than one skill reads goes to `plugin/templates/`; code more than one script
  needs goes to `plugin/scripts/src/core/`.
- Shared helpers that may be extended: `plugin/scripts/src/core/`, `tests/ts/helpers.ts`, `tests/ts/support/`.
- Leave-alone list: `plugin/scripts/cost/pricing.json` (refreshed as [Build](build.md), Dependencies, says;
  never edited);
  `docs/diagrams/*.svg` (rendered, never edited); the `**Format:**` number a file carries and the id prefixes in
  `plugin/scripts/README.md`, which move only with a format change.
- Thresholds: a rule found in two places is consolidated at once; code two formats repeat moves to `core/` when
  either is already being changed.
