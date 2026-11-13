# The Rework Reader

`rework.sh` reads and updates a rework's checklist by step ID — what is done, what one step says,
marking a step done or blocked, and whether the file's grammar and its log's hold.

## Why it exists

A rework's step format is decided by its kind. Seven kinds, and each owes some labelled lines and may not carry
others: an `extract` owes `frozen:` and `cover:`, a `tests` step owes `survives:` and may not name a production
file at all. Every one of those mistakes is silent — a stray `frozen:` on a `tests` step does nothing, and a
missing `proves:` turns a `pin` into a claim nobody checked.

The second reason is addressing. A step handed to a sub-agent has to arrive as the file wrote it, not as a
prompt remembered it. `show` is what makes that possible.

The third reason is a copy. A `copy` step promises the body arrives unrewritten, and an agent saying so is not evidence.
`moved` reads the source at the Baseline commit, where no later step can have touched it, and checks each line is still
there. It does not look at lines the copy added around them, such as a declaration or an import. A line rewritten on the
way is what it catches.

The fourth reason is scheduling. Which steps may start together was once left to the module agent reading its
own prose. In one rework it ran ten `tests` steps on separate files one after another, each with a 2–4 minute
test run. `next` computes the wave from the `needs:` lines and the kinds, so the agent no longer judges it.

## Where it lives

It ships **with the skill that uses it**, at `scripts/rework/` under the plugin root —
`${CLAUDE_PLUGIN_ROOT}` once installed, `.claude/` in a plain checkout. `rework.sh` is a shim: it runs
`scripts/dist/sdlc.mjs`, found relative to it. The code is `scripts/src/formats/rework.ts`, with `rework-moved.ts`
and `rework-next.ts` beside it, on the shared reader in `scripts/src/core/`; `npm run build` turns it into
`sdlc.mjs`, and `npm run check` tests it.

The **rework file** is found the other way round, from `git rev-parse --show-toplevel` (falling back to the
working directory). Once installed, this script runs from a cache directory outside any checkout, so nothing
about the project can be derived from where the script is.

## Usage

Run it with bash, from anywhere inside the project:

```
<plugin>/scripts/rework/rework.sh status
<plugin>/scripts/rework/rework.sh show WK03
<plugin>/scripts/rework/rework.sh tick WK02 WK04
<plugin>/scripts/rework/rework.sh validate
```

