# activity fixtures

`tests/ts/cases/activity.test.ts` renders the activity page once per workflow. Each directory holds the page's input,
`data.json`, in the shape `cost.sh report` embeds, and `page.golden.txt`, what the page rendered from it as
`tests/tools/activity-render.js` prints it. `UPDATE_GOLDEN=1` rewrites the goldens.

| Directory        | The run it shows                                                                              |
|------------------|-----------------------------------------------------------------------------------------------|
| `implement-plan` | the cost fixture's run: two module plans, red and green waves, a return, a parentless step    |
| `rework`         | one module: two stubs, one bundled red agent and one bundled move agent for two copies, a     |
|                  | switch retried and escalated, an inline step, the orchestrator verifying, the refactor round  |

`implement-plan/data.json` is the data embedded in `tests/fixtures/cost/activity.golden.html`. The rework data
is written by hand; its times and costs are made up.
