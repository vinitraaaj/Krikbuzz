import assert from 'node:assert/strict';
import test from 'node:test';
import { simulatorInterval } from '../shared/cadence.js';

test('an existing three-second VPS setting leaves room for scheduling jitter', () => {
  assert.equal(simulatorInterval(3000), 2600);
  assert.equal(simulatorInterval(5000), 2600);
  assert.equal(simulatorInterval(50), 50);
  for (const invalid of [0, -1, NaN, Infinity]) assert.throws(() => simulatorInterval(invalid));
});
