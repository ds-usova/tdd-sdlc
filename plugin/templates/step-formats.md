# Plan Step Formats

The exact shape of every checklist item in a plan's **Red Phase**, **Green Phase** and **Performance** section,
and the rule for deciding which phase a step belongs to. Written by
[`plan-task`](../skills/plan-task/SKILL.md), consumed by the step agents a pipeline spawns.

Read this when writing or reviewing a step. The stage order, the ID scheme, the group and section structure, and
the guardrails are the skill's; only the shape of an item is here.
[`example-plan.md`](example-plan.md) is a complete worked plan in these formats.

## A Class

**A class is the named unit of code a step works on.** Where the stack has no classes, it is the module, file or
function the step names.

**A test class is the named group of tests one command runs alone**: a test class, a test file, a suite, or a
test function with its cases. A test method is one test in it.

Name each by a name the tree holds: a file's name without its extension, or a word in a file's text. A test the
module's conventions put in a file with no class is named by that file: `error_reason_test.dart` is
`error_reason_test`, never `ErrorReasonTest`.

## The Four Test Types — reference, **not** a section of the plan

Every test step belongs to one of four types. **What separates them is what is real and what is faked**, and
nothing else — not the architecture, not the package a class sits in.

| Type            | What is real                                              | What is faked                     |
|-----------------|-----------------------------------------------------------|-----------------------------------|
| **Unit**        | the target class                                          | every dependency it is handed     |
| **Integration** | the target class and the one thing it talks to            | everything past that one thing    |
| **System**      | the whole application, entered as production does         | nothing                           |
| **Performance** | the whole application, under the load the scenario states | nothing                           |

- **Unit** — the class in isolation. Every collaborator it is given is a mock or a fake. No database, no network,
  no filesystem, no application-framework context.
- **Integration** — the class against the **real** thing it integrates with: a database, a cache, an object
  store, an HTTP API, a message broker, or the application framework's own machinery. One real dependency per
  step, and only the class under test wired to it — never reached through some other class, and never the whole
  application.

  A stub server standing in for a third-party HTTP API counts as real. A mocked collaborator does not.
- **System** — the fully wired application, **nothing mocked**, entered the way production enters it: an HTTP
  request through the real endpoint, a message published to the real broker, a schedule the framework fires. Never
  by calling an internal method directly.

  System tests are a **thin slice**: per entry point, one end-to-end happy path, a representative error path
  raised from deep in the stack, and any wiring concern only the whole application can show — the object graph,
  serialization config, transactions. Field-by-field validation belongs to the integration step for the class
  that does the validating.
- **Performance** — the whole application, entered as production does, driven under the load the scenario states
  and measured: a latency, a throughput or a memory figure against the threshold the scenario names. Nothing is
  faked. The test carries the threshold in code and is red past it. The step that runs it records the figure
  rather than gating on it. Red-first does not apply. It runs where and how the module's testing conventions
  say, never with every build.

**Which classes fall into which type is the module's answer, not this file's.** Its testing conventions map its
own layers, folders or roles onto the first three, and name the tool and the run for the fourth or say that
performance is not measured. That mapping is what a step is written against. A module whose conventions carry no
such mapping cannot be planned: ask for it before writing steps. Never invent one from the package names.

Do **not** copy the mapping into the plan file.

## Scenario-Authoring Rules

These bind every Red Phase format below.

**A scenario comes from the spec, not from the planner.** The spec's **Acceptance Scenarios** are the
behaviour a person signed off, numbered `AC01`, `AC02`. Every scenario written here traces to one, and the step names
which: `covers scenarios: AC01, AC03`, on the step line. A scenario the design does not carry is either a mechanical
case the design never needed — a boundary value, a mapping detail — or a behaviour nobody agreed to. The second
goes back to the design as a new `DN` entry, never in here.

**A spec scenario no step names and no coverage note holds is a gap.** `plan.sh validate` reports it across the
task's plans.

**Coverage balance rule.** Before listing scenarios, review the existing tests in the step's test class to
understand what is already covered. Only list scenarios that add **new** coverage. Do NOT list scenarios that are
already covered by existing tests — even if they are related to the changed code.

**Existing-test updates rule.** The same review cuts the other way: when the change alters behaviour an existing
test already covers, the step carries an `update:` sub-bullet saying so. It takes one of three forms, chosen by
whether the whole class goes and, if not, whether the change is derivable from a premise:

```
- update: `existingTestMethod()` — [one outcome, written from the method's body: assert the new `status` field; delete]
- update: every test in this class — delete
- update: premise — [what the change did to what this class's tests touch] · [what follows for a test that meets it]
```

- **Per method** — one method, one outcome, read off that method's body. For a change no premise derives: a
  test to delete, an assertion a new field needs, a case a grown enum adds. A `— delete` names the method.
