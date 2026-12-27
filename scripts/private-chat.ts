import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import { GroqProvider } from '../server/groq.js';
import { locallyAbusive } from '../server/ai.js';
assert(
  !existsSync('/app/server.mjs') && !process.env.COMMENTARY_SOCKET,
  'Use a separate memory-limited test container without the production release or model mount',
);
// Use only the real quota ledger. All users, sessions and chat live in memory.
assert.ok(process.env.DATABASE_PATH && process.env.GROQ_KEY_FILE);
const ledger = new Store(process.env.DATABASE_PATH);
process.env.BIND_HOST = '127.0.0.1';
process.env.ADMIN_EMAIL = 'director@test.invalid';
process.env.ADMIN_PASSWORD = randomUUID();
const app = await createApp({
  dbPath: ':memory:',
  simulate: false,
  seedBalls: 0,
  llm: new GroqProvider(ledger, () => false),
});
const base = 'http://127.0.0.1:' + (await app.start(0));
const path = '/api/matches/demo/';
const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?matchId=demo&since=0');
const seen: string[] = [];
ws.on('message', (data) => {
  const m = JSON.parse(data.toString());
  if (m.type === 'chat') seen.push(m.message.text);
});
async function post(route: string, body: unknown, status: number, token = '') {
  const res = await fetch(base + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  console.log(route, res.status);
  assert.equal(res.status, status);
  return res.json() as Promise<{ token: string; user: { role: string } }>;
}
try {
  await once(ws, 'open');
  const login = { email: 'fan@test.invalid', password: randomUUID() };
  const created = await post(
    '/api/auth/signup',
    { ...login, role: 'admin', name: 'Private fan' },
    201,
  );
  assert.equal(created.user.role, 'fan');
  const { token } = await post('/api/auth/login', login, 200);
  await post(path + 'simulate', {}, 401);
  await post(path + 'simulate', {}, 403, token);
  const director = await post(
    '/api/auth/login',
    { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
    200,
  );
  await post(path + 'simulate', {}, 200, director.token);
  const blocked = 'Your family should be ashamed of you, loser.';
  assert.equal(locallyAbusive(blocked), false);
  await post(path + 'chat', { text: blocked }, 422, token);
  const praise = 'Love the timing on that boundary';
  await post(path + 'chat', { text: praise }, 201, token);
  for (let i = 0; i < 3; i++) await post(path + 'chat', { text: 'idiot' }, 422, token);
  await post(path + 'chat', { text: 'sixth attempt' }, 429, token);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(seen, [praise]);
  assert.deepEqual(
    app.store.chats().map((m) => m.text),
    [praise],
  );
  console.log('Only the permitted comment reached storage and WebSocket');
} finally {
  ws.terminate();
  await app.close();
  ledger.close();
}
