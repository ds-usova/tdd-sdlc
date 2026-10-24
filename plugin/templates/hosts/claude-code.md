# Claude Code

The tools for each shape [`sub-agents.md`](../sub-agents.md) names, and for asking the user, in Claude Code.

## Spawning and waiting

A session and a sub-agent wait the same way.

**An agent type carries the plugin's prefix.** Spawn `tdd-sdlc:<name>`, as `tdd-sdlc:review-plan-facts`. The bare
name is refused as an unknown agent type.

**Every spawn runs in the background, and a finished agent re-invokes you.** End the turn after the spawn. Each
agent's completion notice starts a new turn that carries its report.

| Shape                    | Do                                                                                                     |
|--------------------------|--------------------------------------------------------------------------------------------------------|
| one agent                | one `Agent` call, then end the turn; its completion notice brings its report                           |
| a wave                   | every `Agent` call in one message, then end the turn naming them; act once every notice has arrived    |
| continue an agent        | `SendMessage` to its id, then end the turn; its completion notice brings the resumed turn's report. Where `SendMessage` is deferred, load it first with `ToolSearch` `select:SendMessage` |
| run a suite or a script  | the foreground shell with a timeout for the whole thing; a background run with a watch on its file is not waiting |

## Asking the user

`AskUserQuestion`. One call takes up to four questions, each with two to four options. `multiSelect: true` lets
the user pick several. Where more questions are due than one call takes, ask them in as many calls as they need.
