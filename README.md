<h1 align="center">tdd-sdlc</h1>

<h3 align="center">Test-driven from the first design to the last dependency</h3>

<p align="center">
A Claude Code plugin for the whole development cycle — features, bugs, refactorings, dependency upgrades.<br>
You approve the spec; agents write the tests, then the code, in parallel across your modules.
</p>

<p align="center">
<img src="docs/diagrams/hero.svg" alt="You describe a change; the plugin writes a spec; you approve it; one agent per module implements it red-green-refactor in parallel; the feature lands with its tests" width="860">
</p>

<p align="center">
<a href="#install">Install</a> ·
<a href="#your-first-feature">First feature</a> ·
<a href="#the-whole-lifecycle">Lifecycle</a> ·
<a href="#conventions">Conventions</a> ·
<a href="#permissions">Permissions</a>
</p>

<hr>

## Why

Coding with an LLM is fast until it isn't:

- **Tests get skipped.** The next feature breaks the last one, and nobody notices until production.
- **You review the same change over and over.** Duplicated code, ignored conventions, a rewrite, a re-review.
- **One accepted mistake becomes the reference.** The model copies what is already in the repo, good or bad.
- **Big changes stall.** Frontend and backend in one epic means two sessions, two contexts, and hand-stitching.

tdd-sdlc answers each with the same move: a spec you read before any code exists, and a failing test before
any line that makes it pass.

<hr>

## What you get

<table cellpadding="12" cellspacing="0" border="0">
<tr>
<td valign="top" width="50%">
<b>Spec first, then hands-off</b><br>
<i>The plugin writes a spec, a design and a plan. You approve. It implements to the end, running your build and tests itself at every stage — nothing is taken on an agent's word.</i>
</td>
<td valign="top" width="50%">
<b>Parallel across modules</b><br>
<i>One design for the whole change, one agent per module it touches, running concurrently up to the cap your
conventions set.</i>
</td>
</tr>
<tr>
<td valign="top">
<b>Coverage by construction</b><br>
<i>Red before green for every class. A change without a test cannot land.</i>
</td>
<td valign="top">
<b>Make it your own</b><br>
<i>Build commands, layering, test types, commit policy, which model runs what — all set in conventions files you own. Change a file, and every agent follows.</i>
</td>
</tr>
</table>

Why it is built this way — gates over reports, files over conversation, one agent per module:
[`docs/strategy.md`](docs/strategy.md).

<hr>

## Install

```
/plugin marketplace add ds-usova/tdd-sdlc
/plugin install tdd-sdlc@tdd-sdlc
```

<hr>

## Your first feature

Four commands. Each writes its files and stops; the next one reads them.

1. `/tdd-sdlc:init-conventions` — once per repository. Surveys the tree, writes your conventions, asks only what
   it cannot deduce. Read the result and correct it.
2. `/tdd-sdlc:design-task <what you want>` — writes its files under `docs/<n>-<task>/`, runs an independent
   review agent — the grill — over them, then asks you, in one batch, only the questions the repository could not
   answer, and records your answers.
    - `spec.md`, the page you sign: requirements, acceptance scenarios, your decisions. Its **Design
      Artifacts** section indexes the design files, or says `None.`
    - design artifacts where the change needs them: an API update, a flow, in any language's terms — what is
      stored, exposed and exchanged, with diagrams.
    - `design-log.md`, why: every concern the grill examined with its verdict, every question the repository
      answered, what each decision rested on.
3. `/tdd-sdlc:plan-task docs/<n>-<task>/` — writes one `plan.md` per module: classes, tests, ordered
   steps. A `plan-log.md` beside it holds what the review found and, later, what the run recorded.
4. `/tdd-sdlc:implement-plan docs/<n>-<task>/` — checks every plan is ready and every module's suite is green,
   then runs one pipeline per plan: stabilize (contracts, migrations, stubs — until it compiles), write the
   failing tests, make them pass, refactor. Done means the suite is green and the task directory moved to
   `docs/implemented/`.

<p align="center">
<img src="docs/diagrams/workflow.svg" alt="init-conventions writes the conventions; design-task, plan-task and implement-plan each read them and write the next file" width="596">
</p>

