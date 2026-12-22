import { inferBatch, outcomes } from '../server/local-call.js';
import { generateBall, initialState } from '../server/engine.js';
import { category } from '../server/commentary.js';
import assert from 'node:assert/strict';
const items = [0, 0.23, 0.51, 0.61, 0.68, 0.85, 0.92, 0.97, 0.99].map((roll, i) => {
  const ball = generateBall(initialState(), i + 1, () => roll);
  return { ball, kind: category(ball)! };
});
assert.equal(new Set(items.map((i) => i.kind)).size, Object.keys(outcomes).length);
const start = Date.now();
const lines = await inferBatch('/ipc/model.sock', items);
console.log(Date.now() - start, 'ms', lines);