- **Whole class** — `every test in this class — delete`, for a class rewritten from nothing: every method the
  test class held at the baseline goes, and the scenarios listed are what replaces them. One bullet, not one per
  method. A class keeping even one test is per-method.
- **Per class (premise)** — a fact about the change, and what it implies for a test that meets it: `two ports
  merged into one ExpenseRepository; spendingQueryRepository untouched · a test verifying either merged port
  verifies the one mock`. The premise names the collaborator, the field or the value it turns on, so that
  reading a test's body settles whether it meets it. Never a transformation to work out per method with the
  premise left implicit, and never one sentence stretched over methods it does not all hold for. Name a method
  under a premise bullet only as an example.

The step sub-agent writes exactly the scenarios listed and applies every `update:` bullet — a per-method one as
written, a whole-class delete to every method the class holds, a premise one to each test in its class whose
body meets the premise, and to no other. It never widens
a premise to make a test fit; a test the sentence seems to reach but the body does not is left alone and named in
the report. An update missing here is a plan defect, caught by the sub-agent's report or the plan review — not
the sub-agent's call to fix.

**Removed behaviour is searched for, not remembered.** When a decision removes anything a test can observe — a
response field, a status, a component of a record, a value a message carries — search the test tree for that
value and list every hit as an `update:` bullet, whatever class it lands in. The search term is the removed
thing itself, not the classes the plan happens to touch.

**What the change removed gets no scenario of its own.** A retired path, a dropped field, a command that no
longer exists: do not list a scenario asserting that the old one now refuses. What proves the removal is the
scenarios on what replaced it, plus the `update:` bullets above that strip the old thing out of the tests that
named it.

**A new call on a shared path is searched for the same way.** When the change makes an existing flow reach a
collaborator it did not reach before — an outbound port, a new stub, a new fixture — every test that drives that
flow needs the new arrangement, not only the tests the plan happens to name. Search the test tree for the *entry
point*, not for the classes in the step list, and list every hit as an `update:` bullet.

**Assert the invariant, not the mechanism.** Where a scenario's outcome depends on how a dependency routes a call
internally, state what must hold whichever route it takes, never which route is taken — and never a disjunction
over every possible outcome. Where the design log answered a finding by reading the dependency rather than
running it, the step agent observes the real behaviour before writing the assertion. The module's testing
conventions own this rule.

## TDD Unit Red Phase Step Format

Each item in the `TDD Unit Red Phase` section MUST follow this exact format:

```
- [ ] RU<nn> · `<TargetClass>` · test: `<TestClass>` · covers: `method1()`, `method2()` · scenarios: AC01, AC03
  - `method1()`:
    - given: [precondition]
      when: [action]
      then: [expected outcome]
    - given: [other precondition]
      when: [action]
      then: [other expected outcome]
  - `method2()`:
    - given: [precondition]
      when: [action]
      then: [expected outcome]
```

