import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

/** Run against the actual submission URL, never a mocked feed. */
const origin = (process.env.TARGET_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const count = Number(process.env.CLIENTS ?? 50);
const deliveries = Number(process.env.DELIVERIES ?? 5);
const timeoutMs = Number(process.env.LOAD_TIMEOUT_MS ?? 60000);
const samples: { offset: number; rtt: number }[] = [];
for (let i = 0; i < 5; i++) {
  const before = Date.now();
  const response = await fetch(`${origin}/api/health`);
  assert.equal(response.status, 200, 'health endpoint works');
  const after = Date.now();
  const timestamp = response.headers.get('x-server-time');
  if (timestamp) {
    const serverTime = Number.isNaN(Number(timestamp)) ? Date.parse(timestamp) : Number(timestamp);
    samples.push({ offset: serverTime - (before + after) / 2, rtt: after - before });
  }
}
samples.sort((a, b) => a.rtt - b.rtt);
const clock = samples[0] ?? { offset: 0, rtt: NaN };
if (!samples.length)
  console.warn('No X-Server-Time header: reported one-way latency assumes synchronized clocks.');
const snapshot = (await fetch(`${origin}/api/matches/demo`).then((response) =>
  response.json(),
)) as any;
const initialSeq = snapshot.match.lastSeq as number;
const latencies: number[] = [];
const failures: string[] = [];
const sockets: WebSocket[] = [];

function connect(since: number, stopAfter: number) {
  const seen: number[] = [];
  let last = since;
  let replaying = true;
  const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
  sockets.push(socket);
  const finished = new Promise<{ seen: number[]; last: number }>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Client received ${seen.length}/${stopAfter} balls before timeout`)),
      timeoutMs,
    );
    socket.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.on('message', (raw) => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'replay_complete') {
        replaying = false;
        return;
      }
      if (event.type !== 'ball') return;
      if (event.seq !== last + 1) failures.push(`expected seq ${last + 1}, received ${event.seq}`);
      last = event.seq;
      seen.push(last);
      const ball = event.ball ?? event;
      // Old replay data is deliberately delayed; it is not a live fan-out sample.
      if (!replaying) latencies.push(Date.now() + clock.offset - Date.parse(ball.createdAt));
      if (seen.length === stopAfter) {
        clearTimeout(timer);
        resolve({ seen, last });
      }
    });
  });
  return { socket, finished };
}

try {
  console.log(
    `Connecting ${count} fans to ${origin}; waiting for ${deliveries} deliveries per fan.`,
  );
  const fans = Array.from({ length: count }, () => connect(initialSeq, deliveries));
  const results = await Promise.all(fans.map((fan) => fan.finished));
  const expected = results[0].seen;
  for (const result of results)
    assert.deepEqual(result.seen, expected, 'every fan sees the same ordered balls');
  assert.deepEqual(failures, [], 'no sequence gaps or duplicates');
  const realtime = latencies.slice().sort((a, b) => a - b);
  assert.ok(realtime.length > 0, 'at least one live delivery was observed after replay');
  const percentile = (p: number) =>
    Math.round(realtime[Math.min(realtime.length - 1, Math.floor(realtime.length * p))]);
  const report = {
    clients: count,
    deliveriesPerClient: deliveries,
    messages: realtime.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: Math.round(realtime.at(-1)!),
    clockUncertaintyMs: Number.isNaN(clock.rtt) ? 'unknown' : Math.ceil(clock.rtt / 2),
    seqRange: [expected[0], expected.at(-1)],
  };
  console.log(JSON.stringify(report, null, 2));

  // Rejoin from two balls before the latest persisted sequence; replay is deliberately old.
  const latest = (await fetch(`${origin}/api/matches/demo`).then((response) =>
    response.json(),
  )) as any;
  const lastSeq = latest.match.lastSeq as number;
  const resumed = connect(Math.max(0, lastSeq - 2), 3);
  const replay = await resumed.finished;
  assert.deepEqual(
    replay.seen,
    [lastSeq - 1, lastSeq, lastSeq + 1],
    'two missed deliveries arrive before the next live delivery',
  );
  assert.deepEqual(failures, [], 'replay contains no gaps');
  assert.ok(
    report.maxMs < 1000,
    `maximum fan-out delay ${report.maxMs}ms must be below one second`,
  );
  console.log(
    'PASS: all clients received ordered deliveries; reconnect replay and the one-second target passed.',
  );
} finally {
  for (const socket of sockets) socket.close();
}