What the files look like: [a spec](plugin/skills/design-task/example-spec.md),
[an API update](plugin/skills/design-task/example-api-update.md), [a flow](plugin/skills/design-task/example-flow.md),
[its log](plugin/skills/design-task/example-design-log.md),
[a plan](plugin/templates/example-plan.md), [its log](plugin/templates/example-plan-log.md).
What happens when the plan runs — levels, gates, waves: [`docs/implement-plan.md`](docs/implement-plan.md).
Which agent spawns which: [`docs/agents.md`](docs/agents.md).

<hr>

## Spec-driven, and then checked

If you have used a spec-driven kit, the stages will look familiar: project rules, a spec with requirements and
acceptance scenarios, open questions, a technical design, a plan. That is the shape any such workflow ends up
with. tdd-sdlc arrived at it from the other end — by asking what an agent needs written down before it can be
trusted with a test suite — and adds what a spec alone cannot give:

| Stage                              | Here                                                                     | What is checked, not just written                                                                                                                             |
|------------------------------------|--------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------|
| project rules                      | `docs/conventions.md` and `<module>/docs/conventions.md`                 | deduced from your tree by `init-conventions`, not written from a template                                                                                     |
| requirements, acceptance scenarios | `spec.md`: `RQ01…`, `AC01…`                                                  | every requirement must be proved by a scenario; `design.sh validate` refuses one that is not                                                                  |
| open questions                     | a `DN` entry in `spec.md` marked `must-decide`                            | answered against the repository first; only what nothing answers reaches you                                                                                  |
| clarification                      | the grill: `grill-design` for APIs and stores, `grill-frontend` for a UI | an independent agent, a fixed list of concerns, a verdict and a why for each                                                                                  |
| technical design, research         | the design artifacts, `design-log.md`                                    | the design says what is stored, exposed and exchanged, readable by any stack; the log says what each verdict and decision rested on — a file where one exists |
| plan, tasks                        | `plan.md` per module, `plan-log.md` beside it                            | every step starts with a failing test, and cites the acceptance scenario (`AC`) it proves; the plan holds only what binds, the log what was found and recorded |

**Evidence-backed assumptions.** A question the repository answered becomes a Findings row in `design-log.md`,
citing the file that answers it. A question no file answers is put to you.

**Scenario-to-test traceability.** Requirement (`RQ`) → acceptance scenario (`AC`) → failing-test step in the plan →
test class. A requirement with no failing test behind it cannot reach the plan.

<hr>

## The whole lifecycle

The name is not a coincidence. Every phase of development gets a skill, and every skill is test-driven.

| Phase        | Command                                        | What it does                                                           | Safety net                                     |
|--------------|------------------------------------------------|------------------------------------------------------------------------|------------------------------------------------|
| Feature      | `design-task` → `plan-task` → `implement-plan` | spec, design, plan; red-green-refactor per class                       | tests fail before code, suite green after      |
| Bug          | `/tdd-sdlc:fix-bug`                            | reproduces with a failing test, diagnoses, fixes; logs failed attempts | the reproducing test turns green               |
| Refactoring  | `/tdd-sdlc:rework`                             | restructures code without changing behaviour; stops for approval       | suite green before and after the rework        |
| Dependencies | `/tdd-sdlc:upgrade-deps`                       | finds outdated and vulnerable libraries, upgrades one step each        | suite green before, kept green after each step |
| Small change | `/tdd-sdlc:small-change`                       | one label, default or position; amends the spec it came from if a promise moves | one new assertion, and the tests that name it  |

Every line writes its files and stops for your approval before it touches code, and every line implements with
one agent per module. `small-change` is the exception on both counts, and says so in its report: it stops only
where a promise moves, spawns at most one agent, and never runs the full suite. A bug
found on the way, a refactoring worth doing later, or a behaviour the change should also have had, becomes an
entry in the backlog — `docs/backlog.md`, your tracker, or nowhere if you turn it off — the input for the next
`fix-bug`, `rework` or `design-task` run.

<hr>

## Conventions

Everything the plugin does in your repository, it does because a conventions file says so.

- `init-conventions` writes them from what your tree already does. You edit them like any other document.
- Two tiers: `docs/conventions.md` for the repository, `<module>/docs/conventions.md` per module.
- Per module, one file per concern: what it is built from, where code goes, how tests are named and
  typed, code idioms, the exact build commands, what runs after a change, how agents commit and parallelize.
- A *module* is whatever has its own build and test command. The plugin never guesses; it asks.
- **They outlive the plugin.** Conventions describe your project, not tdd-sdlc. Drop the plugin and they still
  brief any model or any newcomer.

