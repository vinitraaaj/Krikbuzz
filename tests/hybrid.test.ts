import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { Store } from '../server/store.js';
import { GroqBudget, Hybrid } from '../server/hybrid.js';
import { generateBall, initialState } from '../server/engine.js';

test('rolling caps survive restarts and reserve interactive requests', () => {
  const dir = mkdtempSync('/tmp/kbudget-');
  const path = dir + '/db';
  let store = new Store(path);
  try {
    let b = new GroqBudget(store);
    for (let i = 0; i < 18; i++) assert.ok(b.reserve(true, i * 600000));
    assert.equal(b.reserve(true, 18000000), false);
    store.close();
    store = new Store(path);
    b = new GroqBudget(store);
    for (let i = 0; i < 72; i++) assert.ok(b.reserve(false, 18000000 + 60000 * i));
    assert.equal(b.reserve(false, 24000000), false);
    assert.equal(b.reserve(false, 86400001), true);
    for (let i = 0; i < 4; i++) assert.ok(b.reserve(false, 90000000 + i));
    assert.ok(b.reserve(false, 90000009));
    assert.equal(b.reserve(false, 90000010), false);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('manual disconnect, stale socket, recovery and cloud errors use controlled fallbacks', async () => {
  const dir = mkdtempSync('/tmp/khybrid-');
  const store = new Store(':memory:');
  const old = process.env.GROQ_KEY_FILE,
    fetchBefore = globalThis.fetch;
  process.env.GROQ_KEY_FILE = dir + '/key';
  let online = false,
    broken = false,
    cloudCalls = 0,
    cloudFailed = false;
  const local = {
    get configured() {
      return online;
    },
    async plan() {
      if (broken) throw Error();
      return 'score';
    },
    async moderate() {
      return false;
    },
    async commentary() {
      return null;
    },
    async summary() {
      return null;
    },
  };
  const hybrid = new Hybrid(store, () => false, local);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(JSON.parse(String(init?.body)).model, 'openai/gpt-oss-20b');
    cloudCalls++;
    return cloudFailed
      ? new Response('', { status: 429 })
      : Response.json({ choices: [{ message: { content: '{"intent":"top_scorer"}' } }] });
  };
  try {
    assert.equal(hybrid.configured, false);
    writeFileSync(dir + '/key', 'test-only');
    assert.equal(await hybrid.commentary(generateBall(initialState(), 1, () => 0.1)), null);
    assert.equal(cloudCalls, 0);
    assert.equal(await hybrid.plan('leading batter?'), 'top_scorer');
    online = true;
    assert.equal(await hybrid.plan('score?'), 'score');
    assert.equal(await hybrid.moderate('Hello'), false);
    assert.equal(cloudCalls, 1);
    broken = true;
    assert.equal(await hybrid.plan('leader?'), 'top_scorer');
    cloudFailed = true;
    await assert.rejects(hybrid.moderate('Hello'));
    assert.equal(await hybrid.plan('leader?'), null);
    assert.equal(cloudCalls, 3);
  } finally {
    globalThis.fetch = fetchBefore;
    if (old === undefined) delete process.env.GROQ_KEY_FILE;
    else process.env.GROQ_KEY_FILE = old;
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
