import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { Store } from '../server/store.js';
import { GroqBudget, GroqProvider } from '../server/groq.js';
import { generateBall, initialState } from '../server/engine.js';

test('rolling caps survive restarts and reserve interactive requests', () => {
  const dir = mkdtempSync('/tmp/kbudget-');
  const path = dir + '/db';
  let store = new Store(path);
  try {
    let b = new GroqBudget(store);
    for (let i = 0; i < 12; i++) assert.ok(b.reserve(true, i * 600000));
    assert.equal(b.reserve(true, 6600000), false);
    for (let i = 0; i < 6; i++) {
      assert.ok(b.reserve('summary', (i + 11) * 600000));
      assert.equal(b.reserve('summary', (i + 11) * 600000 + 1), false);
    }
    assert.equal(b.reserve('summary', 18000000), false);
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
test('Groq loads the key dynamically, skips unattended work and cools down after rate limits', async () => {
  const dir = mkdtempSync('/tmp/kgroq-');
  const store = new Store(':memory:');
  const old = process.env.GROQ_KEY_FILE,
    fetchBefore = globalThis.fetch;
  process.env.GROQ_KEY_FILE = dir + '/key';
  let cloudCalls = 0,
    cloudFailed = false;
  const groq = new GroqProvider(store, () => false);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(JSON.parse(String(init?.body)).model, 'openai/gpt-oss-20b');
    cloudCalls++;
    return cloudFailed
      ? new Response('', { status: 429 })
      : Response.json({ choices: [{ message: { content: '{"intent":"top_scorer"}' } }] });
  };
  try {
    assert.equal(groq.configured, false);
    writeFileSync(dir + '/key', 'test-only');
    assert.equal(await groq.commentary(generateBall(initialState(), 1, () => 0.1)), null);
    assert.equal(cloudCalls, 0);
    assert.equal(await groq.plan('leading batter?'), 'top_scorer');
    cloudFailed = true;
    await assert.rejects(groq.moderate('Hello'));
    await assert.rejects(groq.moderate('Cooldown retry'), /Moderation unavailable/);
    assert.equal(await groq.plan('leader?'), null);
    assert.equal(cloudCalls, 2);
  } finally {
    globalThis.fetch = fetchBefore;
    if (old === undefined) delete process.env.GROQ_KEY_FILE;
    else process.env.GROQ_KEY_FILE = old;
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