- `<TargetClass>` — a class the module's conventions map to the unit type (simple class name)
- `<TestClass>` — the corresponding test class, named as [A Class](#a-class) says
- `covers:` — comma-separated list of method signatures to implement and test in this step
- Sub-bullets — one `given / when / then` scenario per test case; each block describes one test the sub-agent must
  write; the sub-agent derives the method name from the scenario following project naming conventions

Each step represents the **RED phase** of TDD: write meaningful tests that build for the listed methods.
The tests are expected to **fail at runtime** against the stabilization phase's stubs.
**No production implementation is done in this section.**
Steps are small and focused — one class, one concern.
**Every dependency the class is handed is mocked or faked.** A test here never touches real infrastructure.

**Exclusion — simple delegation**: Do NOT add a class to this section if every method under test is a simple
delegation — a one-line method that hands its argument to a collaborator with no logic of its own, no
conditionals, no transformations, no error handling. Such trivial pass-throughs belong in the
**Interface-First / Build Stabilization** section instead.

## TDD Integration Red Phase Step Format

An integration step names **one class and the one real thing it talks to**. Which real thing decides the variant,
and each item MUST follow its variant's exact format.

| The real dependency is                                  | Variant                     |
|---------------------------------------------------------|-----------------------------|
| infrastructure — a database, a cache, a store, an API   | **infrastructure steps**    |
| the application framework itself — routing, binding, serialization, validation, rendering | **entry-point steps** |

Which of a module's classes fall into either variant comes from its conventions' test-type mapping.

**Infrastructure steps** — the class against a real database, cache, store, broker or HTTP API:

```
- [ ] RI<nn> · `<AdapterImplClass>` · test: `<AdapterTestClass>` · covers: `method1()`, `method2()` · scenarios: AC02
  - `method1()`:
    - given: [precondition]
      when: [action]
      then: [expected outcome]
    - given: [other precondition]
      when: [action]
      then: [other expected outcome]
  - `method2()`:
    - given: [precondition]
      when: [action]
      then: [expected outcome]
```

- `<TargetClass>` — the class that talks to the real dependency (e.g., `WidgetRepositoryAdapter`,
  `ExternalApiClient`)
- `<TestClass>` — the corresponding integration test class
- `covers:` — comma-separated list of the class's method signatures to test in this step
- Sub-bullets — one `given / when / then` scenario per test case; each block describes one test the sub-agent must
  write; the sub-agent derives the method name from the scenario following project naming conventions

Each infrastructure step is the **RED phase** for integration tests: write tests that build and exercise the real
dependency as the module's conventions define it — a containerized database, a stub HTTP server, a test broker —
calling **only the class under test's own public methods**. Never through another class, and never the whole
application.

Tests are expected to **fail at runtime** against the stub. **No implementation is done in this section.**

**Entry-point steps** — the class the framework calls, against the framework's real machinery:

```
- [ ] RI<nn> · `<TargetClass>` · test: `<TestClass>` · covers: `<entry point>` · mocks: `<Collaborator>` · scenarios: AC01
  - Happy Path:
    - given: [what the mocked collaborator returns]
      when: [request with a valid payload]
      then: [expected call on the mock and expected success response]
  - Error Mapping:
    - given: [the mocked collaborator fails]
      when: [request]
      then: [expected error status and response body]
  - Validation: `<fieldName>` — [list of constraint violations to cover]
```

- `<TargetClass>` — the class the framework routes a request to (e.g., `WidgetController`), the component it
  renders, or the hook it mounts
- `<TestClass>` — the corresponding test class, per the conventions' mechanism for booting part of the framework
- `covers:` — the entry point it exposes, in one of four forms:
    - `<HTTP_METHOD> <path>` — an HTTP request (e.g., `POST /widgets`)
    - `<Class>.<method>()` — a trigger the framework fires, such as a message listener
    - `<Component>` — a component the framework renders (e.g., `<WidgetForm>`)
    - `<hook>()` — a hook the framework mounts (e.g., `useWidgetKeys()`)
- `mocks:` — what it hands the work to, mocked so that only the framework's own behaviour is under test: backticked
  names, comma-separated, or `none`. A callback a component is given counts as what it hands the work to.
- Sub-bullets — one scenario per group (Happy Path, Error Mapping, Validation); how groups are realized in test
  code and their names follow the module's conventions file

Each entry-point step boots only as much of the framework as that entry point needs, mocks what the class
delegates to, and enters **through the protocol** — an HTTP request, a published message, a fired schedule, a
render — never by calling the class's method directly. No real infrastructure past the framework.

**A component or hook step renders or mounts it and acts as the user does**: a click, a key, typed text. It never
sets the component's state directly. Which part of the component a scenario exercises is in its `when:` and its
group names, never in `covers:`.

Validation constraints come from the module's schema, not from guesses. This step owns the entry point's
validation matrix and its status-code contract; they are not repeated at system level. The same RED-phase rules
apply.

## TDD System Test Red Phase Step Format

Each item in the `TDD System Test Red Phase` section MUST follow this exact format:

```
- [ ] RS<nn> · `<SystemTestClass>` · covers: `<entry point>` · scenarios: AC01, AC04
  - Happy Path:
    - given: [preconditions]
      when: [request or invocation with valid data]
      then: [expected outcome]
  - Unhappy Path:
    - given: [condition]
      when: [request or invocation]
      then: [expected error outcome]
```

- `<SystemTestClass>` — the system test class to create (e.g., `CreateWidgetTest`, `ExportWidgetsTest`)
- `covers:` — the entry point under test, in one of two forms:
    - `<HTTP_METHOD> <path>` — where the entry point is an HTTP request (e.g., `POST /expenses`)
    - `<Class>.<method>()` — where the framework fires the entry point itself, such as a scheduled trigger or a
      message listener; the notation only names the entry point. The test makes the framework fire it and never
      calls the method itself.
- Sub-bullets — one scenario per group (Happy Path, Unhappy Path); how groups are realized in test code
  (e.g. nested test classes) and their names follow the module's conventions file; each line describes one test the
  sub-agent must write

Each step is the **RED phase** for system tests: write tests against the fully wired application, with **nothing
mocked** — using the module's API-level test client for the HTTP form, or inducing the framework's own trigger,
per the conventions, and awaiting the observable outcome. Tests are expected to **fail at runtime** while the
implementation is incomplete.
**No production implementation is done in this section.**

System steps are a **thin slice** (see
[The Four Test Types](#the-four-test-types--reference-not-a-section-of-the-plan)): per entry point, one
end-to-end happy path and a representative error path raised from deep in the stack. Do not list
field-validation scenarios here — those belong to the entry-point integration step. Only list scenarios not
yet covered by an existing system test class or already owned by another type.

## TDD Unit Green Phase Step Format

Each item in the `TDD Unit Green Phase` section MUST correspond 1-to-1 with an item from `TDD Unit Red Phase` and MUST
follow this exact format:

```
- [ ] GU<nn> · `<TargetClass>` · test: `<TestClass>` · after: GU<nn>, GU<nn>
```

- `<TargetClass>` — the production class to implement (same class as in the Red Phase step)
- `<TestClass>` — the test class whose tests must be green after this step
- `after:` (optional) — the IDs of other green-phase steps whose target classes this step's tests exercise as
  **real, unmocked collaborators** (e.g. a domain entity or value object the usecase's tests use directly while
  its methods are stubs owned by another unit step). The orchestrator will not start this step before those steps
  are done. Emit `after:` only for real dependencies — mocked collaborators never create one.

One step = one class. The step is complete when all tests in `<TestClass>` pass.

## TDD Integration Green Phase Step Format

Each item in the `TDD Integration Green Phase` section MUST correspond 1-to-1 with an item from
`TDD Integration Red Phase` and MUST follow this exact format:

```
- [ ] GI<nn> · `<TargetClass>` · test: `<TestClass>` · after: GU<nn>, GU<nn>
```

- `<TargetClass>` — the class to implement (same class as in the Integration Red Phase step)
- `<TestClass>` — the integration test class whose tests must be green after this step
- `after:` (optional) — the IDs of other green-phase steps whose classes sit on this one's real execution path.
  A mapper or a domain object implemented by another green step is a real dependency. Same rule as the unit
  format: only real, unmocked collaborators, never mocked ones.

One step = one class, in either variant; for an entry-point step the `covers:`/`mocks:` parts mirror the Red
Phase step. The step is complete when all tests in `<TestClass>` pass.

**Implement only the class the step names.** For an entry-point step that means the binding, the mapping, the
validation wiring and the error mapping — never what it delegates to, which has a green step of its own.

## TDD System Test Green Phase Step Format

Each item in the `TDD System Test Green Phase` section MUST correspond 1-to-1 with an item from
`TDD System Test Red Phase` and MUST follow this exact format:

```
- [ ] GS<nn> · `<SystemTestClass>` · covers: `<entry point>`
```

- `<SystemTestClass>` — the system test class to verify (same class as in the System Test Red Phase step)
- `covers:` — the entry point under test, in the same form (`<HTTP_METHOD> <path>` or `<Class>.<method>()`) as the
  System Test Red Phase step

One step = one system test class. The step is complete when all tests in `<SystemTestClass>` pass.
Fix implementation bugs **anywhere in the stack** as needed to make the test pass. **Never modify the test class.**

An entry point with its own integration step is already implemented before this section starts. One without —
a framework-fired trigger with no protocol behaviour of its own — is wired as part of making this step pass. Do
not add a separate checklist item for it.

## Performance Step Format

Each item in the `Performance` section — the first section of `Post-Implementation Steps` — MUST follow one of
these two formats. The first writes a test; the second reruns one that exists.

```
- [ ] PM<nn> · `<PerformanceTestClass>` · covers: `<entry point>` · scenarios: AC05
  - threshold: [the figure, its unit and the load, as the scenario's Then states them]
  - given: [the state and the load arranged]
    when: [the entry point is driven]
    then: [the measurement the threshold bounds]
```

- `<PerformanceTestClass>` — the performance test to write, in the tool the module's testing conventions name
- `covers:` — the entry point under measurement, in the same two forms as a system step
- `scenarios:` — the spec scenarios whose `Then:` is a measurement; one step per entry point
- `threshold:` — copied from the spec, never rounded and never restated

```
- [ ] PM<nn> · `<ExistingPerformanceTestClass>` · covers: `<entry point>` · rerun
```

- `<ExistingPerformanceTestClass>` — a performance test already in the tree; the threshold is the one it carries
- `rerun` — the step runs it and records the figure; no test is written and no scenario is listed

One step writes the test, or takes the existing one, and runs it once. The test carries the threshold in code,
so it is red past it like any other test. The step runs it the way the conventions say — the command, the
machine, the load — and reports the figure beside the threshold. **A missed threshold is a figure, not a
failure.** The step never tunes production code to reach it, and the pipeline never blocks on it.

A writing step exists only where the spec carries a measurable scenario **and** the conventions name a
performance tool. Where they say performance is not measured, the scenario gets no step and the plan carries a
coverage note instead (`plan-task`, **Step-by-Step Implementation Map**). Latency, throughput and memory are
measurements. Idempotency, a limit and a page size are behaviour, and belong to an ordinary integration or
system step.

A rerun step exists only where the plan's **Open Questions** carry the user's `yes` for that test
(`plan-task`, **Open Questions**). An unanswered or declined question adds no step. The section exists when
either kind of step does.
