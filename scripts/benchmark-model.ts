import { inferCall, outcomes } from '../server/local-call.js';
import { generateBall, initialState } from '../server/engine.js';
import { category } from '../server/commentary.js';
import assert from 'node:assert/strict';
const elapsed: number[] = [];
const kinds = new Set();
for (const roll of [0, 0.23, 0.51, 0.61, 0.68, 0.85, 0.92, 0.97, 0.99]) {
  const ball = generateBall(initialState(), elapsed.length + 1, () => roll);
  const kind = category(ball)!;
  kinds.add(kind);
  const start = Date.now();
  const line = await inferCall('/ipc/model.sock', ball, kind);
  elapsed.push(Date.now() - start);
  console.log(kind, elapsed.at(-1), line);
}
assert.equal(kinds.size, Object.keys(outcomes).length);
console.log('Mean ms', elapsed.reduce((a, b) => a + b, 0) / elapsed.length);
