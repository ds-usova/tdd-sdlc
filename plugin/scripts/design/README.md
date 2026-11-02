# The Design Reader

`design.sh` reads a task's spec and answers the question every stage after it asks: is this settled, or does
something still need deciding? Its `validate` reads the spec, every indexed design artifact and the design log.

## Why it exists

A spec exists to be *finished before the plan starts*. Its whole value is that the judgment calls — what happens
when the database is down, what a duplicate request does, what the migration does to existing rows — are answered
while they still cost a paragraph, instead of after twenty-five checklist items depend on them.

That only holds if "finished" is checkable. Left to a reading, a `must-decide` slips through, a decision arrives
with a basis but no answer, a requirement has no scenario behind it, or a concern is marked clear with nothing to
say why — and the cost lands later, wherever someone invents their own answer to the same question. `settled` is
the one-word verdict anything downstream can gate on, and `validate` is the shape check that keeps the format
worth gating on.

It stores nothing of its own and edits nothing: the files stay the single source of truth, and a decision is
answered by whoever makes it.

## Where it lives

It ships **with the skills that use it**, at `scripts/design/` under the plugin root — `${CLAUDE_PLUGIN_ROOT}` once
installed, `.claude/` in a plain checkout. `design.sh` is a shim: it runs `scripts/dist/sdlc.mjs`, found relative to it.
The code is `scripts/src/formats/design.ts`, with `design-parse.ts`, `design-checks.ts` and `design-approval.ts` beside
it; `npm run build` turns it into `sdlc.mjs`, and `npm run check` tests it.

The **task** is found the other way round, from `git rev-parse --show-toplevel` (falling back to the working
directory). Once installed, this script runs from a cache directory outside any checkout, so nothing about the
project can be derived from where the script is.

## Usage

Run it with bash, from anywhere inside the project:

```
<plugin>/scripts/design/design.sh settled
<plugin>/scripts/design/design.sh validate docs/7-create-expense
<plugin>/scripts/design/design.sh show DN04 DN07
```

