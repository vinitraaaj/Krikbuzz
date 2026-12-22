import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateVAPIDKeys, generateRequestDetails } from 'web-push';
import { Store } from '../server/store.js';
import { WicketPush, subscription } from '../server/push.js';
import { initialState, generateBall } from '../server/engine.js';
const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/test',
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
};
test('Web Push accepts browser services only and rejects arbitrary destinations', () => {
  assert.ok(subscription.safeParse(sub).success);
  for (const endpoint of [
    'https://localhost/test',
    'https://fcm.googleapis.com.example.com/test',
    'https://example.com/test',
    'http://fcm.googleapis.com/test',
    'https://fcm.googleapis.com:8080/test',
  ])
    assert.equal(subscription.safeParse({ ...sub, endpoint }).success, false);
});
test('only wickets send encrypted notifications, opt-out and expired subscriptions stop them', async () => {
  const store = new Store(':memory:');
  const wicket = generateBall(initialState(), 1, () => 0.93);
  let calls = 0;
  const push = new WicketPush(store, undefined, async (s, payload, opts) => {
    const details = generateRequestDetails(s, String(payload), opts);
    assert.ok(details.body && !details.body.toString().includes(wicket.batterName));
    assert.equal(JSON.parse(String(payload)).seq, wicket.seq);
    calls++;
    return { statusCode: 201, headers: {}, body: '' };
  });
  push.add(sub);
  push.add(sub);
  await push.deliver(generateBall(initialState(), 1, () => 0.1));
  assert.equal(calls, 0);
  await push.deliver(wicket);
  assert.equal(calls, 1);
  push.remove(sub);
  await push.deliver(wicket);
  assert.equal(calls, 1);
  push.add(sub);
  store.db.exec('UPDATE wicket_push SET expires=0');
  await push.deliver(wicket);
  assert.equal(calls, 1);
  assert.equal(push.expiry(sub), 0);
  store.close();
});
test('VAPID identity and registrations survive restart and gone endpoints are pruned', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kb-push-'));
  try {
    const file = join(dir, 'secret');
    const path = join(dir, 'db');
    let store = new Store(path);
    const first = new WicketPush(store, file);
    first.add(sub);
    store.close();
    store = new Store(path);
    const next = new WicketPush(store, file, async () => {
      throw { statusCode: 410 };
    });
    assert.equal(next.publicKey, first.publicKey);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(next.expiry(sub) > Date.now());
    await next.deliver(generateBall(initialState(), 1, () => 0.93));
    assert.equal(next.expiry(sub), 0);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
