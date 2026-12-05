# The Plan Reader

`plan.sh` reads and updates a plan's checklist by item ID — what is done, what is next, what one step
says, and marking a step done or blocked.

## Why it exists

A plan runs to several hundred lines and thirty-odd checklist items, and during a run two operations happen constantly:
tick a box, and read one step. Both used to be text surgery. Ticking meant matching a bullet that often wraps
across lines, so it broke whenever an item's wording changed — which it does, whenever a decision mid-run edits
the plan. Reading one step meant reading the whole file, or grepping for line numbers and guessing where the step
ended.

An ID makes an item addressable, and this reads and writes them. It stores nothing of its own: the plan file stays
the single source of truth, and the dependency graph is parsed out of the `after:` fields each time it is needed
rather than kept in a second file that could drift.

## Where it lives

It ships **with the skills that use it**, at `scripts/plan/` under the plugin root — `${CLAUDE_PLUGIN_ROOT}` once
installed, `.claude/` in a plain checkout. `plan.sh` is a shim: it runs `scripts/dist/sdlc.mjs`, found relative to it.
The code is `scripts/src/formats/plan.ts`, with `plan-parse.ts`, `plan-checks.ts`, `plan-shape.ts`,
`plan-tree-checks.ts`, `plan-report.ts`, `plan-task.ts`, `plan-acceptance.ts`, `plan-tests.ts`, `plan-stubs.ts`,
`plan-suite.ts`, `plan-snapshot.ts` and `plan-log-entries.ts` beside it, on the shared code in `scripts/src/core/`;
`npm run build` turns it into `sdlc.mjs`, and `npm run check` tests it.

The **plan** is found the other way round, from `git rev-parse --show-toplevel` (falling back to the working
directory). Once installed, this script runs from a cache directory outside any checkout, so nothing about the
project can be derived from where the script is.

## Usage

Run it with bash, from anywhere inside the project:

```
<plugin>/scripts/plan/plan.sh status
<plugin>/scripts/plan/plan.sh next
<plugin>/scripts/plan/plan.sh tick GU07
<plugin>/scripts/plan/plan.sh tick ST01 ST02 ST03
```

`show` and `tick` take a whole stage's worth of IDs in one call, so neither needs a loop around it. `tick`
resolves every ID before it writes any, and a name nothing defines ticks none of them.

