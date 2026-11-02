# Resuming a run from its file

Read this only where the argument is the path of an existing `rework.md` or `upgrade.md`. It replaces the
baseline and writing phases of the skill that owns the file. A bug has its own rule in `fix-bug/resuming.md`.

**A file under `docs/implemented/`, or one carrying a `**Closed:**` line, is not resumed.** Say so; where the
user wants it reopened, the `**Closed:**` line goes and the run continues from here.

## Read before acting

The main file, every steps file beside it, and each file's `<file-stem>-log.md` — every `## Attempts` entry
where the log keeps one, and every `RL` entry in its `## Run Log`. **Nothing an attempt's `ruled-out:` line or a
`kept back` entry settles is tried again. An `RL` entry whose `Resolved:` is filled is a decision already made.**

The original `**Baseline:**` stands. On disk, these are the run working, not a reason to stop:

| On disk                                     | Because                                                    |
|---------------------------------------------|------------------------------------------------------------|
| tests disabled by a `stabilize` step        | the step named in `disables:` that clears them has not run |
| uncommitted edits under the steps in flight | the run was stopped inside them                            |
| uncommitted edits under ticked steps        | the run commits nothing                                    |
| a version moved by a ticked step            | that is the step's work, committed or not by the policy    |

Uncommitted work anywhere else, and anything red no step accounts for, stops the resume and is reported.

## Where to pick up

| The files say                              | Do                                                                                                                                                                                                                                                           |
|--------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| steps are open and nothing is blocked      | where the run commits per step, revert what is uncommitted under every unticked step; where it commits nothing, revert nothing. Continue at the apply phase from the first unticked step (the script's `status` names it); its agent finds what is half done |
| a step failed three times, or is abandoned | the plan is what needs work: as [`sub-agents.md`](sub-agents.md), **A blocked return**, says                                                                                                                                                                 |
| an Open Question is unanswered             | ask it now, write the answer in, then continue                                                                                                                                                                                                               |
| every step is ticked                       | continue at the finish phase — its closing gates ran nowhere yet                                                                                                                                                                                             |

**The revert belongs to the skill, never to an agent**, and happens before any agent is spawned. Attempt and `RL`
numbers continue from where each log stopped; nothing is renumbered.
