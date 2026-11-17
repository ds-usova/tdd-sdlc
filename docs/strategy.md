# Why the framework has this shape

[`README.md`](../README.md) says what the plugin does. This file records why its boundaries and strict rules
exist.

## Contents

- [Framework versus project](#framework-versus-project)
- [Files are the contract between steps](#files-are-the-contract-between-steps)
- [Gates, not reports](#gates-not-reports)
- [A design for the person, a plan for the model](#a-design-for-the-person-a-plan-for-the-model)
- [Agent boundaries](#agent-boundaries)
- [Proportionality](#proportionality)
- [Where the plugin stops](#where-the-plugin-stops)
- [IDs](#ids)
- [Why strict rules exist](#why-strict-rules-exist)

---

## Framework versus project

### The split

**Framework:** skills define the workflow and the checks.

**Project:** conventions provide build commands, test mapping, diagram language, agent models and commit policy.

`init-conventions` writes those values from the repository's existing practice. Repository-wide facts live in
`docs/conventions.md`. Module facts live in `<module>/docs/conventions.md`.

### One fact, one home

A copied rule can drift without either copy looking wrong. A skill therefore names the fact it needs and follows
the conventions index to its owner. It does not paraphrase the value into its prompt.

[`contract.md`](../plugin/templates/conventions/contract.md) lists each required fact, its readers and its absent
value.

### Defaults

Most missing facts have a framework default. Examples include PlantUML with C4, the session's model and generic
layer names.

Two facts have no safe default:

- build commands;
- the test-type mapping.

A run stops when either is missing. A few facts are the team's call rather than the framework's, so a missing
one is asked once and the answer is offered for the conventions. It continues on the documented default for every
other absent fact.

- **Every report proposes what the conventions should say next**
  - **Rule:** agents report each decision they inferred from neighbouring code and each convention that did not
    hold. `report.md`'s **Conventions** section turns those, general Open Question answers, and costly commands
    into proposed lines. It edits no conventions file.
  - **Why:** a blocking gap is asked mid-run, but its answer stayed in one work file and was asked again. A
    non-blocking gap was filled by guessing and left no trace.
  - **Trade-off:** one more report line per agent, and a section the person has to read.

---

## Files are the contract between steps

### The handoff

Each step writes its artifact and stops. The next step reads the artifact instead of the conversation.

- A feature uses `spec.md`, optional design artifacts, `design-log.md`, `plan.md` and `plan-log.md`.
- A rework uses `rework.md`, a `steps.md` per module, and a log beside each.
- An upgrade uses `upgrade.md`, a `steps.md` per module, and a log beside each.
- A bug fix uses `bug.md`, then `fix.md`, each with its log.

An answer given in chat counts only after it is written into the owning file. A fresh session must be able to
continue from the files alone.

### Mechanical completion

A cold session exposes missing information. If it cannot plan from the task's indexed inputs or implement from a
plan, those files are underspecified.

Each artifact therefore has a deterministic completion check, such as `design.sh settled` or
`plan.sh validate`. The next step gates on that result.

---

## Gates, not reports

**Rule:** real command output decides whether the next stage starts.

A gate may prove that:

- the suite is green;
- the new tests fail;
- no test was lost;
- no plan item remains open.

The agent accountable for the stage runs its gate. A sub-agent's report never passes it. A failed gate never
advances.

This separation lets a cheaper model execute a bounded step without being trusted to certify the stage.

---

## A design for the person, a plan for the model

### Two readers

**Spec:** tells a person what changes and links only the extra design views this task needs.

**Design artifacts:** show a flow, contract, stored shape or algorithm that prose cannot communicate clearly.
They are optional and named after their question rather than a framework-defined type.

**Plan:** tells a model how to build the approved change. It names classes, signatures and test scenarios.

The settled spec and its linked artifacts form the handoff between them.

### Evidence and implementation details

A repository fact that answers a design question is evidence in `design-log.md`. A class or file that changes is
a plan fact. Research files leave no record unless they support a decision.

This keeps design views technology-neutral and gives each fact one home. It also avoids a mandatory second
narrative that repeats a long specification.

### Architecture diagrams

Plan diagrams are an approval surface. Each shows one placement decision and only the dependencies needed to
judge it. Routine implementation targets stay in the step map.

Plan review checks all targets against the repository and its conventions. A person gets several small choices
instead of one exhaustive graph to skip.

### Other workflows

Rework, bug-fixing and upgrades combine planning and execution in one skill. Each writes its steps, stops for
approval and then applies them. A blocked step amends the steps without a second approval: steps are for the
model, and only a question the user owns goes back to them.

Their starting safety net is a green suite. A bug fix also owes a test that fails on the symptom before the fix.
Bug fixes and upgrades preserve every failed attempt, so a stopped run leaves a useful record.

---

## Agent boundaries

### One module, one pipeline

A module has one build, one test suite and one set of conventions. Examples include a backend service, a web app
or a shared library.

A task has one spec, optional views and one plan per module. A contract shared by several modules gets
`shared/plan.md`. That plan lands first and alone.

### Three levels

Each level coordinates only the level below it:

1. The task coordinates module pipelines.
2. A module pipeline coordinates bounded step agents.
3. A step agent implements only its assignment.

A step never needs another plan. A pipeline never needs another module's internal work. Only the task level
decides that the whole task is complete.

---

## Proportionality

### Choosing the workflow

Ceremony that costs more than a change will be bypassed. That creates recorded changes and unrecorded changes,
which is the drift the framework exists to prevent.

Three things make a change a feature rather than a small change:

- more than one new assertion proves it;
- it touches a second module;
- it moves a contract - a schema, an API, a boundary - because its dependants pay the cost.

The chosen skill decides the consequences, including spec amendments, test feasibility and which tests run. It
writes those decisions into the task artifacts.

---

## Where the plugin stops

### Finished work

`implement-plan` ends the feature workflow. It runs the repository's configured follow-up work and moves the task
directory to `docs/implemented/`.

`review/report.md` records what was done, measured and left. It links the findings and the cost report described
in [`cost-recording.md`](cost-recording.md).

Documentation, release notes and other long-lived artifacts follow the repository's own conventions.

### Unfinished work

Unfinished work gets one entry in the backlog. This includes a discovered bug, deferred refactoring or
behaviour outside the approved design.

The backlog outlives an archived task and feeds a later `fix-bug`, `rework` or `design-task` run. A task directory
still under `docs/` is itself the record of an unfinished run.

- **A self-contained entry**
  - **Rule:** an entry carries its own text. Its origin file is a link, not the owner.
  - **Why:** a user may delete an archived task or never keep it. A pointer would then lead nowhere.
- **The place is a convention**
  - **Rule:** the backlog is `docs/backlog.md`, a tracker, or off.
  - **Why:** a team with a tracker should not keep a second list. A team without one should not be made to.
- **Removed on close, numbered by a counter**
  - **Rule:** a closed entry leaves `docs/backlog.md` unless the conventions keep it. A `Last ids` line numbers the
    next entry. Silent conventions are asked once, and the answer is offered for the conventions.
  - **Why:** the file should hold only open work. The run's report and git keep what closed. Without the counter,
    removing the highest id would hand it out again.
- **A performance entry closes by its own run**
  - **Rule:** only the run started from it reruns the test and closes it.
  - **Why:** closing on any run that happened to measure it taxed every close with a scan of all open entries.

### Reopening an archive

`small-change` may restore a task from `docs/implemented/`, amend its spec and archive it at the same path.
Existing backlog links keep resolving.

The third such amendment becomes a feature and stops the small-change run.

---

## IDs

### Identity

Every ID uses two capital letters and at least two digits. Each kind owns one prefix, and no pair is reused across
files. An ID such as `DN03` is therefore unambiguous without its file path.

Numbers are assigned once. A withdrawn entry keeps its number.

### Where IDs may appear

An ID does not appear in a commit message, test name, class, source file or comment. Those artifacts outlive the
task directory, so the reference would stop resolving when the task is archived.

The exception is a disabled test's reason. It names the step that owes the repair and disappears when the step
lands.

| Prefix | Names | Lives in | Scope |
|---|---|---|---|
| `RQ` `AC` `DN` | requirement, acceptance scenario, decision | `spec.md` | task |
| `DF` | design finding | `design-log.md` | task |
| `ST` `RU` `RI` `RS` `GU` `GI` `GS` `PM` `PI` | plan steps | `plan.md` | plan |
| `OQ` | open question | any steps-carrying file | file |
| `RF` | review finding | `plan-log.md` | plan |
| `RL` `AT` `CV` | run-log entry, attempt, caveat | every log | log |
| `FS` `FR` `FG` | fix steps: stabilize, red, green | `fix.md` | file |
| `WK` | rework step | `rework.md`, `steps.md` | file |
| `UP` | upgrade step | `upgrade.md`, `steps.md` | file |
| `RX` `DX` `PX` | refactoring, deferred work, performance | `review/findings.md` | task |
| `BB` `BR` `BT` `BP` | backlog bug, refactoring, deferred change, performance | `docs/backlog.md` | repository |

The commit-message hook refuses exactly these prefixes. Ordinary prose that only resembles an ID remains valid.

File format numbers and their changes live in
[`scripts/README.md`](../plugin/scripts/README.md), **Formats**.

---

## Why strict rules exist

### Trust and evidence

- **Independent review**
  - **Rule:** an author never reviews its own file.
  - **Why:** the writing session remembers reasoning that the artifact may not contain. A separate agent judges
    only what was written.
  - **Prevents:** an author silently applying or downgrading an objection to its own work.

- **Immutable reproduction**
  - **Rule:** a green step never edits the reproduction test.
  - **Why:** changing both the fix and its proof proves nothing. A required test change invalidates the
    reproduction and its diagnosis.

- **Task-level conclusions**
  - **Rule:** only the task level promotes a `hypothesis:` or measures coverage.
  - **Why:** a partial tree cannot answer either question. Every step first exists at task level.

- **Reused RED evidence**
  - **Rule:** RED exit reuses the focused results that allowed each step to be ticked.
  - **Why:** RED agents only change assigned test classes. A full-suite rerun would reproduce evidence already
    preserved by the plan.

- **Evidence-backed refactor findings**
  - **Rule:** a refactor agent reports a suspected bug only with a constructed failing case. It answers every
    priority, including those it did not reach.
  - **Why:** an omitted priority looks identical to a priority that found nothing.
  - **Observed failures:** a false overflow finding required a separate proof to dismiss. A duplicated policy
    survived two passes because unanswered priorities looked complete.

### Concurrency and ownership

- **Serial system green**
  - **Rule:** system-green steps run one agent at a time.
  - **Why:** a system step can write across the production stack. Different entry points often share a use case
    or outbound adapter.
  - **Prevents:** two agents editing the same production path while each appears to own one test class.

- **Serial shared stabilization**
  - **Rule:** shared stabilization stays serial. Isolated module stabilization may run in waves.
  - **Why:** a shared plan owns a cross-module seam and its compilation fallout. A module plan can expose
    smaller, disjoint write sets.
  - **Check:** compile after each module wave. Run the stabilization exit after all stabilization work.
  - **Fallback:** uncertain or overlapping fallout returns to one sequential owner.

- **Whole-wave launch**
  - **Rule:** start every agent in a wave at once, in the wave shape the host file gives. In Claude Code that is
    every `Agent` call in one message.
  - **Why:** separate blocking `Agent` calls may serialize the work. This happened in a real four-bundle wave.

- **Project-defined bundle affinity**
  - **Rule:** the framework owns compatibility boundaries. Project conventions group compatible items.
  - **Framework boundaries:** agent type, stage, dependency readiness and disjoint ownership.
  - **Project choices:** feature, component, source grouping or one compatible set.
  - **Chains:** a step may share a bundle with the step it waits on. A wave per link cost a verification run each.
  - **Measurement:** plan-brief limits bound known input. Peak context shows later growth from code and tools.

- **Task-owned readiness and archival**
  - **Rule:** readiness and archival belong above a pipeline.
  - **Why:** a sibling pipeline may still be writing. A pipeline cannot promise an untouched tree after another
    one has started.

### Deterministic safeguards

- **Stage line from existing records**
  - **Rule:** the stage line takes each agent's work file from its `Work file:` header and the percent from that
    file's ticks.
  - **Why:** both already exist for other guardrails. A second progress record could drift from the file.
  - **Where:** the band above the prompt. The terminal draws a plugin's status line as a warning, `⚠` and the
    plugin's name first.
  - **Trade-off:** it rides the early-access function-hook API, which moves between releases.

- **One stub marker**
  - **Rule:** every unfinished stub uses one marker. Its intent comment names the work, not a plan-step ID.
  - **Why:** `plan.sh stubs`, `plan.sh tick` and the archive hook all find unfinished work by that marker.
  - **Prevents:** an uncalled method remaining stubbed while the suite passes.

- **"Class" is used in every stack**
  - **Rule:** the prompts say "class" and "test class" even where the stack has none. `step-formats.md` says
    what each means there.
  - **Why:** the prompts need one word for the code a step works on. Renaming it would change every file and
    the plan format.
  - **Prevents:** an agent in a Go or functions-only project reading "class" and deciding a rule is not for it.

- **Recoverable script refusal**
  - **Rule:** a refused or absent plugin script never stops a run.
  - **Why:** the operator may decline plugin scripts on their machine, or `node` may be absent.
  - **Fallback:** continue by hand, record the lost guardrail once and do not retry the declined call.

- **Opt-in script allowance**
  - **Rule:** `allowScripts`, off by default, lets a hook allow the plugin's own scripts as a single command.
  - **Why:** a plugin cannot ship allow rules. A user rule names the install path, which differs per machine and,
    under `plugins/cache/`, per version. A `bin/` directory would remove the path, but claude.ai refuses to install
    a plugin that has one.
  - **Trade-off:** off by default, since allowing commands is the operator's call.
  - **Copilot CLI:** it has no plugin options, so the user's own `tdd-sdlc.json` in `$COPILOT_HOME` turns it on.
    The file sits outside every project. Neither a cloned repository nor an agent writing in the project can turn
    it on. Where the host has the option, the option alone decides.
  - **Offered, not asked:** `init-conventions` explains the setting at hand-over and touches the user's file only on
    a yes. A plugin that reads the home directory the first time it runs looks like snooping; a user refused it.

- **Scripts run through git on Windows**
  - **Rule:** hooks, and on Copilot CLI the skills' script calls, run `git -c alias.<name>='!bash' <name> <path>`.
  - **Why:** Copilot runs commands from PowerShell, where `bash` is often WSL's and cannot open a Windows path.
    Git for Windows runs its own bash from either shell.
  - **Trade-off:** the alias runs from the repository's top level, so the allow hook refuses it when the project
    is a folder inside a larger repository.

- **One TypeScript reader behind every script**
  - **Rule:** the scripts and hooks are TypeScript on Node, one shared reader for every work file, a config per
    format. Each `.sh` is a shim; `scripts/dist/sdlc.mjs` is the committed build.
  - **Why:** one reader means a rule fixed once holds for every format. Tests call functions in one process.
  - **Committed build:** an installed plugin gets no build step. `tools/build.mjs --check` fails a stale build.
  - **Trade-off:** `node` 20 is a requirement.

### Proportional cost

- **Plan review split by who can answer**
  - **Rule:** `review-plan` spawns `review-plan-facts` on the executing model for every claim the code settles.
    The reviewer keeps decisions, architecture and coverage completeness, and reads the returned fact sheet.
  - **Why:** in real runs most of the findings were code facts: missing methods, wrong test types, covered
    scenarios. Reading the code for them on the deciding model cost $14–16 a run.
  - **Trade-off:** the two agents run in sequence, and both read the plan.

- **A rework runs its whole suite twice: baseline and close**
  - **Rule:** a step runs its own classes. Shared test infrastructure adds the classes that use it. A build
    setting adds a full compile. The refactor round starts without its own baseline run.
  - **Why:** in reworks 208 and 209 almost every step edited a fixture or a build setting, so every step ran the
    whole suite.
  - **Trade-off:** a break outside the named classes surfaces at the close. Per-step commits make it a bisect.
  - **Escape:** a step whose reach cannot be named carries `checkpoint:`, and the suite runs after it.

- **A plan runs its whole suite twice: baseline and whole-plan guardrail**
  - **Rule:** a stage's exit runs at most the tests its own change can reach.
  - **Why:** a run spends most of the time on whole-suite runs between stages. Each repeated the baseline
    for every test the stage could not reach.
  - **Trade-off:** a break outside the tests a stage names surfaces at the whole-plan guardrail, after later
    stages have run.
  - **Fallback:** with no snapshot the plan's own file lists pick the tests.
  - **Escape:** when the whole-plan guardrail is red, the suite runs a third time, after the failing classes
    are fixed. Red again blocks the plan.
  - **Seam:** the shared plan runs no suite. A module only it touched is run once, when the task finishes.

- **A blocked step ends the pipeline before the refactor**
  - **Rule:** steps that do not depend on it finish. The refactor and the whole-plan guardrail wait for the
    person's decision.
  - **Why:** a plan with a blocked step cannot close. Its refactor would run twice, and its full run is red.
  - **Trade-off:** the finished part stays unrefactored until the blocker is settled.

- **A rework step runs on the model its kind needs**
  - **Rule:** `rework-module` spawns an agent per step, on the tier its kind has in that agent's table. The
    mechanical kinds run on the cheapest model. A `model:` line overrides the kind.
  - **Why:** one agent applying a large rework kept the executing model and a growing context for every
    mechanical edit.
  - **Trade-off:** a spawn per step. A cheap model that fails costs a re-delegation before escalation.

- **A move into a new class is a copy, then a switch**
  - **Rule:** a `stabilize` step stubs the class, in a wave with the other stubs. Red agents write its cover against the
    stub. A `rework-move` agent copies the source lines in, in a wave with the other copies. One `switch` at a time
    makes the old class delegate.
  - **Why:** the old class keeps running until its switch, so the risk sits in one small step `frozen:` proves.
    Copies touch disjoint new files, so they run in parallel. Tests written after a move are shaped by the body.
  - **Not a green agent:** green writes logic to pass tests. A move must carry the body unrewritten.
  - **Check:** `rework.sh moved` finds every source line at the Baseline commit. Each cover test fails against
    the stub and passes after the copy. That pair replaces mutation, so a copy is never mutated.
  - **Bundled:** stubs and copies bundle as test steps do, copies from one source file first. Each is small,
    and an agent's fixed reading costs more than it. Five stubs were five agents in a row.
  - **Trade-off:** two kinds where one `extract` was. `extract` stays for a move into a class that exists.
  - **Across modules:** a step needs only `shared/steps.md`. Module agents run at once and never read each
    other's files, so a split across modules is two reworks.

- **A step agent reads its own steps**
  - **Rule:** an orchestrator puts the step IDs on a `Steps:` line and names the work file. The agent reads the
    steps with the script's `show`. The `Agent` hook derives the assignment from that line and the work file, and
    denies a spawn it cannot derive. The stop hook joins the assignment to the agent's ID.
  - **Why:** a pasted step passed through the orchestrator twice: read into its context, then written out again
    as output, the dearest tokens.
  - **Trade-off:** one more script call in each agent.

- **Focused small changes**
  - **Rule:** a small change runs focused tests and commits alone.
  - **Why:** attaching a long suite to a two-minute change makes the workflow too expensive to use.
  - **Trade-off:** a distant regression appears as a red baseline in the next run.
