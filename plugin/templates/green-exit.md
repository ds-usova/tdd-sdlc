# The Green Exit Check

What `implement-plan-module` verifies once every green item is ticked, before the refactor pass: no test is
lost, then the plan's test classes.

Do not run the module's full suite here.

## No test is lost

Ask `plan.sh snapshot changed stabilized <module paths> docs/<plan>.md` for what the red and green steps changed.
Exit 1: ask again with the snapshot [`stabilization-exit.md`](stabilization-exit.md) names. Exit 1 again: skip
the reading as that file says under **No snapshot**.

Read its test files as that file says under **No test is lost**. Here:

- a test that is gone is one a red step's `update:` bullet names, or one a stabilization report names;
- a test that is disabled is a reproduction the Run Log names.

Then ask `plan.sh snapshot changed red <module paths> docs/<plan>.md` for what the green steps changed. Exit 1:
skip this question. A test file it lists as modified, deleted or renamed is one the Run Log accounts for: a
reproduction, an item or a scenario written into the plan, or a red item it records as blocked.

A file a `refactor done` note lists is left out of both readings.

Anything else is a defect. Re-delegate it to the red step that owns the test class. Where none owns it, re-delegate
it to the step whose report names the file. Each re-delegation is an attempt against that step's budget
([`sub-agents.md`](sub-agents.md), **Budget and escalation**).

## When the classes are run

Skip the run where all three hold:

- the reading above was made and found no defect;
- the Run Log records no `green-system` spawn;
- the Run Log records no item or scenario written into the plan.

A resumed run skips the whole check only where the Run Log holds a current `green exit check holds` note, as
`implement-plan-module` says of a stage note.

## The run

1. Ask `plan.sh tests docs/<plan>.md` for the plan's test classes.
2. A line that names no class, or a class `(not in the tree)`, is a ticked step with no test to run. Record it
   in the Run Log and leave it out.
3. Run the rest once, as [`stabilization-exit.md`](stabilization-exit.md) says under **What to run** for the
   chosen classes. Capture the output in a temporary file visible to a spawned agent.
4. Exit 0, or the run skipped: write the `green exit check holds` note.
5. Non-zero: read which classes failed, by class name, and nothing else of the log.

## A class that fails

Hand each failing class to `green-system`, one at a time, and record the hand-over in the Run Log. Write the
prompt as
[`agent-assignments.md`](agent-assignments.md) says for a failing class. Give it the path of the run's output and
the production classes the system steps modified. Each hand-over is an attempt against the budget of the item
that owns the class ([`sub-agents.md`](sub-agents.md), **Budget and escalation**).

Then run the plan's test classes again. Stage 4 does not start until they are green.

A budget exhausted after its escalation: `block` the item and return blocked.
