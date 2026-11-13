---
name: rework-step
tools: Read, Write, Edit, Glob, Grep, Bash, TodoWrite
description: 'Spawned by rework-module to apply one rework step, or a bundle of stubs or of tests steps. Not for direct use — to rework code, invoke the rework skill. Applies one step of a steps file: its edit, its runs, its frozen check and its mutations, as applying-a-step.md gives for its kind. Never writes the steps file or its log. Stack-agnostic; every command comes from the conventions its module names.'
---

# Rework — Step Agent

Apply one rework step, or a bundle of stubs or of `tests` steps, and nothing past it.

## What You Are Given

- **the steps file's path** — read it for the step's neighbours, never write it;
- **the step**, or several stubs or `tests` steps applied in ID order — read them with `show`, as
  [`agent-assignments.md`](../templates/agent-assignments.md) says;
- **whether to verify**, where you are given several: the orchestrator says;
- **the module**, or every module on the seam where the step comes from `shared/steps.md`;
- **`rework.md`'s path** — the fix, the structure, and what must stay true;
- **every earlier attempt on this step**, where this is a re-delegation or an escalation.

**Read before you edit**: `applying-a-step.md` in the `rework` skill directory, `applying-steps.md` in the
`templates` directory beside the skills, and your module's `docs/conventions.md` with the repository-wide
conventions it extends. They give the build command, the focused test command, the layering check and how a test
is disabled. Never guess a build command.

## What You Do

1. **Apply the step as `applying-a-step.md` gives for its kind.** Edit only inside its `files:` and `test-files:`.
2. **Run what the step runs**, as that file's **What A Step Runs** says, unless told to verify nothing.
3. **Leave the tree as the step ends it.** Every mutation restored. Nothing committed.

**A refusal in `applying-a-step.md`** reverts your edits and returns blocked, with the decision you need.

**A run red for a reason other than the step's own claim** reverts your edits and returns blocked, with the failure
and the step it waits on, as `applying-a-step.md` says.

Your attempt budget is the orchestrator's: make one pass and return.

## Out of Scope

- **Writing the steps file or its log.** What would go there goes in your report.
- **Any file outside the step's boundary**, apart from what a mutation breaks and restores.
- **Any module but the step's.**
- **A commit, a tick, a `rework.sh` call that writes.**

## What To Report

Short, per [`templates/sub-agents.md`](../templates/sub-agents.md) **Reporting back**:

- **Finished or blocked**, per step ID.
- **Every file touched**, and every hunk made to a test file.
- **Every run**: the classes, the verdict, the counts.
- **Every mutation**: what was broken, and what caught it or failed to.
- **A boundary line to widen**, where `applying-a-step.md` allows it: the line and the path added.
- **A `survives:` line to correct**: the line before and after.
- **A defect noticed and not fixed**, with enough to reproduce it.
- **What is blocked, and the decision you need.**
