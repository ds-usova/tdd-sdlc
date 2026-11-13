# The step format

The grammar of a rework's checklist, read by `rework.sh` and by the agent applying a step. When each kind is
used, and what proves it, is [`applying-a-step.md`](applying-a-step.md).

Every step carries an ID, its kind, and one clause of what it does. IDs are `WK01` upward across the whole rework,
assigned once, never renumbered.

**`rework.sh validate` checks the result**, as [its README](../../scripts/rework/README.md) lists. Run it on every steps
file before handing the rework over, and again after writing any answer. The script ships with the skill at
`scripts/rework/rework.sh` — under `${CLAUDE_PLUGIN_ROOT}` (left unexpanded:
[`sub-agents.md`](../../templates/sub-agents.md), **Your host**) when installed as a plugin, under `.claude/` in a plain
checkout.

A step given up on keeps its row and its open box, with `abandoned — <why>` at the end of its header;
`status` counts it closed and lists it apart from the open ones.

```
- [ ] WK01 · extract · <what moves, and into which existing class>
  - files:
    - `path/to/A`
    - `path/to/B`
  - test-files:
    - `path/to/BTest`
  - frozen: `ATest`
  - cover: `BTest`
  - model: deciding

- [ ] WK02 · tests · <what is restructured>
  - test-files:
    - `path/to/OneTest`
    - `path/to/TwoTest`
  - survives: <a scenario> · <what it runs against>
  - survives: <another scenario> · <what it runs against>
  - measures: <the number this step claims to move> <before> -> <after>

- [ ] WK03 · pin · <what is now enforced, set, or dropped>
  - test-files:
    - `path/to/TheCheck`
  - needs: WK02
  - proves: <the mutation and the failure it produced, or why there is none>

- [ ] WK04 · stabilize · <the signature that moves>
  - files:
    - `path/to/Port`
    - `path/to/OneCaller`
  - test-files:
    - `path/to/OneCallerTest`
    - `path/to/SomeTest`
  - disables: `SomeTest#aMethod` — cleared by WK05

- [ ] WK05 · inline · <what is reshaped or relocated>
  - files:
    - `path/to/D`
  - runs: `DTest`
  - docs: `<module>/README.md`

- [ ] WK06 · stabilize · stub NewC
  - files:
    - `path/to/NewC`

- [ ] WK07 · copy · <what is copied into which new class>
  - files:
    - `path/to/NewC`
  - test-files:
    - `path/to/NewCTest`
  - from: `path/to/E` · 120-188
  - from: `path/to/E` · 240-251
  - cover: `NewCTest` · <given / when / then>
  - needs: WK06

- [ ] WK08 · switch · <which class now delegates to which>
  - files:
    - `path/to/E`
  - frozen: `ETest`
  - needs: WK07
```

| Line          | On which kinds      | Holds                                                                            |
|---------------|---------------------|----------------------------------------------------------------------------------|
| `files:`      | all but `tests`     | every production file the step may edit, one per bullet under the label          |
| `test-files:` | all                 | every test file the step may edit, one per bullet under the label                |
| `runs:`       | any                 | test classes it runs and does not edit; the layering check where a file moves    |
| `frozen:`     | `extract`, `switch` | what must stay green **and unedited** — the behaviour-preserved claim            |
| `cover:`      | `extract`, `copy`   | a test class for the moved code and one scenario; `none` where it owes none      |
| `from:`       | `copy`              | the source file and a line range at the **Baseline:** commit; one line per range |
| `survives:`   | `tests`             | one scenario and what it runs against; one line per scenario                     |
| `measures:`   | `tests`             | the number the step's claim is about, before and after                           |
| `needs:`      | any                 | the step IDs whose work this step's run needs to be green                        |
| `proves:`     | `pin`               | how the step was shown to hold                                                   |
| `disables:`   | `stabilize`         | each test it turns off, and the step that clears it                              |
| `docs:`       | any                 | the pages this step invalidates — none on most `inline` and `tests` steps        |
| `model:`      | any                 | `mechanical`, `executing` or `deciding` — overrides the kind's tier              |
| `checkpoint:` | any                 | why a break outside its named classes is likely                                  |

**A step whose claim is a number carries `measures:`.** Narrowing what a test boots is the case.

**`files:` and `test-files:` are the boundary**, plus whatever a mutation temporarily breaks and restores. Every path in
a step is written from the repository root. Anything outside is another step's. One path per bullet; the label line
stays empty.

**`cover:` is one line per scenario**, `<test class> · <given / when / then>`. A line naming only the test class is
still read. Extracting into a class whose existing tests already reach the moved body writes `cover: none`. **A `copy`
with a `cover:` names its test class under `test-files:`**: the red agent writes it inside the step.

**A move into a new class is a `copy`, then a `switch`.** The `stabilize` step stubs the class, the `copy` fills it from
`from:`, and the `switch` makes the old class delegate and drops what moved. A `copy` `needs:` its stub. A `switch`
`needs:` every `copy` it delegates to. `extract` moves into a class that already exists. **A `copy`'s `cover:` calls the
new class itself**: a unit test, or an integration test that drives the class directly. Never a system test.

**Steps are numbered in the order they run.** Stubs, `tests` steps and copies whose `needs:` are met run together,
as `rework.sh next` lists them. **A step that relies on any earlier step names it in `needs:`.** Splitting a class
numbers every stub first, then every `copy`, then every `switch`. **No step before a `copy` edits its `from:` file**;
a step on that file comes after the last `switch` from it.

**`checkpoint:` is written only where a step's reach cannot be named** — a signature most of the module calls, a
fixture whose users a name search cannot find. A step that names its reach needs none.

**`model:` is written only where the step is harder or easier than its kind says.** The tier per kind is the
`rework-module` agent's.

**A step's lines name every test class that reaches what it touches**, found the way
[`which-tests-run.md`](../small-change/which-tests-run.md) says; through shared test code, by the name search
[`applying-a-step.md`](applying-a-step.md) gives. One it runs and does not edit goes under `runs:`. An `inline` owes
`runs:`.

**`survives:` names behaviour, never a method.** "A proposal is accepted" survives being moved into a different
class under a different name; `whenAccepted_thenRecorded` does not.

**A scenario keeps what it was proven against.** Swapping the real thing for a mock is asked under
**Open Questions**. An answered `yes` is written into the line as
`<before> -> <after>`, with an `RL` entry in the log's Run Log recording the change, and the step is then held to
what the line now says.

**A step in another steps file is named with that file** — `needs: shared/steps.md · WK01`, or `disables:
`SomeTest#aMethod` — cleared by module-a/steps.md · WK02`. Only `needs:` and `disables:` may cross, and `validate` does
not resolve what it cannot see. **A `needs:` crosses only to `shared/steps.md`**, which runs before the modules. A step
that needs a sibling module's step belongs to a second rework, run after this one. A bare ID always means this file, and
`validate` refuses one no step here defines. Given the rework's directory rather than one file, `validate` checks every
file in it.

**`frozen:` is a claim about the moment its step ran.** A later step may restructure the same class.

**A step carries `docs:` where its change is visible outside the code** — a port, a contract, a stored shape, a
configuration knob, an operation, or a conventions page whose rule the step invalidates.
