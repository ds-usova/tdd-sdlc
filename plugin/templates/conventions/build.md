# [Conventions](../conventions.md) > Build

The exact commands that compile, test, and check this module. Every command is copy-pasteable and states where it
runs from.

- Run commands from: `<the repository root, or the module root — say which; every command below assumes it>`

## Commands

- Compile / type-check: `<e.g. ./gradlew :widget-service:compileJava compileTestJava, npx tsc --noEmit>`
- Run a single test class: `<a command or repository-owned wrapper, e.g. ./scripts/test-one WidgetTest>`.
  It exits 0 only when the selector finds the class, at least one test runs, and none fail or skip.
- Run the full test suite: `<e.g. ./gradlew :widget-service:test>`
- Run several test classes in one call: `<how the command above takes more than one — e.g. repeat --tests,
  pass several paths; or "one call per class">`
- Run the architecture-enforcement check: `<e.g. ./gradlew :widget-service:test --tests "com.example.architecture.*">`
- Format: `<e.g. ./gradlew :widget-service:spotlessApply; or "none — no formatter configured">`
- Contract codegen: `<e.g. ./gradlew :widget-service:openApiGenerate; or "n/a">`
- Coverage guardrail: `<the command and the minimum it enforces — e.g.
  ./gradlew :widget-service:jacocoTestCoverageVerification, 80% line coverage; or "none">`
- Before a commit: `<what runs over the tree before any commit, in order — e.g. the formatter, then the linter;
  or "nothing">`

## Reading a Run

`<what the output means and where the detail lives — the verdict to trust, the report or log file to open on a
failure, and anything that must not be done, such as reading a raw build log instead of the summary. If runs go
through a wrapper script, name it and link its documentation.>`

## Module Facts

`<what a command needs to name this module — its project path or package root, its architecture-test class, and
any task only this module has.>`

## Dependencies

- Manifest: `<the file that declares versions — e.g. gradle.properties + build.gradle, package.json>`
- Lock file (pins the resolved versions of every transitive dependency): `<the file and the command that regenerates it — e.g. package-lock.json via npm install; or "none">`
- Outdated versions: `<the command that lists them — e.g. npm outdated, ./gradlew dependencyUpdates; or "none — read the manifest against the registry">`
- Vulnerabilities (CVE scanner for dependencies): `<the scanner and how it runs — e.g. npm audit, pip-audit,
  ./gradlew dependencyCheckAnalyze (OWASP dependency-check); or "none — no scanner configured">`
- Routine upgrades: `<which versions move without a decision — e.g. "patch and minor; a major is its own task"; or "any">`
- Minimum release age: `<how old a release must be before it is proposed — e.g. 7 days; or "any">`
- Lock-file integrity: `<the command that checks the lock file against its recorded hashes — e.g. npm ci,
  pip install --require-hashes -r requirements.txt; or "none">`
- Pinned on purpose: `<versions held back and why, one line each — e.g. kafka-clients 3.9.0, Debezium 3.1.1 needs it; or "none">`
- Custom flow: `<a script or documented order that upgrades this module's dependencies; or "none">`

## Docker / Local Runtime

`<what has to be running for the tests or the app to work locally, and the command that starts it; or "nothing">`
