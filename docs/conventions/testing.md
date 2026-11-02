# [Conventions](../conventions.md) > Testing Conventions

What each test type targets, and how a test in this repository is written.

## Test Types

- **Unit-test targets:** the readers and checks under `plugin/scripts/src/`, called as functions on lines in memory.
  The stage line, `plugin/hooks/stage-line.ts` and `register.tsx`, through `claude plugin test`.
- **Integration-test targets, against infrastructure:** every script and every hook, run in-process through
  `run()` or `runHook()` against a real git repository built under a temporary directory. The real dependency is
  the file system and `git`; for `cost.sh`, also the network, replaced by a fake fetcher.
- **Integration-test targets, against the framework:** none — the plugin has no framework entry points.
- **System-test entry points:** none yet. A skill's prose is verified by reading; an end-to-end eval of a
  skill on a scratch repository is not in the tree.

## Performance

- Tool: not measured — a measurable scenario gets no step.

## Test Tooling

- Test framework: `node:test` and `node:assert/strict`, for the scripts and hooks. The stage line's `*.test.ts`
  use `claude-code/testing`: the engine's `$`, with the world beneath stubbed by the test's own `on`.
- Container-based dependencies: none.
- HTTP stubbing for outbound calls: a fake fetcher passed to `runCost` in place of `curlFetcher`, as
  `tests/ts/cases/cost.test.ts` does.
- API-level test client: a script is run as `run(['<name>', '<command>', ...], io)` from
  `plugin/scripts/src/main.ts`; a hook as `runHook('<hook>', payload, env)`. A test that is about the shim itself
  spawns `plugin/scripts/<name>/<name>.sh` through `BASH` from `tests/ts/helpers.ts`, never a bare `bash`;
  `tests/ts/cases/shims.test.ts` runs every shim and every `hooks.json` line.
- Inbound-adapter slice testing: none.
- Firing non-HTTP entry points: none.
- Disabling a test: never — a failing test is fixed or deleted.

## Naming Conventions

- Test file naming: `tests/ts/<name>.test.ts` for a reader's unit tests, `tests/ts/cases/<name>.test.ts` for a
  script's or the hooks' runs. A new script gets both, under its own name.
- Test naming: a sentence in lower case stating what holds, so a failure reads as the rule broken — `"a batch
  with an unknown id ticks nothing"`.
- Shared helpers: `tests/ts/helpers.ts` (`fixture`, `sdlc`) and `tests/ts/support/*.ts` (`repo`, `variant`,
  temporary directories). Every file a test reads is a committed fixture or text written in the test itself.

## Testing Style

- Parameterized tests: a `for` loop over command shapes where the same check applies to each, as the mapper
  and commit-hook tests do.
- Assertion style: `assert.equal`, `assert.match`, `assert.deepEqual` on what the script printed, its exit code,
  or the file it wrote.
- Golden files: compared byte for byte with a committed file under `tests/fixtures/<name>/`, with the values that
  carry the run's own date or clock replaced by a placeholder first. `UPDATE_GOLDEN=1 npm test` rewrites them
  after a deliberate change to the output's shape.
- Fixtures:
  - `tests/fixtures/<name>/good/` is the complete correct repository a test runs against;
  - `bad/<what-is-wrong>/` holds only the files that differ from it, at the same paths, one directory per refusal;
  - a further directory holds an overlay of another kind, named for what it does — `hooks/clean/` removes the
    stub marker;
  - inputs that are not a repository sit beside them, named for what they are — `cost/agents/`, `cost/records/`,
    `cost/pages/`;
  - `README.md` beside them says what each directory and variant is for.
  - A test copies `good/` into a temporary directory, overlays a variant, and never writes into the tree.
- Every subcommand a script has is run: the happy path, and every refusal `validate` makes. The exception is
  `cost.sh refresh-pricing`, a release step that rewrites a shipped file.
- A new check is seen failing once: break its rule by hand, run it, restore.
