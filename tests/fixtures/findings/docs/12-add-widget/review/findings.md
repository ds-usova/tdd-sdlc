# Review: Add a widget

**1 bug, 1 refactoring candidate open.**

## Bug

**`api` — an empty name is accepted**

- **Given** a create request with an empty name
- **When** the request is submitted
- **Then** validation rejects it
- **Actual** a widget is created
- **Test** `CreateWidgetTest#rejectsEmptyName`, disabled
- **Fix** validate the command · `src/CreateWidget.java`

## Refactoring candidate

| # | Status | module | what | why |
|---|--------|--------|------|-----|
| RX01 | open | `api` | share validation | all 4 commands repeat the same checks |