| Command             | Effect                                                                                     |
|---------------------|--------------------------------------------------------------------------------------------|
| `status`            | Done/total, the IDs still open, and the IDs abandoned.                                     |
| `next`              | What to spawn now. The first open step whose `needs:` are ticked picks the wave: `stubs`  |
|                     | (a `stabilize` a `copy` needs), `tests` or `copies` lists every such step of that kind;   |
|                     | any other kind is listed alone. A `tests` wave stops at the next ready step of another     |
|                     | kind: a `tests` step may lean on an earlier step without saying so. A step sharing a path  |
|                     | with an earlier one in the wave is held back as `(next wave)`. Then each open step still   |
|                     | waiting, and on what. A `needs:` in another file is `shared/steps.md`'s, which runs first, |
|                     | so it counts as met.                                                                       |
| `show <ID>...`      | One step: its header and everything indented under it. Several print blank-line separated. |
| `tick <ID>...`      | Mark the steps done. Every ID is resolved before any is written; one already ticked is     |
|                     | reported as `already ticked: <ID>` and left as it is.                                      |
| `block <ID> <note>` | Leave the step open; record the note as the next `RL` entry of the log's **Run Log**.       |
| `validate`          | See [What `validate` checks](#what-validate-checks).                                       |
| `moved <ID>`        | For a `copy` step: whether every line each `from:` names, at `rework.md`'s **Baseline:**   |
|                     | commit, appears in order in its `files:`. Each `from:` is checked on its own. Indentation, |
|                     | blank lines and added lines are ignored. Prints each line missing, or a range past the     |
|                     | source's end, and exits 1.                                                                 |

Exit codes: **0** done, **1** no such step or `validate` found problems, **2** bad usage, **3** `moved` could not check:
no Baseline commit, or a path missing from it or from the tree, **70** an internal error.

`--file <rework>` names the file, and is accepted on every subcommand, as is a path given positionally —
`status docs/7-x/module-a/steps.md`. Without one, the single `rework.md` in flight under `docs/` is used. A
multi-module rework's `<module>/steps.md`, an archived rework under `docs/implemented/`, and one of two reworks
in flight at once all have to be named explicitly. `validate` given the rework's directory validates `rework.md`
and every `steps.md` under it in one call, each with its log.

**Every file that holds steps has a log beside it**, named after the file's stem — `rework-log.md`,
`steps-log.md` — holding its **Run Log**; `--log` names another, takes one file, never a directory, and is
refused beside a directory, whose every file is validated with its own log. Every command reads both, so an
unclosed fence in either refuses the call; `validate` reports on both, and `block` writes to the log. The steps
file stays what a step agent reads; the log is what happened to it. `validate` ends with `<file>: N steps, K
run-log entries, no problems` when it finds nothing — `0 steps` included, since a multi-module `rework.md` holds
none by design.

A run-log entry is `- **RL<nn> (<ID>):** <what happened>` at the left margin, `<ID>` a step the steps file
defines, numbered from 1 per log in the order it was written and never renumbered; `block` writes one with an
empty `- Resolved:` line beneath it, and whoever settles the blocker fills that line. An entry recording a fact
nobody has to act on — a boundary a step widened, a mutation that did not bite — carries no `Resolved:` line;
whoever writes one creates the `## Run Log` heading where it is absent, as `block` does. The heading is
exactly `## Run Log`. `block`'s note is one argument — quote it — and may contain anything, a slash or `.md`
included.

A step whose header ends in `abandoned — <why>` keeps its open box; `status` counts it closed and lists it
apart from the open ones.

**A step in another file is named with that file** — `needs: shared/steps.md · WK01`. `validate` skips that
form rather than resolving it, and holds every bare ID to the file it appears in.

### Step IDs

A step is `- [ ] <ID> · <kind> · <text>`, the ID being a letter prefix and a number — `WK01`, `WK02`. The kinds
and the numbering rule belong to the rework format, defined by the `rework` skill this ships with.

`files:` and `test-files:` carry their paths as bullets under the label rather than as text beside it, so their
label line is empty by design. Every other label keeps its value on its own line.

### What `validate` checks

| Check                                                            | Catches                                               |
|------------------------------------------------------------------|-------------------------------------------------------|
| Duplicate IDs, a step with no ID                                 | a step nothing can address                            |
| A kind the format does not define                                | a typo that silently exempts the step from every rule |
| A labelled line the kind does not take                           | `frozen:` on a `tests` step, which does nothing       |
| A labelled line the kind owes and does not carry                 | a `pin` with no `proves:` — a claim nobody checked    |
| A `pin` naming neither `files:` nor `test-files:`                | a check or setting that edits nothing                 |
| A value left empty, `TBD`, `—`, or still in `<angle brackets>`   | a step agent given no instruction                     |
| A `files:` or `test-files:` with no bullet under it              | a boundary that names nothing                         |
| A `survives:` with nothing after the middot                      | a scenario that never said what it was proven against |
| A `model:` naming no tier                                        | a step spawned on a model nobody configured           |
| A `from:` with no line range after the middot                    | a copy nothing can check against its source           |
| A `copy` with a `cover:` and no `test-files:`                    | a cover test written outside the step's commit        |
| A `from:` range whose last line comes before its first           | a copy checked against nothing                        |
| A `needs:` naming any steps file but `shared/steps.md`           | a step waiting on a module agent running beside it    |
| A step before a `copy` that edits the copy's `from:` file        | a copy checked against lines no longer at Baseline    |
| A `copy` whose `files:` names its own `from:` file               | a copy `moved` passes with nothing copied             |
| A bare `needs:` or `disables:` ID nothing in the file defines    | a reference to a step that was renumbered or dropped  |
| An Open Question whose `- A:` is empty                           | a run about to start on a decision nobody made        |
| A fenced block that never closes                                 | a file read as half of itself                         |
| No `<stem>-log.md` beside the file                               | a run with nowhere to record against                  |
| A `Run Log`, `Attempts`, `RL` or `AT` entry in the steps file    | the old shape — the log owns those                    |
| An `RL` entry outside the log's `Run Log`                        | a record `block` cannot number after                  |
| An `RL` entry numbered below the entry above it                  | a record inserted where it did not happen             |
| An `RL` entry with no `(<ID>)`, or naming a step nothing defines | a record about nothing in the steps file              |

**A duplicate ID's own block is not judged.** The second `WK01` is reported and its lines are skipped, since
attributing them to an ID that already means something else would report the same step twice. Fix the ID and run
again.

Bullets inside fenced code blocks are skipped, so a rework quoting the step format does not acquire phantom
steps from the example. A fence closes only on the same marker at the same length or longer, as in Markdown, so
a block quoting another block reads as one; one that never closes is reported by every command, since `status`, `show`
and `tick` would otherwise answer for half a file.

## Where it stops

It parses the file's **shape**, not its meaning. It cannot tell whether a `frozen:` test actually reaches the
body being moved, whether a `survives:` scenario is the one that matters, or whether the `measures:` number is
the right one. Those are the questions phase 2's approval and the step's own mutation exist to answer.

## Portability

It runs on macOS, Linux and Windows. What that costs:

- **`bash`, `node` (20 or later) and `git`** — nothing else. `sdlc.mjs` uses Node's standard library only.
  Without `node`, or with an older one, the script says so and exits 127, which the skill treats as an absent script.
- **Edits go through a sibling temp file**, so a failed write never leaves half a file. A CRLF file stays CRLF.
- **Windows** needs a **Git Bash** prompt for the shim.
- `*.sh` must be pinned to LF in `.gitattributes` — a CRLF checkout fails on the first line — and
  `rework.sh` must be committed with mode `755`, or a Unix clone cannot run it. `bash rework.sh …` works either
  way.

The allow rule is the plan reader's, in the same shape. Its **Portability** section says what `<root>` is, why
the quoted spelling is allowed too, and when no rule is needed:

| Install        | Allow rule                                       |
|----------------|--------------------------------------------------|
| plain checkout | `Bash(bash .claude/scripts/rework/rework.sh:*)`  |
| plugin         | `Bash(bash <root>/scripts/rework/rework.sh:*)`   |
| plugin, quoted | `Bash(bash "<root>/scripts/rework/rework.sh":*)` |
