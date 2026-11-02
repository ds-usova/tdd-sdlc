# Steps: mod

**Format:** 2
**Affected Module:** `mod`
**Rework:** [Widget rework](../rework.md)

## Steps

- [ ] WK01 · extract · move the parser into Parser
  - files:
    - `src/A.java`
    - `src/Parser.java`
  - test-files:
    - `test/ParserTest.java`
  - frozen: `ATest`
  - cover: `ParserTest` · given an empty input, when parsed, then nothing is returned
  - model: executing
  - checkpoint: most of the module calls the parser

- [x] WK02 · tests · split the parser tests
  - test-files:
    - `test/ParserTest.java`
  - survives: an empty input · `Parser`

- [ ] WK03 · pin · enforce the layering rule
  - test-files:
    - `test/ArchTest.java`
  - needs: WK02
  - proves: removing the rule fails ArchTest

- [ ] WK04 · inline · abandoned — the caller is gone
  - files:
    - `src/D.java`
  - runs: `DTest`

## Open Questions

- **OQ01:** keep the old name?
  - A: yes
