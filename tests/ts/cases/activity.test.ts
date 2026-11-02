// The activity page per workflow: tests/tools/activity-render.js runs the page's own script over each flow's
// data.json under a minimal DOM and prints what it rendered. The golden beside the data is that outline.
// tests/fixtures/activity/README.md lists the flows. UPDATE_GOLDEN=1 rewrites the goldens.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TESTS } from '../helpers.ts';

const TEMPLATE = join(ROOT, 'plugin/scripts/cost/activity-template.html');
const RENDER = join(TESTS, 'tools/activity-render.js');
const FX = join(TESTS, 'fixtures/activity');

/** The page's outline for one flow, and whatever the renderer printed on stderr. */
function render(flow: string): { out: string; err: string } {
  const r = spawnSync(process.execPath, [RENDER, TEMPLATE, join(FX, flow, 'data.json')],
    { encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } });
  return { out: r.stdout, err: r.stderr };
}

const pages: { [flow: string]: string } = {};

for (const flow of ['implement-plan', 'rework']) {
  const { out, err } = render(flow);
  pages[flow] = out;
  test(`the ${flow} page renders without an error`, () => assert.equal(err.replace(/\n+$/, ''), ''));
  test(`the ${flow} page matches its golden`, () => {
    const golden = join(FX, flow, 'page.golden.txt');
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(golden, out);
    assert.equal(out, readFileSync(golden, 'utf8'));
  });
}

const rework = pages.rework as string;

// The no-match below passes on an empty page too, so the page has to have rendered something first.
test('the rework page rendered rows', () => assert.match(rework, /span.name-main/));
test("a rework's steps have their own phase", () => assert.match(rework, /span.name-main "Rework steps"/));
test('each rework step is its own row', () => assert.match(rework, /span.name-main "WK06"/));
test('one bundled agent makes both copies', () => assert.match(rework, /span.name-main "WK03 WK04"/));
test('a cover wave between steps is not a return', () => assert.doesNotMatch(rework, /return-mark/));
test('a step escalated after its retries is named', () => {
  assert.match(rework, /Escalated to Opus 5 \| Rework step · WK05/);
});
