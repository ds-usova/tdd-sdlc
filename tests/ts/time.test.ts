// Moments as the scripts write them: the machine's offset from UTC, as `date +%z` prints it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offsetOf } from '../../plugin/scripts/src/core/time.ts';

/** A moment on a machine whose zone is `minutes` behind UTC, as Date.getTimezoneOffset counts them. */
class InZone extends Date {
  readonly minutes: number;
  constructor(minutes: number) {
    super('2026-09-08T14:00:00Z');
    this.minutes = minutes;
  }
  override getTimezoneOffset(): number {
    return this.minutes;
  }
}

test('the offset is a sign, two digits of hours and two of minutes', () => {
  const cases: [number, string][] = [[0, '+0000'], [-120, '+0200'], [300, '-0500'], [-330, '+0530'], [210, '-0330'],
    [-345, '+0545'], [-840, '+1400'], [720, '-1200']];
  for (const [minutes, want] of cases) assert.equal(offsetOf(new InZone(minutes)), want, `${minutes} minutes`);
});
