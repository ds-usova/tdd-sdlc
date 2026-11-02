// The Node floor: which versions are too old, and what a call on one prints instead of running.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeTooOld, refuseOldNode } from '../../plugin/scripts/src/core/node-floor.ts';

for (const version of ['18.19.0', '16.20.2', '19.9.0', '4.0.0']) {
  test(`node ${version} is too old`, () => assert.equal(nodeTooOld(version), true));
}

for (const version of ['20.0.0', '20.19.4', '22.18.0', '24.1.0', '100.0.0']) {
  test(`node ${version} is not too old`, () => assert.equal(nodeTooOld(version), false));
}

test('a version that names no major is not too old', () => assert.equal(nodeTooOld('nightly'), false));

test('a script on node 18 is refused with exit 127 and both versions named', () => {
  assert.deepEqual(refuseOldNode(['plan', 'status'], '18.19.0'),
    { line: 'plan.sh needs Node.js 20 or later, found 18.19.0', code: 127 });
});

test('a hook on node 18 exits 0, decides nothing and says why in one line naming the hook', () => {
  assert.deepEqual(refuseOldNode(['hook', 'map-session-to-task'], '18.19.0'),
    { line: 'tdd-sdlc: the map-session-to-task hook needs Node.js 20 or later, found 18.19.0, and decided nothing',
      code: 0 });
});

test('a call on node 20 is not refused', () => {
  assert.equal(refuseOldNode(['plan', 'status'], '20.0.0'), null);
  assert.equal(refuseOldNode(['hook', 'map-session-to-task'], '20.0.0'), null);
});
