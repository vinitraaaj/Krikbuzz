import { createApp } from '../server/app.ts';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { monitorEventLoopDelay } from 'node:perf_hooks';
process.env.BIND_HOST = '127.0.0.1';
const app = await createApp({ dbPath: ':memory:', seedBalls: 0, ballIntervalMs: 100 });
const port = await app.start(0);
const lag = monitorEventLoopDelay();
lag.enable();
const log = () =>
  console.log(
    JSON.stringify({
      seq: app.store.snapshot().seq,
      clients: app.hub.count,
      rss: process.memoryUsage().rss,
      heap: process.memoryUsage().heapUsed,
      bytes:
        Number(app.store.db.prepare('pragma page_count').get().page_count) *
        Number(app.store.db.prepare('pragma page_size').get().page_size),
      listeners: app.server.listenerCount('upgrade'),
      maxLag: lag.max / 1e6,
    }),
  );
try {
  await wait(2000);
  assert.ok(app.store.snapshot().seq >= 10);
  log();
  for (let j = 0; j < 6; j++) {
    const since = app.store.snapshot().seq;
    const readers = Array.from({ length: 50 }, () => {
      const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=' + since);
      let seq = since;
      ws.on('message', (bytes) => {
        const m = JSON.parse(bytes);
        if (m.type === 'ball') assert.equal(m.seq, ++seq);
      });
      return { ws, read: () => seq };
    });
    await wait(j === 0 ? 30000 : 4000);
    log();
    assert.equal(app.hub.count, 50);
    assert.ok(readers.every((r) => r.read() >= since + 30));
    readers.forEach((r) => r.ws.close());
    await wait(250);
    assert.equal(app.hub.count, 0);
    assert.equal(app.server.listenerCount('upgrade'), 1);
  }
  log();
} finally {
  lag.disable();
  await app.close();
}
