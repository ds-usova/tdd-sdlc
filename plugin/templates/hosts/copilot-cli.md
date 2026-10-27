# Copilot CLI

The tools for each shape [`sub-agents.md`](../sub-agents.md) names, for asking the user, and for running the
plugin's scripts, in GitHub Copilot CLI.

## Spawning and waiting

**An agent type carries the plugin's prefix.** Spawn `tdd-sdlc:<name>`, as `tdd-sdlc:review-plan-facts`.

**Spawn every agent in background mode, and wait for it with `read_agent` and `wait: true`.** That read returns
once the agent is idle, with its report, so the turn does not end. A spawn in sync mode returns no agent id, and
an agent with no id cannot be continued. A session and a sub-agent wait the same way.

| Shape                   | Do                                                                                 |
|-------------------------|------------------------------------------------------------------------------------|
| one agent               | one `task` call in background mode, then `read_agent` on its id, `wait: true`      |
| a wave                  | every `task` call in background mode, in one batch, then the same read on each id  |
| continue an agent       | `write_agent` to its id with the message, then the same read: the resumed report  |
| run a suite or a script | the foreground shell, with a timeout for the whole run; never a background run     |

## Asking the user

`ask_user`, with a `message` and a `requestedSchema`. Each property of the schema is one question: an enum for
one answer, an array of that enum for several. Put every question due in one call.

## Running the plugin's scripts

**`${CLAUDE_PLUGIN_ROOT}` is not expanded here.** Where a skill or an agent names it, it stands for the plugin
root: the directory two levels above this file. A script is `<plugin root>/scripts/<name>/<name>.sh`.

**On Windows, run a script through git:**

```
git -c alias.run-script='!bash' run-script "<plugin root>/scripts/<name>/<name>.sh" <arguments>
```

Write the plugin root with forward slashes. The script runs from the repository root, so a relative argument is read
from there. Elsewhere, run `bash "<plugin root>/scripts/<name>/<name>.sh"`.

Run that line as it is, alone. Do not call `bash.exe` by its path, prefix `&`, or append `; exit $LASTEXITCODE`: the
shell tool already reports the exit code. Any other form asks the user on every call.

## Plugin settings

The plugin's settings live in the user's own `tdd-sdlc.json` in `$COPILOT_HOME`, `~/.copilot` by default.
`"allowScripts": true` runs the plugin's scripts without a prompt. Tell the user:

- **What the scripts do.** Skills and agents call them to read and update the task's files: tick a plan item, check
  a file's format, record a finding, report what a run cost. They write only inside the project. A cost report may
  also fetch prices into a cache.
- **Why turn it on.** One run calls them many times. Each call otherwise waits for the user's approval.
- **What still asks.** A design approval, a `wontfix`, a pricing refresh, and any call that is not one plain command.
- **How.** Create the file with `{"allowScripts": true}`.

Read or write the file only after the user asked you to.