| Command         | Effect                                                                                                                                    |
|-----------------|-------------------------------------------------------------------------------------------------------------------------------------------|
| `settled`       | Exit 0 when nothing is still `must-decide`; exit 1 and list what is.                                                            |
| `approved`      | Exit 0 when `**Approved:**` carries the hash of the spec as it stands; exit 1 and say whether it is missing or stale.           |
| `approve <who>` | Write or rewrite `**Approved:** <who>, <date>, <hash>` under `**Format:**`. The hash is the spec from its first `## ` heading down.       |
| `status`        | How many decisions rest on each basis.                                                                                                    |
| `show <ID>...`  | One decision: its question, `Answer:` and `Basis:`. Several print blank-line separated.                                                   |
| `validate`      | See [What `validate` checks](#what-validate-checks).                                                                                      |

Exit codes: **0** done, **1** no such entry, not settled, not approved, or `validate` found problems, **2** bad usage,
**70** an internal error.

A task is addressed by its directory or any Markdown file directly inside it. The spec and log are found beside
that file; `--file` is accepted for either. Without one, the single `docs/<n>-<task>/` in flight is used. An
archived task under `docs/implemented/` has to be named explicitly. `--spec` and `--log` override one file each.

### Decision entries

An entry in the spec is three lines — the question, the answer, and who chose:

```
- **DN04:** What happens when the same widget is created twice concurrently?
  - Answer: One request wins with 200; the other returns the same 409 a sequential duplicate returns.
  - Basis: decided (user, 2026-07-30)
```

`DN<nn>` is assigned once and never renumbered. Only `decided` and `must-decide` are entries; the reasoning behind a
decided one is a **Decision Bases** line in the log, under the same number. The four bases and what each obliges
are defined in the `design-task` skill this ships with (`skills/design-task/SKILL.md`, **Decisions**); worked examples
are at
`skills/design-task/example-spec.md`, its linked examples and `example-design-log.md` under the plugin root.

### What `validate` checks

The spec:

| Check                                                                    | Catches                                                      |
|--------------------------------------------------------------------------|--------------------------------------------------------------|
| Every required section, in order                                         | a spec a plan cannot be written from                         |
| A `Requirements` line no scenario proves, a scenario proving no `RQ`     | a promise with no test behind it, behaviour nobody asked for |
| Duplicate `DN`, `RQ` or `AC` IDs, an entry outside the Decisions section | a decision nothing can address                               |
| A missing or repeated `Answer:` / `Basis:`                               | an entry no gate can classify                                |
| A basis that is not `decided` or `must-decide`, or with nothing after    | an assumption in the user's section — it belongs in the log  |
| A `must-decide` carrying an answer, or a `decided` carrying none         | an entry whose two halves disagree                           |
| A `Design Findings` section or a `DF` row outside the log                | the old shape — the log owns those now                       |

The spec and its design artifacts:

| Check | Catches |
|-------|---------|
| The `**Affected Modules:**` line | a task whose module plans cannot be determined |
| `Design Artifacts` is neither `None.` nor a list of links | an incomplete artifact index |
| A linked file is missing or outside the task directory | a task input the next stage cannot read |
| A source-file token or link in an artifact | a plan-level fact in a stack-neutral design view |

The log:

| Check                                                                  | Catches                                                       |
|------------------------------------------------------------------------|---------------------------------------------------------------|
| No log beside the spec, or no `Grilled (<date>): <grill>` line         | a design the grill never saw                                  |
| A concern the named grill owns with no row, or a row with no why       | a concern nobody can tell was examined                        |
| A `DF` row numbered below the row above it, or with an empty cell      | a row inserted at the wrong line, or a claim with no evidence |
| A `decided` entry with no **Decision Bases** line, or one for no entry | a decision whose reasoning was never written down             |

A `must-decide` entry is **not** a problem here: a spec in flight is expected to have them, and that is exactly
what `settled` is for. `validate` asks whether the files are well-formed; `settled` asks whether the spec is
finished.

A clean run prints the task's size — requirements, scenarios, decisions, `####` sections under **Proposed
Solution**, concerns, findings. The counts are a mirror, not a gate: a task carrying more than one subject is
split into one task per subject (`design-task`, **One Subject per Task**), and the counts are what show the moment
to do it.

Placeholder values — empty, `-`, `—`, `TBD`, `N/A`, in any case — count as unfilled.

### Portability

It runs on macOS, Linux and Windows. What that costs:

- **`bash`, `node` (20 or later) and `git`** — nothing else. `sdlc.mjs` uses Node's standard library only.
  Without `node`, or with an older one, the script says so and exits 127, which the skill treats as an absent script.
- **`approve` writes through a sibling temp file**, so a failed write never leaves half a file. A CRLF spec stays
  CRLF, and hashes the same as an LF one.
- **Windows** needs a **Git Bash** prompt for the shim.
- `*.sh` must be pinned to LF in `.gitattributes` — a CRLF checkout fails on the first line — and `design.sh` must
  be committed with mode `755`, or a Unix clone cannot run it. `bash design.sh …` works either way.

The allow rule is the plan reader's, in the same shape. Its **Portability** section says what `<root>` is, why
the quoted spelling is allowed too, and when no rule is needed:

| Install        | Allow rule                                       |
|----------------|--------------------------------------------------|
| plain checkout | `Bash(bash .claude/scripts/design/design.sh:*)`  |
| plugin         | `Bash(bash <root>/scripts/design/design.sh:*)`   |
| plugin, quoted | `Bash(bash "<root>/scripts/design/design.sh":*)` |

## Where it stops

It parses the files' **shape**, not their meaning. It cannot tell whether a Findings row is true, whether the
evidence cited actually says what the row claims, whether a concern's why holds, or whether the decision is a good
one. A well-formed spec that is wrong about the codebase validates cleanly — that is what the grill pass and the
reader are for. The source-file check knows a fixed list of extensions; a framework class named bare is the
grill's **Stack-neutral** row to catch.

Bullets inside fenced code blocks are skipped, so a file quoting its own entry format does not acquire phantom
decisions from the example.
