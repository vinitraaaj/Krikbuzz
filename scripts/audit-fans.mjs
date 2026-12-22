import assert from 'node:assert/strict';
const base = 'https://krikbuzz.129.154.242.239.sslip.io/api';
const route = '/matches/demo';
const get = async (path) => {
  const response = await fetch(base + path);
  assert.equal(response.status, 200);
  return response.json();
};
const clock = [];
for (let i = 0; i < 7; i++) {
  let t = Date.now(),
    r = await fetch(base + '/health'),
    t2 = Date.now();
  clock.push([t2 - t, Number(r.headers.get('x-server-time')) - (t + t2) / 2]);
  await r.text();
}
const [rtt, offset] = clock.sort((a, b) => a[0] - b[0])[0];
assert.ok(Number.isFinite(offset));
const cut = (await get(route)).match.lastSeq;
let clients = [];
function client(seq) {
  const c = {
    ws: new WebSocket(
      base.replace('https', 'wss').replace('/api', '') + '/ws?matchId=demo&since=' + seq,
    ),
    cursor: seq,
    replay: true,
    received: [],
    live: [],
    node: '',
  };
  c.ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'hello') c.node = msg.hubId || 'unlabelled';
    if (msg.type === 'replay_complete') {
      assert.equal(msg.seq, c.cursor);
      c.replay = false;
    }
    if (msg.type !== 'ball') return;
    assert.equal(msg.seq, ++c.cursor);
    assert.equal(msg.ball.seq, msg.seq);
    assert.ok(msg.ball.commentary?.trim());
    c.received.push(msg.seq);
    if (!c.replay) c.live.push([msg.seq, Date.now() + offset - Date.parse(msg.ball.createdAt)]);
  };
  return c;
}
const wait = async (fn) => {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > 40000) throw Error('Timeout');
    await new Promise((r) => setTimeout(r, 50));
  }
};
try {
  clients = Array.from({ length: 50 }, () => client(cut - 4));
  await wait(() => clients.every((c) => !c.replay));
  const start = Math.max(...clients.map((c) => c.cursor));
  await wait(() => clients.every((c) => c.cursor >= start + 5));
  const elapsed = clients
    .flatMap((c) => c.live.filter(([id]) => id > start && id <= start + 5).map((x) => x[1]))
    .sort((a, b) => a - b);
  assert.equal(elapsed.length, 250);
  assert.ok(elapsed[0] >= -rtt);
  console.log(
    'common live frames',
    elapsed.length,
    'seq',
    start + 1,
    start + 5,
    'p50 p95 max',
    elapsed[125],
    elapsed[237],
    elapsed[249],
    'RTT',
    rtt,
    'hubs',
    clients.reduce((a, c) => ({ ...a, [c.node]: (a[c.node] || 0) + 1 }), {}),
  );
  assert.ok(elapsed.at(-1) < 1000);
  const lost = clients.pop();
  lost.ws.close();
  await wait(() => clients[0].cursor >= lost.cursor + 2);
  const back = client(lost.cursor);
  clients.push(back);
  await wait(() => back.live.length > 0);
  assert.deepEqual(
    back.received.slice(0, 3),
    [1, 2, 3].map((i) => lost.cursor + i),
  );
  const { balls } = await get(route + '/balls?since=' + cut);
  assert.ok(balls.every((b, i) => b.seq === cut + i + 1));
  console.log('reconnected', back.received, 'REST', balls.length);
} finally {
  clients.forEach((c) => c.ws.close());
}
