// Optional same-host pair. Only the writer owns the simulator and HTTP API.
import { Redis } from 'ioredis';
import { createServer } from 'node:http';
import { Hub } from '../server/hub.js';
import { Store } from '../server/store.js';
import type { ServerEvent } from '../shared/types.js';
const channel = 'krikbuzz:demo:events';
function connection(path: string) {
  if (!path.startsWith('/')) throw Error('Absolute private Redis socket path required');
  return new Redis({ path, maxRetriesPerRequest: 1, connectTimeout: 2000 });
}
export async function publishToRedis(hub: Hub, path: string) {
  const pub = connection(path);
  await pub.ping();
  hub.publish = (event) => {
    const msg = event.type === 'ball' ? { type: 'commit', seq: event.seq } : event;
    void pub.publish(channel, JSON.stringify(msg)).catch(() => console.warn('Relay offline'));
  };
  return () => {
    hub.publish = undefined;
    pub.disconnect();
  };
}
export async function subscribeHub(dbPath: string, path: string) {
  const store = new Store(dbPath);
  const server = createServer((_, res) => res.writeHead(404).end());
  const hub = new Hub(server, store);
  const sub = connection(path);
  let cursor = store.snapshot().seq,
    notifications = 0;
  function catchUp() {
    const until = store.snapshot().seq;
    while (cursor < until) {
      const batch = store.ballsAfter(cursor, until, 100);
      if (!batch.length) break;
      for (const ball of batch) {
        hub.ball(ball);
        cursor = ball.seq;
      }
    }
  }
  sub.on('message', (_, raw) => {
    const event = JSON.parse(raw) as ServerEvent | { type: 'commit'; seq: number };
    if (event.type === 'commit') {
      notifications++;
      catchUp();
    } else if (['chat', 'leaderboard', 'summary', 'commentary'].includes(event.type))
      hub.broadcast(event);
  });
  await sub.subscribe(channel);
  // Pub/sub is transient. Repair missing ball notifications even on a quiet feed.
  const timer = setInterval(catchUp, 2000);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: (server.address() as { port: number }).port,
    notifications: () => notifications,
    close() {
      clearInterval(timer);
      sub.disconnect();
      hub.close();
      server.close();
      store.close();
    },
  };
}
