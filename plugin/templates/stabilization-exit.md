# Stabilization Exit

What `implement-plan-module` verifies after every Stabilization section is complete.

1. Compile the module, including test sources.
2. Run its architecture-enforcement test where the conventions name one.
3. Ask `plan.sh snapshot changed <snapshot> <module paths> docs/<plan>.md` for what stabilization changed. Check
   **No test is lost** on it.
4. Run one test class that starts the module, chosen as **The start-up check** says.
5. Run the tests **What to run** names for what changed. Every test run is green. No test in the run is skipped,
   except one disabled in the snapshot and one step 3 found disabled.
6. Read every stub method against the scenarios of the red step that covers it. Its intent comment exists and
   agrees with the scenarios' behaviour and error cases. Re-delegate a missing, vague or contradictory comment to
   `stabilize`.
7. Run `plan.sh stub <path>... --marker <token> docs/<plan>.md` with every file the reports name a stub in and the
   marker the module's code-style conventions name. Omit `--marker` for the default. Record an empty list when no
   report names a stub.

Re-delegate a failure caused by the plan to the stabilization items that own it. Apply the pipeline's unrelated
failure rule to anything else. Stage 2 starts only when every check holds.

## The snapshot

`<snapshot>` is `seam` where the plan's log holds one, else `start`.

What the command prints, and how to read what changed inside a file, is
[`scripts/plan/README.md`](../scripts/plan/README.md), **Snapshots**.

**A changed file no ticked item names is an unreported edit.** A stabilization item names a file in `writes:`, a
red or green item as its test class or target class. Reconcile it as
[`stabilization-group.md`](stabilization-group.md) says for an unlisted path, then record it in the Run Log.

## No test is lost

Read the test tree's part of the changes, with `--patch` on the modified, deleted and renamed test files only. A
test may be disabled or deleted only as
[`stabilizing.md`](stabilizing.md) says under **Tests that stop compiling or would now fail**, and a step report
names it. Anything else is a defect. Re-delegate it.

## The start-up check

One test class that starts the module:

1. one system test class;
2. where the module has none, one integration test class that runs against the real dependency the conventions'
   test-type mapping names, or boots the application;
3. where it has neither, the exit's compile stands in. Write in the Run Log that start-up was not checked.

Take a class that boots the whole application. Among several, take the smallest. Never take a class that holds a
disabled test.

## What to run

Classify the change from what the snapshot shows, never from the item text. Several rows may apply. Run the
union once.

| The change shows                                         | Run, beyond the start-up check                         |
|----------------------------------------------------------|--------------------------------------------------------|
| only new files: classes, stubs, contract entries         | nothing                                                |
| a throwaway test that boots new test infrastructure      | that test                                              |
| a changed signature of an existing method or constructor | the test classes of the changed classes and call sites |
| a migration that only creates tables                     | nothing                                                |
| a migration that touches an existing table               | the integration tests that reach that table            |
| a changed fixture, builder or test base class            | every test class that uses it, even through another    |
| test set-up registered for every test                    | every test of the types it serves                      |
| a new configuration key                                  | nothing                                                |
| an existing configuration key, changed or removed        | the tests of the classes reading it                    |
| anything no row places                                   | the tests you judge the change can break               |

**A choice under the last row is recorded.** Write the tests chosen and the reason in the Run Log.

**The integration tests that reach a table** are the integration test classes of the classes that name it, and
every test whose set-up names it.

**Every test of a type** is the test classes in the parts the conventions' test-type mapping gives that type.

**Run the chosen classes with the conventions' command for one test class**, several in one call where the
conventions say how. A class holding a disabled test the check allows may exit non-zero on that skip alone.
Read its report: no failure, and no other skip.

**Where the conventions give no way to pass several classes**, apply the absent value in
[`conventions/contract.md`](conventions/contract.md). Report the gap as a `convention: inferred` line, as
[`sub-agents.md`](sub-agents.md) says under **Reporting back**.

## No snapshot

`plan.sh snapshot changed` exits 1 where the module is outside version control or the snapshot is gone. Skip
step 3. Classify the change from the ticked items' `writes:` lists and their text. In step 5, allow the skips the
step reports name. Write in the Run Log that lost tests were not checked.

## A shared plan

Run this exit once per module the plan lists, against `start`. Judge each module by what changed in that module.
A module that only regenerates from the artifact runs steps 1, 2 and 4.

Start the modules' commands together in one call, run as [`sub-agents.md`](sub-agents.md) says for a suite. Give
each module its own output file. Read each module's own exit status.

Record the tests the plan disabled, per module, in the Run Log, `none` for a module where it disabled none. Report
them too.
