import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/app.js';
test('persistent cursor across restart, cycles, invalid and missing cursors, simultaneous catch-up', async () => {
  process.env.BIND_HOST = '127.0.0.1';
  const dbPath = join(await mkdtemp(join(tmpdir(), 'kb-replay-')), 'test.sqlite');
  const config = { dbPath, simulate: false, seedBalls: 0 };
  const first = await createApp(config);
  for (let i = 0; i < 141; i++) first.tick(() => 0.25);
  await first.close();
  const app = await createApp(config);
  try {
    const url = 'ws://127.0.0.1:' + (await app.start(0)) + '/ws?matchId=';
    for (const query of ['demo&since=-1', 'demo&since=xyz', 'demo&since=142', 'unknown']) {
      const ws = new WebSocket(url + query);
      const [err] = await once(ws, 'error');
      assert.match(err.message, /400/);
    }
    const readers = [undefined, 0, 1, 15, 29, 59, 119, 139, 140, 141].map((since) => {
      const ws = new WebSocket(url + 'demo' + (since === undefined ? '' : '&since=' + since));
      let seq = since ?? 0,
        ready = false;
      ws.on('message', (raw) => {
        const e = JSON.parse(raw.toString());
        if (e.type === 'ball') {
          assert.equal(e.seq, ++seq);
          assert.equal(e.ball.seq, seq);
        }
        if (e.type === 'replay_complete') {
          assert.equal(seq, 141);
          ready = true;
        }
      });
      return { ws, ready: () => ready, cursor: () => seq };
    });
    const until = async (f: () => boolean) => {
      const start = Date.now();
      while (!f()) {
        assert.ok(Date.now() - start < 5000);
        await delay(10);
      }
    };
    await until(() => readers.every((r) => r.ready()));
    assert.equal(app.tick().seq, 142);
    await until(() => readers.every((r) => r.cursor() === 142));
    readers.forEach((r) => r.ws.close());
    await until(() => app.hub.count === 0);
  } finally {
    await app.close();
  }
});