Which facts the agents read, who reads each, and what happens when one is absent:
[`templates/conventions/contract.md`](plugin/templates/conventions/contract.md). The layout `init-conventions` writes:
[`templates/conventions/`](plugin/templates/conventions/README.md).

<hr>

## Requirements

- `bash` and `git` on `PATH`. On Windows that is Git Bash.
- `node` 20 or later, for the plugin's scripts and its hooks. With no `node`, or an older one, a script says so
  and the skill reads the file by hand. The hooks then decide nothing:
  - One hook checks a step agent's assignment and names its work file in the prompt
  - One refuses a commit message that names a framework ID (`GU05`, `DN03`, `RL11`, …)
  - One refuses to archive a task while a stub it stabilized is still unimplemented
  - Two record what a run costs ([`docs/cost-recording.md`](docs/cost-recording.md))
  - One allows the plugin's own scripts when **Run the plugin's scripts without asking** is on
- Conventions files. Without them `design-task` and `plan-task` stop and ask for `init-conventions`.

## Configuration

| Setting                                                      | Default | Claude Code | Copilot CLI                  |
|--------------------------------------------------------------|---------|-------------|------------------------------|
| **Show the running stage** (`showStage`)                     | on      | `/config`   | no stage line                |
| **Run the plugin's scripts without asking** (`allowScripts`) | off     | `/config`   | `~/.copilot/tdd-sdlc.json`   |

Copilot CLI has no plugin options, so there the plugin reads your own `tdd-sdlc.json` in `$COPILOT_HOME`
(`~/.copilot` by default). It holds for you in every project. Claude Code ignores the file:

```json
{ "allowScripts": true }
```

On Copilot, `init-conventions` ends by explaining the setting and offers to create the file.

## Stage line

While framework agents run, the band above the prompt shows each plan's stage and how many of its items are done:

```
module-a 🔴  red · unit ×2 · integration · 50% │ module-b 🟢  green · system · 80%
```

The stages:

- `🧱 stabilization` — contracts, schema, stubs and shared test setup land before any test is written.
- `🔴 red` — failing tests are written for one class or entry point.
- `🟢 green` — production code is written until those tests pass.
- `🔵 refactor` — the finished diff is cleaned up with its tests green.
- `🐞 fix` — a bug's fix file is applied.
- `🔧 rework` — a rework's steps file is applied.
- `⬆️ upgrade` — dependencies are bumped and migrated.
- `🔍 grill` — a spec and its design are checked against the code for gaps.
- `🔎 review` — a plan is checked against the code.
- `🧪 verify` — the plan's orchestrator runs no step: it checks a wave or prepares the next.

`red` and `green` add the test level, `unit`, `integration` or `system`; `×N` counts agents running at once.
Three plans are shown in full; the rest are counted as `+N`. Turn it off with **Show the running stage**
([Configuration](#configuration)). It needs a Claude Code that loads function hooks.

## Permissions

- The agents need to run your build and tests and to read your code. Grant that, and `implement-plan` runs
  unattended.
- The plugin's scripts prompt on each call until allowed. Turn on **Run the plugin's scripts without asking**
  ([Configuration](#configuration)), and the plugin allows its own scripts and nothing else. It allows only a
  single command run inside the project. It never allows `design.sh approve`, a `wontfix` or
  `cost.sh refresh-pricing`. Or, on Claude Code, add an allow rule per script to your `.claude/settings.json`, in
  the shape [`scripts/plan/README.md`](plugin/scripts/plan/README.md), Portability, gives.
- A refused script never stops a run; the skill falls back to reading the file.
- The plugin commits only where your conventions say so. Silent means no commits.

<hr>

## Layout

| Directory         | Holds                                                     |
|-------------------|-----------------------------------------------------------|
| `skills/<name>/`  | `SKILL.md` and the references only that skill reads       |
| `agents/`         | every sub-agent a skill spawns; none is for direct use    |
| `scripts/<name>/` | one file format's script, a shim, and its README          |
| `scripts/src/`    | the scripts' and hooks' code, built into `scripts/dist/`  |
| `templates/`      | files more than one skill reads; `conventions/` templates |
| `hooks/`          | the hook wiring and the stage line's hooks module         |
| `docs/`           | diagrams and reference pages                              |

Working on the plugin itself: [`docs/developing.md`](docs/developing.md).
