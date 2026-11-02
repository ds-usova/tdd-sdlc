# [Conventions](../conventions.md) > Build

The exact commands that check the plugin and run its tests. Every command runs from the repository root, in
Git Bash on Windows or any POSIX shell elsewhere. `npm install` once fetches the build tools.

## Commands

- Compile / type-check: `npm run typecheck`; `npm run build` writes `plugin/scripts/dist/sdlc.mjs`, which is
  committed. `claude plugin validate plugin` checks the plugin's manifest, structure and hooks module.
- Run a single test class: `node --test tests/ts/cases/<name>.test.ts`, or `tests/ts/<name>.test.ts`.
- Run the full test suite: `npm run check` (typecheck, build, every test), then `claude plugin test plugin` for
  the mods stage line.
- Run the architecture-enforcement check: none — the dependency rule is reviewed by hand.
- Format: none — no formatter is configured.
- Contract codegen: n/a.
- Coverage guardrail: none.
- Before a commit: nothing. `docs/developing.md`, Releasing, is the list that runs before a tag.

## Reading a Run

`node --test` prints one line per test, `✔` or `✖`, then `ℹ pass` and `ℹ fail` counts, and exits non-zero on a
failure. A failed test shows the assertion's expected and actual values under `failing tests:`. A stale build
fails `the committed build matches the source`: run `npm run build`.

## Module Facts

- The scripts' code is `plugin/scripts/src/`; a test imports it directly, so no build is needed to test it.
- `node` 24 runs the `.ts` tests as they are; the shipped build targets `node` 18.

## Dependencies

- Manifest: `package.json`, development tools only: `esbuild`, `typescript`, `@types/node`. The plugin ships
  no library; what it needs at run time is listed in `README.md`, Requirements.
- Lock file: `package-lock.json`.
- Outdated versions: `npm outdated`.
- Vulnerabilities: none — no scanner, nothing to scan.
- Routine upgrades: n/a.
- Pinned on purpose: `plugin/scripts/cost/pricing.json`, the offline rates table. It is data, refreshed by
  `bash plugin/scripts/cost/cost.sh refresh-pricing` before a release, and committed when it changed.
- Custom flow: none.

## Docker / Local Runtime

Nothing. The tools on `PATH` in [Orientation](orientation.md), Tech Stack, are the whole environment.
