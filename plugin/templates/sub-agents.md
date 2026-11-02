# Sub-agents

How an agent is spawned, waited for, resumed and answered. Written once here and linked from every skill and
agent that spawns or is spawned. What a spawned agent is *told* — its step, its scenarios, its conventions — is
the spawning skill's; only the mechanics are here.

A step-carrying implementation spawn identifies its work as
[`agent-assignments.md`](agent-assignments.md) requires. A framework agent's prompt runs with an assignment header
the plugin's hook prepends. That header is expected: never relaunch an agent because its prompt carries it.

## Your host

**The tools you have name your host.** Read your host file before your first spawn or question, and before a
plugin script where `${CLAUDE_PLUGIN_ROOT}` is left unexpanded. It gives the tools for each shape below, how an
agent type is named, how the user is asked, and where the plugin's scripts are.

| Your tools include | Your host file                                 |
|--------------------|------------------------------------------------|
| `Agent`            | [`hosts/claude-code.md`](hosts/claude-code.md) |
| `task`             | [`hosts/copilot-cli.md`](hosts/copilot-cli.md) |

## Spawning and waiting

Every spawn takes one of four shapes. Your host file says how each is done where you run:

- **one agent** — run one agent and use its result.
- **a wave** — run several agents at once. Never spawn a wave one bundle at a time in the **one agent** shape.
- **continue an agent** — resume an agent with the context it built.
- **run a suite or a script** — in the foreground, waited for to the end.

**A turn that ends with its children running is not a return.** It says what it spawned and that it is waiting:
"spawned A, B and C, waiting". A turn that ends because a question came up is a blocker and says so. Never end a
turn saying only "waiting".

## Asking the user

**A question for the user goes through your host's ask tool, never as plain text.** Your host file names the
tool, how many questions one call takes, and how a question takes several answers.

## Spawn rules

**Every spawn passes `model`**, from the module conventions — the executing model for step work, the plan fact check and
the module agents and pipelines that orchestrate them, the deciding model for planning, review and the refactor pass,
the mechanical model where the spawning agent's instructions or a work file name that tier. Only a module whose
conventions name no model falls back to the default, as [`conventions/contract.md`](conventions/contract.md) gives it.

**Every spawning level caps how many run at once**, by what the conventions say about the cap. Where they
state no cap: four step agents at once within a module, and two module-level agents — pipelines, module agents
— at once across modules. A cap the conventions state, at either tier, replaces the default at that tier.

**Point a sub-agent at the rule; do not restate it.** A rule the repository writes down is passed as the file that
owns it, named so the agent reads it there — never as a remembered version. The same for counts and inventories
drawn from the tree: read, never recall. A prompt carries the agent's own context — its step IDs, what it may
not touch — and pointers for everything else.

**A message is a resume, not a conversation.** An orchestrator sends one when it wants the agent's own context
kept — a fix to work it just reported. It never sends one to ask a question the agent should have put in its
report, and it never leaves the message unanswered.

## Budget and escalation

**Attempts are counted by whoever verifies.**

- **An agent that verifies its own work** counts its runs. Three runs of its test class that end the same way,
  on the same cause, are its budget. After the third it stops. It reverts its own files to the last state that
  compiled: a red agent removes or restores its test class, a green agent puts the stub back with its intent
  comment. It reports `budget exhausted`, with one line per attempt: what it tried, how the run ended.
- **An orchestrator that verifies a wave** counts re-delegations. Each wave verification that fails on a step
  is one attempt on that step. The orchestrator re-delegates the step with the failure output. The third
  failure exhausts the budget.

**An exhausted budget is escalated once, never blocked at once.** The orchestrator spawns the same agent type
again, fresh, on the deciding model the conventions name. Where they name none, on the
same model. Its input is the step as before, plus every attempt line so far. The spawn is recorded in the Run
Log as an `RL` note without `Resolved:`: the step, the model, the cause.

**The escalated agent's exhausted budget is the block.** `block` the step with every attempt line as the
reason, six at most. Nothing is tried after that.

This applies to every step agent, a pipeline's or a rework's, and the stabilization agent in a pipeline, and to the
module agents of a fix and an upgrade. A module agent's **Attempts** section is the log the escalated agent reads.

## A blocked return

What a fix, a rework or an upgrade does when a module agent returns blocked. Its question is an `OQ` in its
steps file; the return is an `RL` entry in its log. Wait for the agent to return before touching either file.

- **Something was missed** — a step of the wrong kind, a file or call site no step names, a step missing: amend
  the files.
- **The user's call** — a test asserting behaviour no step names, a change the approved files rule out: ask it via
  the user as **Asking the user** says, write the answer as the `OQ`'s `- A:`, then amend the files.

Each amendment is an `RL` note in the log. A struck step keeps its row with `abandoned — <why>` on its header; an
ID is never reused. Fill the return's `Resolved:`, run the skill's `validate` until it exits 0, and re-spawn the
agent. It starts at its first unticked step. No second approval is asked.

## Reporting back

**What you ran and what you noticed are two lists, and the report keeps them apart.** Everything you exercised —
a suite run, a case you reproduced, a file you read end to end — is reported as what it is. Everything else is a
hypothesis and carries the check that would settle it, in one form: `hypothesis: <the claim> — settled by <the
pass over the data>`. Never soften one into a finding.

**A defect is reported as a case with the exact call**, in the shape [`reproducing.md`](reproducing.md)
gives. The orchestrator turns it into a test; the reporting agent does not.

**What the conventions did not tell you is a list of its own**, one line each:

- `convention: inferred — <the decision> — <the file you took it from>`, for a decision you made from
  neighbouring code because no conventions file states it;
- `convention: wrong — <the rule or command as written> — <what worked instead>`, for a convention that did not
  hold.

**An orchestrator carries every `convention:` line its agents reported into its own report**, unchanged, beside
its own.

**The report is the only channel back.** End the turn with a short, structured report the orchestrator can act
on. Never send the orchestrator a message; anything you would have asked goes in the report as a blocker. A
message arriving from the orchestrator mid-task resumes you: answer it the same way, with a report at the end
of that turn, never a message back.
