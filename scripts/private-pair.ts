import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { publishToRedis, subscribeHub } from './redis-hub.js';
const socket = '/shared/redis.sock',
  dbPath = '/tmp/private.sqlite';
process.env.BIND_HOST = '127.0.0.1';
if (process.argv[2] === 'relay') {
  const relay = await subscribeHub(dbPath, socket);
  process.send!({ port: relay.port });
  process.on('message', () => {
    process.send!({ commits: relay.notifications() });
  });
  process.on('disconnect', () => relay.close());
} else {
  const server = await createApp({ dbPath, simulate: false, seedBalls: 0 });
  const port = await server.start(0);
  const stop = await publishToRedis(server.hub, socket);
  const child = fork(fileURLToPath(import.meta.url), ['relay']);
  const until = async (fn: () => boolean) => {
    const start = Date.now();
    while (!fn()) {
      assert.ok(Date.now() - start < 5000, 'timeout');
      await pause(5);
    }
  };
  const clients: WebSocket[] = [];
  function connect(port: number, since = 0) {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=' + since);
    clients.push(ws);
    const fan = { ws, balls: [] as number[], boards: 0, chats: 0, ready: false };
    ws.onmessage = (e) => {
      const event = JSON.parse(e.data);
      if (event.type === 'ball') fan.balls.push(event.seq);
      if (event.type === 'chat' && event.message.text === 'Private match') fan.chats++;
      if (event.type === 'leaderboard') fan.boards++;
      if (event.type === 'replay_complete') fan.ready = true;
    };
    return fan;
  }
  try {
    const [{ port: second }] = await once(child, 'message');
    const fans = Array.from({ length: 50 }, (_, i) => connect(i % 2 ? port : second));
    await until(() => fans.every((f) => f.ready));
    const started = Date.now();
    for (let i = 0; i < 5; i++) server.tick(() => 0.1);
    await until(() => fans.every((f) => f.balls.length >= 5 && f.boards >= 5));
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 1000);
    for (const fan of fans) assert.deepEqual(fan.balls, [1, 2, 3, 4, 5]);
    const origin = 'http://127.0.0.1:' + port;
    const login = await fetch(origin + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fan@krikbuzz.local', password: 'Matchday2026!' }),
    });
    const { token } = await login.json();
    const sent = await fetch(origin + '/api/matches/demo/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ text: 'Private match' }),
    });
    assert.equal(sent.status, 201);
    await until(() => fans.every((f) => f.chats === 1));
    console.log('Private chat reached both hubs');
    fans[1].ws.close();
    server.tick();
    server.tick();
    const moved = connect(second, 5);
    await until(() => moved.ready);
    server.tick();
    await until(() => moved.balls.length >= 3);
    assert.deepEqual(moved.balls, [6, 7, 8]);
    child.send('count');
    const [{ commits }] = await once(child, 'message');
    assert.equal(commits, 8);
    console.log({
      pids: [process.pid, child.pid],
      commits,
      clients: fans.length,
      elapsed,
      replay: moved.balls,
    });
    stop();
    server.tick();
    await until(() => moved.balls.length >= 4);
    assert.deepEqual(moved.balls, [6, 7, 8, 9]);
    console.log('Dropped publish recovered via SQLite');
  } finally {
    clients.forEach((ws) => ws.close());
    child.disconnect();
    stop();
    await server.close();
  }
}
