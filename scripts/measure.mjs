// node --import tsx scripts/measure.mjs [live|local] [clients]
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.ts';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
const live = process.argv[2] === 'live',
  n = Number(process.argv[3] || 50);
assert.ok((live ? [50] : [1, 10, 50, 100, 250, 500]).includes(n));
process.env.BIND_HOST = '127.0.0.1';
const app = live ? null : await createApp({ dbPath: ':memory:', simulate: false, seedBalls: 75 });
const base = live
  ? 'https://krikbuzz.129.154.242.239.sslip.io'
  : 'http://127.0.0.1:' + (await app.start(0));
const lag = monitorEventLoopDelay();
lag.enable();
const start = Date.now(),
  clocks = [],
  clients = [];
let errors = 0,
  closed = 0,
  duplicates = 0,
  unordered = 0,
  invalid = 0,
  bytes = 0;
try {
  for (let i = 0; i < 7; i++) {
    const a = Date.now(),
      r = await fetch(base + '/api/health'),
      b = Date.now();
    assert.equal((await r.json()).status, 'ok');
    assert.ok(r.headers.has('x-server-time'));
    clocks.push([b - a, Number(r.headers.get('x-server-time')) - (a + b) / 2]);
  }
  const [rtt, offset] = clocks.sort((a, b) => a[0] - b[0])[0];
  const head = async () => (await (await fetch(base + '/api/matches/demo')).json()).match.lastSeq;
  const cut = await head();
  const wait = async (f) => {
    let t = Date.now();
    while (!f() && Date.now() - t < 24000 && !errors && !closed) await delay(20);
  };
  for (let i = 0; i < n; i++) {
    const since = cut - (i === 0 ? 70 : (i % 3) + 1),
      ws = new WebSocket(base.replace('http', 'ws') + '/ws?matchId=demo&since=' + since);
    const c = { ws, seq: since, ready: false, times: new Map() };
    clients.push(c);
    ws.on('error', () => errors++)
      .on('close', () => closed++)
      .on('message', (raw) => {
        const now = Date.now(),
          m = JSON.parse(raw);
        if (m.type === 'replay_complete') {
          if (m.seq !== c.seq) invalid++;
          c.ready = true;
        }
        if (m.type !== 'ball') return;
        if (!Number.isSafeInteger(m.seq) || m.seq !== m.ball.seq) invalid++;
        if (m.seq === c.seq || c.times.has(m.seq)) duplicates++;
        else if (m.seq !== c.seq + 1) unordered++;
        c.seq = m.seq;
        if (c.ready) {
          c.times.set(m.seq, now + offset - Date.parse(m.ball.createdAt));
          bytes += raw.length;
        }
      });
    if (i % 25 === 24) await delay(50);
  }
  await wait(() => clients.every((c) => c.ready));
  const first = (await head()) + 1;
  const seq = Array.from({ length: 5 }, (_, i) => first + i);
  if (app)
    for (let i = 0; i < seq.length; i++) {
      app.tick();
      await delay(250);
    }
  await wait(() => clients.every((c) => c.seq >= first + 4));
  const last = await head();
  const samples = clients.map((c) => seq.map((s) => c.times.get(s) ?? null)),
    times = samples
      .flat()
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
  const pct = (p) => times[Math.ceil(times.length * p) - 1];
  const late = times.filter((t) => t > 1000).length;
  console.log(
    JSON.stringify({
      base,
      n,
      connected: clients.filter((c) => c.ready).length,
      seq,
      last,
      expected: n * 5,
      actual: times.length,
      success: (100 * times.length) / (n * 5),
      missing: n * 5 - times.length,
      duplicates,
      unordered,
      invalid,
      errors,
      closed,
      late,
      min: times[0],
      avg: times.reduce((a, b) => a + b, 0) / times.length,
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      max: pct(1),
      ms: Date.now() - start,
      bytesPerBall: bytes / clients.reduce((a, c) => a + c.times.size, 0),
      rtt,
      offset,
      healthMs: clocks.map((x) => x[0]),
      runnerRSS: process.memoryUsage().rss,
      runnerLagMaxMs: lag.max / 1e6,
      samples,
    }),
  );
  assert.ok(
    last >= first + 4 &&
      times.length === n * 5 &&
      times[0] >= -rtt &&
      !(errors + closed + invalid + duplicates + unordered + late),
  );
} finally {
  lag.disable();
  clients.forEach((c) => c.ws.terminate());
  await app?.close();
}
