# Copilot CLI

The tools for each shape [`sub-agents.md`](../sub-agents.md) names, for asking the user, and for running the
plugin's scripts, in GitHub Copilot CLI.

## Spawning and waiting

**An agent type carries the plugin's prefix.** Spawn `tdd-sdlc:<name>`, as `tdd-sdlc:review-plan-facts`.

**Spawn every agent in background mode, and wait for it with `read_agent`.** `read_agent` returns once the agent is
idle, with its report, so the turn does not end. A spawn in sync mode returns no agent id, and an agent with no id
cannot be continued. A session and a sub-agent wait the same way.

| Shape                    | Do                                                                                                   |
|--------------------------|------------------------------------------------------------------------------------------------------|
| one agent                | one `task` call in background mode, then `read_agent` on its id                                      |
| a wave                   | every `task` call in background mode, in one batch, then `read_agent` on each id                     |
| continue an agent        | `write_agent` to its id with the message, then `read_agent` on it; that read is the resumed turn's report |
| run a suite or a script  | the foreground shell with a timeout for the whole thing; a background run with a watch on it is not waiting |

## Asking the user

`ask_user`, with a `message` and a `requestedSchema`. Each property of the schema is one question: an enum for
one answer, an array of that enum for several. Put every question due in one call.

## Running the plugin's scripts

**`${CLAUDE_PLUGIN_ROOT}` is not expanded here.** Where a skill or an agent names it, it stands for the plugin
root: the directory two levels above this file. A script is `<plugin root>/scripts/<name>/<name>.sh`.

**On Windows, run a script through git.** The shell is PowerShell, where `bash` is often WSL's and cannot open a
Windows path. Git runs its own bash:

```
git -c alias.run-script='!bash' run-script "<plugin root>/scripts/<name>/<name>.sh" <arguments>
```

Write the plugin root with forward slashes. The script runs from the repository root, so a relative argument is read
from there. Elsewhere, run `bash "<plugin root>/scripts/<name>/<name>.sh"`.

## Plugin settings

The plugin's settings live in `.tdd-sdlc.json` at the project root. `"allowScripts": true` runs the plugin's scripts
without a prompt.
