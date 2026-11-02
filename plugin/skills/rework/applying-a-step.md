# Applying one step

What each kind of step edits, what it runs, and when it refuses. Read beside the step itself, which `rework.sh show
<ID>` prints. The sequence around a step is the `rework-module` agent's. What is never done is
[`applying-steps.md`](../../templates/applying-steps.md). **What this file sends into the steps file or its log, the
step agent reports and the `rework-module` agent writes.**

| Kind        | Edit                                                                                                        | Then run                                                                                                   |
|-------------|-------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------|
| `inline`    | reshape or relocate only what `files:` names; in a test, only a mechanical edit                             | `runs:` — they pass                                                                                        |
| `extract`   | break the body in place first, then move it without rewriting, and wire the caller                          | `frozen:` goes red, then unedited and green · `cover:` green, each **mutated** · the architecture check    |
| `tests`     | move or reshape test code, with no `files:` at all                                                          | every class in `test-files:` · then find every scenario in `survives:` running again                       |
| `pin`       | add, tighten, or drop the check or setting, and nothing else                                                | the check itself and every class in `test-files:` · then **mutate**, where anything was added or tightened |
| `stabilize` | carry each broken call site back to compiling, nothing more                                                 | the module compiles · every class in `test-files:` · the architecture check                                |
| `copy`      | fill the stub in `files:` with the lines `from:` names, unrewritten; add only what they need to build there | `cover:` green · `rework.sh moved`, run by the orchestrator, finds every line                              |
| `switch`    | make the old class delegate to what its `needs:` copied, and drop the copied body                           | `frozen:` goes red, then unedited and green · the architecture check                                       |

## What A Step Runs

**A step runs the module's compile and the test classes its own lines name**, with the focused run command the
conventions give. Nothing else.

**No step runs the module's whole suite.** It runs at Phase 0's baseline and at the close, nowhere between. A step that
carries `checkpoint:` is the one exception: its orchestrator runs the suite after it. Two cases reach further than a
step's own classes:

- **a step editing shared test infrastructure** — a builder, a fixture, a composed annotation, anything under the
  conventions' common test packages — also runs every test class that uses what it edited, found by searching the
  test code for its name;
- **a `pin` changing a setting the whole module builds or runs under** — a compiler flag, a test profile, a
  dependency version — compiles the module's production and test code.

## Mutation

**To mutate is to break the target deliberately and confirm the failure.** Restore it, and run again before the
commit.

- **One mutation per test, and each targets what that test asserts.**
- **A `pin` mutates by undoing what it just did**: putting back the dependency or the layer violation its check
  forbids, or restoring the value its setting replaced. `proves:` records that, and the failure it produced. A
  `pin` that **drops** something has nothing to undo — its `proves:` says the suite is green without it.
- **A run that executed no test is neither a pass nor a failure**, so read the runner's own verdict before
  believing a red or a green. A test that could not compile means the step needs a `stabilize` one.

## What each kind owes

**Each scenario in `survives:` is found again by name, in the test its line already names.** Where the run puts a
scenario somewhere else, the line is corrected to say where, and an `RL` entry in the log's Run Log records the
line before and after.

**A mechanical test edit is a call this step renamed, re-shaped or re-imported** — a constructor argument, an
import, a package, a method name. An assertion, a fixture value, and the removal of a test are not mechanical.

**A `copy` step's `cover:` is written red before the copy**, by the red agent the `rework-module` agent spawns,
against the stub its `needs:` left. The copy turns it green. **An `extract` step's `cover:` is written after the
move**, by the step itself.

**An `extract`'s `cover:` is mutated one test method at a time**, after the move, and only the methods its lines
name. **A `copy`'s `cover:` is not mutated**: red against the stub and green after an unrewritten copy is its
proof.

**A `copy` reads its source at the Baseline commit**, never from the tree. The source stays where it is until its
`switch`.

**A resource the source held across its statements** — a connection, a transaction, a lock — arrives as a parameter the
stub's signature already takes. A line whose text changes for it is one `rework.sh moved` prints, and the report names
each such line and the resource it now takes.

**`frozen:` must bite before it can vouch**, on an `extract` and on a `switch`. Break the body where it stands today and
confirm `frozen:` goes red; restore, and only then move it. A `frozen:` that stays green under the breakage refuses the
step. One breakage is enough.

**`frozen:` is verified against the step's own start.** Where the run commits per step, that start is the last
commit. Where the conventions commit nothing, copy each `frozen:` file before editing anything and compare
against the copy.

**`extract`, `switch`, and an `inline` that relocates a file, run whatever the module's conventions name as the check on
its layering rule.**

**A `stabilize` step disables the least it can.** How each of its edits is made — the stub, the `TODO` on a changed
signature, the disabled test — is `stabilizing.md` in the `templates` directory beside the skills.

## Where a step refuses

- **`inline` needing more than a mechanical test edit** is not `inline`.
- **`extract` whose body cannot move unrewritten** is not `extract`. A connection, a transaction or a lock the
  original held across its statements travels with the body, passed in rather than acquired again, and the step
  stays an `extract`. Where even that is impossible, stop and return blocked. Never re-acquire the resource
  inside the new class.
- **`copy` whose lines cannot arrive unrewritten**, beyond a resource passed in, is not `copy`. Never write the
  logic anew.
- **`switch` that needs a change to a copied body** goes back to that `copy`.
- **`tests` with a scenario it cannot find running again** dropped it, and it is restored before anything else.
- **`pin` that survives its own mutation** pins nothing. A `pin` that only drops something has no mutation, and
  this does not apply to it.

Each of these reverts the step and returns it to the level above, to be re-classified or repaired.

## Three things look like refusals and are not

- **A step whose run is red for a reason other than its own claim** waits on a step its `needs:` does not name. It
  is not finished and does not commit. It reverts and returns blocked, naming the step it waits on as a missing
  `needs:`.
- **A `stabilize` that finds a call site its `files:` does not name** widens the line in its steps file, writes
  an `RL` entry in the log's Run Log naming the path added, and says so in the report. It never widens into a
  behaviour change: the new site keeps its logic and takes a `TODO`.
- **A `pin` whose new check reds a file the step does not name** widens the line the same way, with the same
  `RL` entry, and reports it.

Each refusal above is a blocked return: `rework.sh block <ID> "<why>"` writes its `RL`
entry, and the question goes under the steps file's `## Open Questions`. A step given up on after that keeps
its row with `abandoned — <why>` on its header and an `RL` entry saying so.
