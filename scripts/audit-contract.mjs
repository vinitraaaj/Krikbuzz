import assert from 'node:assert/strict';
const api = 'https://krikbuzz.129.154.242.239.sslip.io/api';
async function get(path, status = 200) {
  const r = await fetch(api + path, { signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, status, path);
  return r.json();
}
assert.deepEqual(await get('/health'), { status: 'ok' });
const root = '/matches/demo';
const demo = (await get('/matches')).matches.find((m) => m.id === 'demo');
assert.ok(demo && demo.lastSeq >= 2);
await get('/matches/unknown', 404);
await get(root + '/balls?since=-1', 400);
assert.ok(Array.isArray((await get(root + '/leaderboard')).entries));
const start = Number(process.env.AFTER_SEQ ?? Math.max(0, demo.lastSeq - 300));
assert.ok(Number.isSafeInteger(start) && start >= 0 && demo.lastSeq - start >= 2);
const { balls } = await get(root + '/balls?since=' + start);
assert.ok(balls.length >= demo.lastSeq - start);
const gaps = [];
for (const [i, b] of balls.entries()) {
  assert.equal(b.seq, start + i + 1);
  if (i) gaps.push(Date.parse(b.createdAt) - Date.parse(balls[i - 1].createdAt));
}
assert.ok(gaps.every(Number.isFinite));
const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
gaps.sort((a, b) => a - b);
console.log({
  first: balls[0].seq,
  last: balls.at(-1).seq,
  meanMs: mean,
  p95Ms: gaps[Math.floor(gaps.length * 0.95)],
  maxMs: gaps.at(-1),
  over3000ms: gaps.filter((g) => g > 3000).length,
});
assert.ok(gaps.at(-1) <= 3000, 'At least one stored delivery gap exceeded 3000 ms');
