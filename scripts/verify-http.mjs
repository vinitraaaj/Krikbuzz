import assert from 'node:assert/strict';
const base = 'https://krikbuzz.129.154.242.239.sslip.io/api',
  m = '/matches/demo/';
async function request(path, status, data, token) {
  const r = await fetch(base + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  console.log(path, r.status);
  assert.equal(r.status, status);
  if (status === 204) return;
  assert.match(r.headers.get('content-type'), /application\/json/);
  return r.json();
}
assert.deepEqual(await request('/health', 200), { status: 'ok' });
const signup = {
  email: crypto.randomUUID() + '@example.invalid',
  name: 'Review fan',
  password: crypto.randomUUID(),
};
const account = await request('/auth/signup', 201, signup);
assert.equal(account.user.role, 'fan');
const { token, user } = await request('/auth/login', 200, {
  email: signup.email,
  password: signup.password,
});
assert.ok(token && user.id === account.user.id);
const demo = await request('/auth/login', 200, {
  email: 'fan@krikbuzz.local',
  password: 'Matchday2026!',
});
assert.equal(demo.user.role, 'fan');
await request(m + 'simulate', 401, {});
await request(m + 'simulate', 403, {}, token);
await request(m + 'chat', 401, { text: 'test' });
await request(m + 'chat', 400, { text: '' }, token);
await request(m + 'chat', 422, { text: 'idiot' }, token);
const { innings, over } = await request(m + 'predictions', 200);
const pick = { innings, over, bucket: '6-10' };
await request(m + 'predictions', 201, pick, token);
await request(m + 'predictions', 409, pick, token);
for (const t of [account.token, token, demo.token]) await request('/auth/logout', 204, {}, t);
for (let i = 0; i < 48; i++) {
  const row = (await request(m + 'leaderboard', 200)).entries.find((x) => x.userId === user.id);
  if (row) {
    console.log('points', row.points);
    break;
  }
  await new Promise((r) => setTimeout(r, 3000));
  if (i === 47) throw Error('No ranking observed');
}