| Command             | Effect                                                                                                          |
|---------------------|-----------------------------------------------------------------------------------------------------------------|
| `status`            | Done/total per group, and the IDs still open.                                                                   |
| `next [--all]`      | Items that can start now, longest chain first, then `(chain)` items. `--all` also lists what is waiting.        |
| `show <ID>...`      | One item: its header and everything indented under it. Several print in order, blank-line separated.            |
| `tests`             | The test classes of every ticked red step and their files. See [Tests](#tests).                                 |
| `tick <ID>...`      | Mark the items done; one already ticked is reported as `already ticked: <ID>` and left as it is.                |
| `block <ID> <note>` | Leave the item open; record the note as the next `RL` entry of the plan log's **Run Log**. One note, so quote it. |
| `validate`          | See [What `validate` checks](#what-validate-checks).                                                            |
| `stub [<path>...]`  | Record files stabilization stubbed in the log's **Stubs** section; `--marker` sets the token on first use.      |
| `stubs`             | Recorded files still carrying the marker, `file:line` each; exit 1 while any does. See [Stubs](#stubs).        |
| `suite record …`    | Append a full suite run to the log's **Suite Runs**: stage, figures, verdict, tree hash. See [Suite runs](#suite-runs). |
| `suite check`       | Rehash each path list's last entry; exit 0 with the figures when all are unchanged, exit 1 when a tree moved.  |
| `snapshot take …`   | Record the tree under the paths under a name, kept by a ref. See [Snapshots](#snapshots).                       |
| `snapshot changed …`| Every file that differs from the named snapshot; `--patch` prints the difference. Exit 1 when none answers.     |
| `snapshot drop`     | Remove the refs of every snapshot the log names.                                                                |
| `task [<path>]`     | Every plan the task holds, its done/total, and whether all are finished. Exit 0 means nothing is open.          |
| `acceptance <dir>`  | Every scenario the task's spec numbers, and the test that covers it. See [Acceptance](#acceptance).            |

Exit codes: **0** done, **1** no such item, `validate` found problems, `task` found something open, `suite check`
found a tree moved, or no snapshot answers `snapshot take` or `snapshot changed`, **2** bad usage, **3**
`acceptance` could not look for a test class outside a git repository, **70** an internal error. `--help` or `-h`
as the first argument prints the usage.

**The plan is named as a bare path, on any subcommand**, and it comes last:

```
<plugin>/scripts/plan/plan.sh show GU07 docs/1-add-widget/plan.md
<plugin>/scripts/plan/plan.sh tick GU07 GU08 docs/1-add-widget/plan.md
```

`--file <plan>` does the same thing and is accepted anywhere the bare path is. Neither is required: without one,
the single plan in flight under `docs/` is used — a task owns a directory holding the spec, its artifacts and
log, and one plan per module, `plan.md` for a single-module task and `<module>/plan.md` for each module of a
multi-module one. An archived plan under `docs/implemented/` has to be named explicitly.

**Every plan has a `plan-log.md` beside it**, holding its **Review Findings**, its **Run Log** and, where a
script was refused or absent, its **Caveats** ([`scripts/README.md`](../README.md), **The log keeps the
record**); `--log` names another, and takes one file, never a directory. `validate` reads both, and `block`
writes to the log. The plan stays what a step agent reads; the log is what happened to it.

A multi-module task therefore has several plans in flight, and every command names the one it addresses. IDs
restart per plan, so `GU07` can exist in two of them and is only meaningful with its plan's path.

### What `task` answers

Every other command reads one plan. `task` and `acceptance` read the directory that holds them, which is the
only place a question about the whole task can be answered.

```
<plugin>/scripts/plan/plan.sh task docs/18-add-widget
```

```
docs/18-add-widget
  module-a/plan.md                    47/47   complete
  shared/plan.md                       6/6    complete
  module-b/plan.md                    19/23   4 open
1 of 3 plans still open
```

**The argument is the task directory**, or nothing when only one task is in flight.

A plan path works too, and one caller needs it: a run given a single plan knows its own file and not the
directory above it. Working that directory out means knowing whether the plan sits one level under `docs/` or
two, which is the arithmetic this command exists to take over. So it walks up to the level directly under
`docs/` itself, and all three spellings reach the same answer.

A plan with no IDs at all counts as open, whether it is empty or predates the item format. Neither is a plan
anything should be concluded from.

### Item IDs

An item is `- [ ] <ID> · <text>`, the ID being a letter prefix and a number — `ST01`, `RU07`, `GI02`. The prefixes
and the numbering rule belong to the plan format, defined by the `plan-task` skill this ships with.

A run-log entry is `- **RL<nn> (<ID>):** <what happened>`, numbered from 1 in the order it was written and never
renumbered; `block` writes one with an empty `- Resolved:` line beneath it, and whoever settles the blocker fills
that line. An entry recording a fact nobody has to act on — a test that passed red for a reason, a boundary a
step widened — carries no `Resolved:` line; whoever writes one creates the `## Run Log` heading after
**Review Findings** where it is absent, as `block` does. The heading is exactly `## Run Log`. `block`'s note may
contain anything, a slash or `.md` included; the plan path, when given, comes after it.

### Stubs

A stub written by stabilization carries an intent comment that starts with one fixed token — the **stub
marker**, `stub-intent:` unless the module's code-style conventions name another. The green step that
implements the method removes it. A marker that survives every green step is a method nobody implemented, and
the suite cannot see it because nothing calls a method no scenario covered.

```
<plugin>/scripts/plan/plan.sh stub module-a/src/main/java/.../WidgetService.java --marker 'stub-intent:'
<plugin>/scripts/plan/plan.sh stubs
```

`stub` writes the log's `## Stubs` section on first use — `Marker: \`<token>\`` then one `- \`<path>\`` per
file, relative to the repository root — and appends on later calls; a path already recorded is reported and
left. The marker cannot be changed once written: a run that used one token is checked with that token.

`stubs` greps every recorded file for the marker and exits 1 while any line carries it. Only recorded files are
read, so the token appearing elsewhere in the module is nobody's problem. With no section recorded it says so
and exits 0.

**`tick` refuses a green item** (`GU`, `GI`, `GS`) whose target class — the first backticked name on the item's
header — matches the basename of a recorded file still carrying the marker. The whole batch is refused, as a
batch with an unknown ID is. Implement the stub and tick again; removing the marker to get a tick through is
the defect the check exists to catch.

The same check runs as a **hook** when a task directory is moved into `docs/implemented/`
(`scripts/hooks/deny-archive-with-stubs.sh`): it calls `stubs` on every plan log the directory holds and denies
the move while any reports a marker. A hook fires whether or not the run remembered to check.

### Suite runs

A full suite run is a measurement of one tree. Recording it with the tree's hash lets a later guardrail reuse
the figures when nothing moved, and forces a rerun when something did.

```
<plugin>/scripts/plan/plan.sh suite record --stage baseline --total 412 --skipped 3 --verdict green module-a
<plugin>/scripts/plan/plan.sh suite check
```

`record` appends one line to the log's `## Suite Runs`: the stage name, the tree id, the total and skipped
counts, the verdict, and the paths hashed. Each count is a whole number; anything else is a usage error. The
hash is `git write-tree` over a throwaway index holding the paths given, so no commit is made, no ref moves, the
real index is untouched and ignored files stay out. Name the module's paths, never the repository: a sibling
pipeline writing into its own module must not move this module's hash. The repository is found from the paths,
never from the working directory, so a module that is a repository of its own hashes inside it.

**The plan log's own directory is never hashed**, wherever it sits under the paths. The run ticks the plan and
writes the log there. A hash that took them in would read as moved by the very entry that records it. A project
whose module path is `.` would otherwise never read as unchanged.

**A path that cannot be recorded is refused**, as a usage error, and nothing is written:

- a path git ignores. Its tree is empty and stays empty, so it would read as unchanged for ever;
- a path holding a comma. The entry lists its paths with commas between them.

An ignored file under a path that is recorded is left out, and stops nothing.

`check` rehashes paths the log names. **Each list of paths is one measurement, and its last entry stands for
it.** A shared plan records one run per module on one log. Reading the last line alone would answer for the last
module only.

**A later entry stands for every earlier one it shares a path with**, however its list is ordered or spelled:
`src test` after `test src`, or `.` after `src`. The baseline and the later run are recorded by different callers,
and an earlier list left standing would read as moved for ever.

- One list: it prints `unchanged since <stage>: total <n>, skipped <n>, <verdict>` and exits 0, and the guardrail
  reads the figures instead of running. Moved: `moved since <stage> - run the suite`, exit 1, and the guardrail
  runs the suite and records it.
- Several lists: one such line per list, in the order of their last entries, each ending ` · paths: <list>`.
  Exit 0 only when every list is unchanged.

An entry that does not read is named with its line, exit 1, and no figures. It is passed over once every path
list has a later entry: until then it may be the newest run of one of them.

### Snapshots

A check that asks "what did this stage change" needs a starting point. A commit is the wrong one: the person's
own uncommitted edits would read as the stage's work, and a run that never commits has none. A snapshot is the
tree under a module's paths at a named moment.

```
<plugin>/scripts/plan/plan.sh snapshot take start module-a
<plugin>/scripts/plan/plan.sh snapshot changed start module-a
<plugin>/scripts/plan/plan.sh snapshot changed start module-a/src/main --patch
<plugin>/scripts/plan/plan.sh snapshot drop
```

`take` appends one line per repository to the log's `## Snapshots`: the name, the tree id, the paths. The tree is
hashed as a suite run's is: the plan log's directory is left out, and an ignored path or one holding a comma is
refused. A ref `refs/tdd-sdlc/<plan directory>-<8 hex>/<tree id>` then points at it, so `git gc` never prunes it.
The plan directory is spelled from the repository's top in lower-case letters, digits and dashes. The eight hex
digits are a hash of where it is, so two directories whose names differ only in other characters keep apart. The
ref is no branch and no commit: `git log --all` and `git push` show nothing. A name already taken in the same
repository is kept as it is, so a resumed run keeps its starting point. One whose tree git no longer holds, after
a `drop`, answers nothing: it is taken again in its entry. A path in no repository is left out with a line on
stderr; exit 1 when no path is in one.

`changed` hashes the same paths again and prints every file that differs, one per line: `added`, `modified`,
`deleted`, or `renamed <old> -> <new>`. Untracked files count; ignored files do not. A path narrows the answer;
no path means everything the snapshot holds. `--patch` prints the difference itself. Exit 1 when no snapshot of
that name answers: none was taken, none holds the path, or its tree is gone. A snapshot path deleted since
reads as its files deleted.

**A rename is one change whichever side is asked for.** Narrowed to the old path or the new one, the file is
printed as `renamed`, and `--patch` compares the two files. Git given one path alone prints the new file as
added, every line a `+`, and a test the rename dropped would not show.

**A path inside a repository nested below a snapshot path is not that snapshot's to answer.** A snapshot of `.`
asked for `module-a/src`, where `module-a` is a repository of its own, does not answer. Take `module-a` itself.

`drop` removes the refs. The lines stay as the run's history. A task that is abandoned and never dropped leaves
its refs behind: `git for-each-ref refs/tdd-sdlc` lists them and `git update-ref -d` removes one.

### Tests

A check that runs "the plan's test classes" needs their list. Collecting it by hand means reading every red
step.

```
<plugin>/scripts/plan/plan.sh tests
<plugin>/scripts/plan/plan.sh tests --section system
```

```
RU01   CreateWidgetUseCaseTest   module-a/src/test/.../CreateWidgetUseCaseTest.java
RU03   WidgetUtilsTest   module-a/src/test/.../WidgetUtilsTest.java
RU03   GadgetMapperTest   module-a/src/test/.../GadgetMapperTest.java
RS01   WidgetSystemTest   module-a/src/test/.../WidgetSystemTest.java
  (open) RI02
```

One line per test class of a ticked red step: the ID, the class, the file. The step's own class comes first. It
and its file are found as `acceptance` finds them. A class with no file reads `(not in the tree)`, and a step
naming no class `(names no test class)`.

**A step's `update:` bullets add the other classes it changed.** A bullet names a test method, not a class: the
method right after `update:`. Each file that holds it as a whole word, other than the step's own, is one more
line under the same ID. The class is the file's name without its extension. A method no file holds adds nothing.
A method the bullet names after the dash is part of the outcome, often production code, and is not looked for.

An open red step is listed as `(open)` and its classes left out: its tests are not expected to pass. Outside a
git repository no file is named, and no `update:` class is listed: only a file tells which class holds a method.
`--section` narrows it as it narrows `next`; `--group` is refused.

### Acceptance

The plan's traceability ends at the step line: a red step names the scenarios it covers and the test class that
covers them. `acceptance` follows it one link further, into the tree, for every scenario the task's `spec.md`
numbers.

```
<plugin>/scripts/plan/plan.sh acceptance docs/18-add-widget
```

```
docs/18-add-widget · spec.md: 5 scenarios

| ID   | Verdict | Evidence |
|------|---------|----------|
| AC01 | covered | RU01 `CreateWidgetUseCaseTest` (module-a/src/test/.../CreateWidgetUseCaseTest.java) |
| AC02 | absent  | RI01 `WidgetRepositoryAdapterTest` not in the tree |
| AC03 | open    | RS01 open |
| AC04 | held    | AC04 is a measurement; the conventions say performance is not measured |
| AC05 | missing | no step names it and no coverage note holds it |

not every scenario is covered or held - see above
```

The argument is the task directory, a plan in it, or nothing when one task is in flight, as for `task`.

One row per scenario. The steps are the `RU`, `RI`, `RS` and `PM` items of every plan in the task whose header
carries `scenarios:`. The class is the name after `test:`, or the first backticked name where the header has no
`test:`. When that value includes a path, the file is the first git sees whose path ends with it, with
or without an extension. A bare class uses the first matching basename. A package-qualified class is also looked
for by its simple name: `com.acme.FooTest` is `FooTest`. Where no file is named so, the first source file whose
text names the simple name is used, which is how a pytest class or a Go test function is found. Ignored files and
`docs/` are not searched. Only a ticked step's class is looked for. Outside a git repository there is no list to
search, so it says so and exits 3.

**A repository nested in this one is searched too**: a module that is a repository of its own, as a directory git
does not track, one it ignores, or a submodule with or without a `.gitmodules`. Git lists such a directory and
never looks inside, so every class in it would read as not in the tree. Its files are named from the outer top,
and its own ignored files and `docs/` are left out. A linked worktree of this repository is not searched: it
holds the same classes a second time. A folder that is no repository but holds repositories is not searched.

| Verdict   | Meaning                                                                                  |
|-----------|------------------------------------------------------------------------------------------|
| `covered` | every step naming it is ticked, and every such step's class is in the tree               |
| `held`    | no step names it; a coverage-note sentence names it as held or as a measurement             |
| `open`    | a step naming it is not ticked                                                           |
| `absent`  | a ticked step naming it has no `test:` class, or its class is not in the tree            |
| `missing` | no step and no coverage note names it                                                    |

A step or a coverage note naming a scenario the spec does not carry is reported on a line of its own.

Exit 0 when every scenario is `covered` or `held` and no step or note names an unknown scenario. Any other report
exits 1. It is a report, not a gate: what the calling skill does with a scenario nothing covers is its own rule.

What it cannot check: whether the class ran, and whether the test in it asserts what the scenario's `Then:`
says. The first is the plan log's **Suite Runs**; the second is a reading, and stays with a person.

### What `validate` checks

| Check                                                                                              | Catches                                                      |
|----------------------------------------------------------------------------------------------------|--------------------------------------------------------------|
| Duplicate IDs, items with no ID                                                                    | an item nothing can address                                  |
| `after:` naming an ID nothing defines, dependency cycles                                           | a schedule that never becomes eligible                       |
| `after:` reaching into a group the plan lists later                                                | a stage waiting on work a later stage owns                   |
| A `given:` / `when:` / `then:` / `threshold:` whose value is empty, `-`, `--`, `—`, `–`, `...`, `…`, `TBD`, `TODO` or `N/A` | a scenario a step agent cannot implement                     |
| A `PM` item outside a `Performance` section, or without `covers:`; a writing one without a `threshold:` or a `scenarios:`; a `rerun` carrying a `threshold:` | a measurement with no figure or no spec scenario behind it   |
| A `Performance` section that is not the first of `Post-Implementation Steps`, or a non-`PM` item in it | a measurement scheduled before the feature exists            |
| A `##` section the plan does not have, one missing or out of order; no `**Affected Modules:**` or `**Spec:**` line | a plan missing the part a reader or a later stage looks for |
| A `**Spec:**` link to no file, or a spec with a `must-decide` decision (`design.sh settled`) | a plan written against an open decision |
| An `AC` the spec numbers under `## Acceptance Scenarios` that no step and no coverage note of the task's plans names, as **Acceptance** reads them; a step or a coverage note of this plan naming an `AC` the spec lacks | a scenario nothing will test, or one the spec never asked for |
| A step-map group or a Stabilization, Red or Green section that is unknown or out of order; an item under another type's section | a step run at the wrong stage or by the wrong agent type |
| A red step with no green step of the same target and test class, or the reverse | a test nobody makes pass, or code nobody tests first |
| A green step's `after:` naming a non-green item | a green step waiting on work its stage does not schedule |
| A red step with no `covers:`; a `covers:` that is not backticked entries; a `mocks:` that is neither `none` nor backticked names | a step agent handed a description instead of a target |
| An `update:` bullet on an **open** item naming a method found nowhere                              | a plan written against remembered code                       |
| No `plan-log.md` beside the plan                                                                   | a plan nothing reviewed and no run can record against        |
| A `Review Findings` or `Run Log` section, an `RF` or `RL` entry, or a `Blockers` heading in the plan | the old shape — the log owns those now                       |
| An `RL` entry outside the log's `Run Log`                                                            | a record `block` cannot number after                         |
| An `RL` entry naming no item, or an item the plan does not define                                    | a record nothing can be resumed from                         |
| A finding with no `Resolution:`, or an unrecognized one                                            | a review that skipped the mechanical/decision classification |
| A `mechanical` finding whose `Action:` is empty and that is not `Escalated:`                       | a fix the orchestrator was meant to apply and did not        |
| An `RL` entry numbered below the entry above it                                                      | a record inserted where it did not happen                    |
| A `Suite Runs` entry not in the shape `suite record` writes, a count that is no whole number, or a verdict other than `green` or `red` | figures `suite check` would hand a guardrail as read |
| A fenced block that never closes, in either file                                                   | an example whose own fence swallowed the rest of the file    |

The `update:` check greps the tree once per method named, excluding `build/`, `.git/`, `.gradle/`,
`node_modules/`, `target/`, `out/` — and every `plan.md` and `plan-log.md`, this plan above all: the plan names the method
itself, so a search including it would confirm each name against the text under test. A method a plan creates and
then updates in the same run is the one false positive; say `update:` only of a test that exists, which is what
the format means by it.

**A ticked item is skipped.** Its `update:` bullets describe work that already happened, and a bullet saying to
rename or drop a method is exactly why that method is no longer in the tree — so checking it reports the step's
success as a defect. Validating after a red phase used to raise one such report per rename.

**The scenario check reads the whole task.** The task's plans are every `plan.md` beside the task's `spec.md` and
one level down, `shared/plan.md` included, and the plan validated, wherever it sits. A scenario one plan leaves to
another passes once that plan names it, so a plan validated before its siblings exist reports the scenarios they
will take. A spec with no `## Acceptance Scenarios` section is not checked.

What it cannot check: whether a **class** a step names exists, since a plan names the classes it is about to
create; and whether a step's claim about a file is *true*, only that its scenarios are filled in. Those stay the
`review-plan` pass's job.

### What `next` schedules

`next` answers with the items whose `after:` dependencies are all ticked, in the **earliest group that still has
open work** — groups run in the order the plan lists them, so a post-implementation step with no dependencies is
not eligible while the green phase is open.

They come back ranked by the longest chain of still-open work that leads out of each one. Under a parallelism cap
that ranking is the scheduling order: the deepest chain, not the cap, is what sets how long the phase takes, so
starting a leaf ahead of the head of a deep chain costs a whole wave.

After them come the `(chain)` lines: `  (chain) GU04   after GU03  <header>`. Such an item waits only on listed
items of its own section, so the one agent that takes those may take it too, in that order. An item that waits on
another section is never one: another agent type implements it.

**Scope it when the run covers only part of the plan.** Unscoped, `next` moves to the following group as soon as
the current one is fully ticked — right for a whole-plan run, wrong for one confined to a phase, which would start
receiving the next phase's work instead of learning it had finished:

```
plan.sh next --group red
plan.sh next --group green --section unit --section integration
```

`--group` and `--section` match any part of the heading, case-insensitively, and `--section` may be repeated. An
ambiguous `--group` lists the candidates instead of guessing. When everything in scope is ticked, the answer is
`every item in scope is ticked` — the completion signal for that stage.

The section filter also matters inside a single group: system-test items commonly carry no `after:` edges, because
they depend on everything and plans express that by ordering rather than by listing every ID. Nothing in the graph
holds them back, so a green-phase query that does not name its sections offers them in the first wave.

### Portability

It runs on macOS, Linux and Windows. What that costs:

- **`bash`, `node` (20 or later) and `git`** — nothing else. `sdlc.mjs` uses Node's standard library only.
  Without `node`, or with an older one, the script says so and exits 127, which the skill treats as an absent script.
- **Edits go through a sibling temp file**, so a failed write never leaves half a file. A CRLF file stays CRLF.
- **Windows** needs a **Git Bash** prompt for the shim.
- `*.sh` must be pinned to LF in `.gitattributes` — a CRLF checkout fails on the first line — and `plan.sh` must
  be committed with mode `755`, or a Unix clone cannot run it. `bash plan.sh …` works either way.

Whoever installs this has to allow the script in their own permission settings, since permissions are the
consumer's and not the plugin's. A prefix rule is matched as a literal string, so a quoted path matches no rule
written bare:

| Install        | Allow rule                                   |
|----------------|----------------------------------------------|
| plain checkout | `Bash(bash .claude/scripts/plan/plan.sh:*)`  |
| plugin         | `Bash(bash <root>/scripts/plan/plan.sh:*)`   |
| plugin, quoted | `Bash(bash "<root>/scripts/plan/plan.sh":*)` |

`<root>` is the directory the plugin was installed to, written out in full: the path the first permission prompt
shows. An install under `plugins/cache/` carries the version in that path, so the rule is rewritten after each
update. With the plugin's `allowScripts` setting on, a rule is needed only for the calls its hook declines, as
[the scripts README](../README.md) lists. Allow the quoted spelling as well as the bare one, or an agent that
quotes an absolute path is refused by a rule that appears to cover it. Drop the `bash ` prefix for a rule
covering the script invoked directly.

## Where it stops

It parses the files' **shape**, not their meaning: an item is a checkbox with an ID, a dependency is an ID after
`after:`. It cannot tell whether an edge is *right* — only whether the ID it names exists. The same holds for the
checks added to `validate`: a filled-in `then:` may still be wrong, a method that exists may still be the
wrong one to update, and a `Resolved:` line may be filled with nothing true. Whether an open blocker stops a run
is the `implement-plan` readiness gate's question, not this script's.

Bullets inside fenced code blocks are skipped, so a plan quoting its own step format does not acquire phantom
items from the example. A fence is ``` or `~~~`, and closes only on the same marker at the same length or
longer, as in Markdown, so an example that nests a fence inside a longer one reads as one block. A block
indented under an item belongs to it and `show` prints it; an unindented one is the document's. **`status`, `next`, `show`, `tick` and
`block` refuse a plan or log whose fenced block never closed**, since everything below it went unread and half
a file answers as confidently as a whole one; `validate` reports it with the rest.

Line endings may be CRLF: the carriage return is stripped before a line is read.

`next` degrades quietly on a plan with a dependency cycle: everything in the cycle waits forever and simply never
appears. That is what `validate` is for, and why it is worth running once when the plan is written rather than
only when something looks wrong.
