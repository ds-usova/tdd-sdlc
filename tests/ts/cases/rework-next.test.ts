// rework next: which steps of a steps file can be spawned now, and in which wave. Each test writes its own
// steps file over a copy of tests/fixtures/rework/good.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { fixture, sdlc } from '../helpers.ts';

const SF = 'docs/3-widget/mod/steps.md';

/** A copy of the sound rework whose steps file holds `body` under its Steps heading. */
function withSteps(body: string): string {
  const dir = fixture('rework/good');
  writeFileSync(`${dir}/${SF}`, `# Steps: mod

**Format:** 2
**Affected Module:** \`mod\`

## Steps

${body}`);
  return dir;
}

const next = (dir: string) => sdlc(dir, 'rework', 'next', SF);

const TESTS_WAVE = `- [x] WK01 · tests · make the shared module
  - test-files:
    - \`test/Shared.java\`
  - survives: x · \`A\`

- [ ] WK02 · tests · point A at it
  - test-files:
    - \`test/A.java\`
  - needs: WK01
  - survives: x · \`A\`

- [ ] WK03 · inline · inline the helper
  - files:
    - \`src/H.java\`
  - runs: \`HTest\`

- [ ] WK04 · tests · point B at it
  - test-files:
    - \`test/B.java\`
  - needs: WK01
  - survives: x · \`B\`

- [ ] WK05 · tests · point C at A's helper
  - test-files:
    - \`test/C.java\`
  - needs: WK02
  - survives: x · \`C\`
`;

/** TESTS_WAVE with the inline step ticked, so nothing of another kind stands between the tests steps. */
const TESTS_ONLY = TESTS_WAVE.replace('- [ ] WK03', '- [x] WK03');

test('next lists every tests step whose needs are ticked as one wave', () => {
  const r = next(withSteps(TESTS_ONLY));
  assert.equal(r.code, 0);
  assert.match(r.out, /^wave: tests\nWK02 · tests · point A at it\nWK04 · tests · point B at it\n/);
});

test('a tests wave stops at the next ready step of another kind', () => {
  const r = next(withSteps(TESTS_WAVE));
  assert.match(r.out, /^wave: tests\nWK02 · tests · point A at it\n/);
  assert.doesNotMatch(r.out, /WK03|WK04 ·/);
});

test('a tests wave passes a step of another kind that still waits', () => {
  const r = next(withSteps(TESTS_WAVE.replace('  - runs: `HTest`', '  - runs: `HTest`\n  - needs: WK05')));
  assert.match(r.out, /^wave: tests\nWK02 · tests · point A at it\nWK04 · tests · point B at it\n/);
});

test('next holds a step that shares a path with an earlier one back for the next wave', () => {
  const r = next(withSteps(TESTS_ONLY.replace('`test/B.java`', '`test/A.java`')));
  assert.match(r.out, /^wave: tests\nWK02 · tests · point A at it\n/);
  assert.match(r.out, /^ {2}\(next wave\) WK04 shares test\/A\.java with WK02$/m);
});

test('next names what a waiting step waits on', () => {
  assert.match(next(withSteps(TESTS_WAVE)).out, /\(waiting\) WK05 after WK02/);
});

test('next lists a step of any other kind alone', () => {
  const r = next(withSteps(TESTS_WAVE.replace('- [ ] WK02', '- [x] WK02')));
  assert.equal(r.out.trim(), 'wave: alone\nWK03 · inline · inline the helper');
});

const STUBS = `- [ ] WK01 · stabilize · stub Parser
  - files:
    - \`src/Parser.java\`

- [ ] WK02 · stabilize · stub Lexer
  - files:
    - \`src/Lexer.java\`

- [ ] WK03 · stabilize · a plain setting
  - files:
    - \`build.gradle\`

- [ ] WK04 · copy · fill Parser
  - files:
    - \`src/Parser.java\`
  - from: \`src/A.java\` · 1-10
  - cover: none
  - needs: WK01

- [ ] WK05 · copy · fill Lexer
  - files:
    - \`src/Lexer.java\`
  - from: \`src/A.java\` · 11-20
  - cover: none
  - needs: WK02
`;

test('next lists the stubs copies need as one wave, without a plain stabilize', () => {
  const r = next(withSteps(STUBS));
  assert.match(r.out, /^wave: stubs\nWK01 · stabilize · stub Parser\nWK02 · stabilize · stub Lexer\n/);
});

test('next lists the copies once their stubs are ticked', () => {
  const r = next(withSteps(STUBS.replace('- [ ] WK01', '- [x] WK01').replace('- [ ] WK02', '- [x] WK02')));
  assert.equal(r.out.trim(), 'wave: alone\nWK03 · stabilize · a plain setting');
  const r2 = next(withSteps(STUBS.replace('- [ ] WK01', '- [x] WK01').replace('- [ ] WK02', '- [x] WK02')
    .replace('- [ ] WK03', '- [x] WK03')));
  assert.equal(r2.out.trim(), 'wave: copies\nWK04 · copy · fill Parser\nWK05 · copy · fill Lexer');
});

test('next says nothing is eligible when every open step waits, and marks an abandoned need', () => {
  const r = next(withSteps(`- [ ] WK01 · inline · abandoned — gone
  - files:
    - \`src/D.java\`
  - runs: \`DTest\`

- [ ] WK02 · tests · after it
  - test-files:
    - \`test/A.java\`
  - needs: WK01
  - survives: x · \`A\`
`));
  assert.equal(r.code, 0);
  assert.equal(r.out.trim(), `nothing eligible - every open step waits on another
  (waiting) WK02 after WK01 (abandoned)`);
});

test('next counts a need in shared/steps.md as met', () => {
  const r = next(withSteps(`- [ ] WK01 · tests · after the seam
  - test-files:
    - \`test/A.java\`
  - needs: shared/steps.md · WK01
  - survives: x · \`A\`
`));
  assert.equal(r.out.trim(), 'wave: tests\nWK01 · tests · after the seam');
});

test('next says so when every step is done', () => {
  const r = next(withSteps(TESTS_WAVE.replace(/- \[ \]/g, '- [x]')));
  assert.equal(r.out.trim(), 'every step is ticked or abandoned');
});

test('next takes no IDs', () => {
  const r = sdlc(withSteps(TESTS_WAVE), 'rework', 'next', 'WK02', SF);
  assert.equal(r.code, 2);
});
