# The scripts

One script per file format the plugin writes, each in its own directory with a README beside it: `design/`,
`plan/`, `fix/`, `rework/`, `upgrade/`, `findings/`, and `cost/` for the reports the two cost hooks feed. A skill
names the one it uses, and every module agent that skill spawns uses the same one.

## What they are for

Each one reads, validates and edits a file the skill would otherwise read and edit by hand. `validate` catches a
malformed file before anything runs on it — a duplicate ID, a dependency nothing defines, a placeholder left in a
scenario, a run-log entry out of order. `next` computes what the `after:` lines allow to be spawned. `tick` keeps
every checkbox consistent with what the suite actually proved; `block` appends to the file's `<file-stem>-log.md`,
where the run log — and, for a fix or an upgrade, the attempts — lives. `settled` proves a design has no open
decision. None of them
does anything the model cannot do by reading the file; what they add is that the answer is mechanical, the same
every time, and never skipped because a long run was tired of it.

## Formats

**Every file a script validates carries `**Format:** 2` in its header**, directly under the title - `spec.md`,
`plan.md` and `shared/plan.md`, `bug.md` and each `fix.md`, `rework.md` and each `steps.md`, `upgrade.md` and
each `steps.md`. The skill that creates the file writes it; `validate` refuses a file without it, saying the
file predates the format rather than failing on the symptoms, and refuses a number this plugin does not read.

The number moves when the shape of a file changes in a way an older reader misreads. It is not the plugin
version.

| Format | Since plugin | What changed |
|--------|--------------|--------------|
| 1 | 0.1.0 | Single-letter ids: `R1`, `A3`, `D2`, `F1`, `Q1`, `B3`, and plan steps `ST01` … `P01`. |
| 2 | 0.2.0 | Every id has two letters and at least two digits. Each kind has a unique prefix. |

Format 2's prefixes: plan steps `ST RU RI RS GU GI GS PM PI`; spec `RQ AC DN`; design log `DF`; plan `OQ`; plan
log `RF`; every log's run log `RL`, attempts `AT` and caveats `CV`; findings file `RX DX PX`; backlog `BC BB BR BT BP`;
fix steps `FS FR FG`; rework steps `WK`; upgrade steps `UP`. A task written in format 1 is migrated by hand - the ids
renamed in every file of the directory and the line added - or archived as it stands.

## When one cannot run

Each skill's `allowed-tools` frontmatter grants its own script to the skill session; a sub-agent gets no such
grant and prompts on the first call. Copilot CLI ignores `allowed-tools`, so there every call prompts. With the
plugin's `allowScripts` option on, `hooks/allow-plugin-scripts.sh` allows these scripts called as a single command
from inside the project, with arguments that stay inside it. Copilot has no plugin options: a `.tdd-sdlc.json` at the
project root holding `{"allowScripts": true}` turns the hook on for both hosts. Committed, it holds for everyone
who clones the repository; ignored by git, for you alone. The hook takes the script run through `bash` or
through the `git -c alias.run-script='!bash' run-script` form the Copilot host file gives for Windows. It
never allows `design.sh approve`, `cost.sh refresh-pricing` or a finding closed as `wontfix`. Whatever it declines
prompts, unless whoever installs the plugin adds the rule to their own permission settings. Each README's
**Portability** section gives it. A call can fail to run for two reasons. Its output
distinguishes them:

- **The call was refused** — by a permission hook whose allow rules do not name the script, or by the user
  declining the permission prompt by hand. Either is the operator's call, by accident or by choice, and not
  running a plugin's scripts on one's own machine is a legitimate choice. Never re-run a declined call to see
  whether the answer changes.
- **The script is absent.** An incomplete install.

Either way the skill continues: every check a script answers is answered by reading the file, every tick is an
edit to the checkbox, under the same rules the script would apply. The run completes with fewer guardrails and
no mechanical sanity check, and that is the whole difference.

**What the skill owes the user is to say so, once, where it can be heard.** The first call that fails is made by
the skill in the session, before any agent is spawned, and the skill tells the user in this shape:

- which script, and whether it was refused or is absent — quoting a hook refusal's own wording, since that
  names the rule to add; a declined prompt has no wording, so name the rule from the script's README instead;
- what the scripts would have checked for this run, in one or two lines from the section above;
- that the run continues without those checks, and how — which file edits stand in for which calls;
- that allowing it is one edit or one accepted prompt, and nothing has to be restarted for it.

Then it goes on. It does not stop and it does not ask: the user answers by adding the rule or by letting it run.

**A module agent has no user to tell.** Its report arrives when it has finished, so it never stops for this
either. It names the case it hit as one line in the first section of its final report — which call, refused or
absent, and that every tick from there on was made by hand against the suite's figures. The skill that spawned
it already said the rest.

### The log keeps the record

**The first call that fails, at either level, is written into the log beside the file the call named**, under a
`## Caveats` heading. A task-level artifact with no log of its own uses the workflow's coordinating log:
`design-log.md` for `implement-plan`, `bug-log.md` for `fix-bug`, `rework-log.md` for `rework`, and
`upgrade-log.md` for `upgrade-deps`. This includes `findings.sh` and `cost.sh` calls over `review/`. The heading
goes last in the log; create it when absent, append when present. One entry per script, at the moment it stopped
answering:

```
## Caveats

- **CV01:** `plan.sh` refused from RU01 on — hook: "<its wording>". Ticks and validation by hand.
- **CV02:** `cost.sh` absent at Phase 3. No cost or activity report for this task.
```

An entry names the script, `refused` or `absent`, the step or phase it failed at, and what the run did instead.
Nothing else goes here: a blocker is an `RL` entry, an attempt an `AT` entry. A log without the section is a run
every script answered. The section is what the archive keeps of the case, so a reader of `docs/implemented/`
knows which run's ticks were judged rather than computed.

**The closing report opens with every log's `## Caveats`.** Read that section of every log the run wrote before
reading any Run Log. Repeat each entry to the user in one line: the script, from where, and the rule or the
install step that lets it answer next time. A run with no such section says nothing about it.
