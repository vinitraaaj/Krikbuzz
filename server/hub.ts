import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { ServerEvent, Ball } from '../shared/types.js';
import type { Store } from './store.js';
interface Client {
  socket: WebSocket;
  cutoff: number;
  replaying: boolean;
  queue: Ball[];
  alive: boolean;
}
export class Hub {
  publish?: (event: ServerEvent) => void;
  private wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  private clients = new Set<Client>();
  private heartbeat: ReturnType<typeof setInterval>;
  constructor(
    server: Server,
    private store: Store,
  ) {
    server.on('upgrade', (req, socket, head) => {
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        return;
      }
      const raw = url.searchParams.get('since') ?? '0';
      const since = Number(raw);
      if (
        url.pathname !== '/ws' ||
        url.searchParams.get('matchId') !== 'demo' ||
        !/^\d+$/.test(raw) ||
        !Number.isSafeInteger(since) ||
        since > store.snapshot().seq
      ) {
        socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        return;
      }
      // Browsers must connect from this origin. CLI evaluators do not send Origin.
      const origin = req.headers.origin;
      let originAllowed = !origin;
      if (origin) {
        try {
          originAllowed =
            new URL(origin).host === req.headers.host || origin === process.env.ALLOWED_ORIGIN;
        } catch {
          originAllowed = false;
        }
      }
      if (!originAllowed) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      if (this.clients.size >= 2000) {
        socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.connect(ws, since);
      });
    });
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) {
          c.socket.terminate();
          continue;
        }
        c.alive = false;
        c.socket.ping();
      }
    }, 25000);
    this.heartbeat.unref();
  }
  get count() {
    return this.clients.size;
  }
  private send(socket: WebSocket, value: unknown) {
    if (socket.readyState !== WebSocket.OPEN) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
      socket.close(1013, 'Slow consumer; reconnect with last seq');
      return false;
    }
    socket.send(JSON.stringify(value));
    return true;
  }
  private envelope(ball: Ball) {
    return { ...ball, type: 'ball' as const, ball };
  }
  private async connect(socket: WebSocket, since: number) {
    const cutoff = this.store.snapshot().seq;
    const client: Client = { cutoff, socket, replaying: true, queue: [], alive: true };
    this.clients.add(client);
    socket.on('pong', () => (client.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      this.clients.delete(client);
      this.broadcast({ type: 'viewers', count: this.count });
    });
    this.send(socket, { type: 'hello', lastSeq: cutoff, viewerCount: this.count });
    this.broadcast({ type: 'viewers', count: this.count });
    let cursor = since;
    while (cursor < cutoff && socket.readyState === WebSocket.OPEN) {
      const batch = this.store.ballsAfter(cursor, cutoff, 100);
      if (!batch.length) break;
      for (const ball of batch) {
        if (!this.send(socket, this.envelope(ball))) return;
        cursor = ball.seq;
      }
      // Yield for simulation and other connections; post-cutoff balls queue below.
      await new Promise<void>((resolve) => setImmediate(resolve));
      while (socket.bufferedAmount > 256 * 1024 && socket.readyState === WebSocket.OPEN)
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    if (socket.readyState !== WebSocket.OPEN) return;
    for (const ball of client.queue) {
      if (!this.send(socket, this.envelope(ball))) return;
      cursor = ball.seq;
    }
    client.queue = [];
    client.replaying = false;
    this.send(socket, { type: 'replay_complete', seq: cursor, summaries: this.store.summaries() });
  }
  ball(ball: Ball) {
    this.publish?.({ type: 'ball', seq: ball.seq, ball });
    for (const client of this.clients) {
      // Replay can already include a commit whose Redis notification is still in transit.
      if (ball.seq <= client.cutoff) continue;
      client.cutoff = ball.seq;
      if (client.replaying) {
        client.queue.push(ball);
        if (client.queue.length > 1000) client.socket.close(1013, 'Replay overflow; reconnect');
      } else this.send(client.socket, this.envelope(ball));
    }
  }
  broadcast(event: ServerEvent) {
    if (event.type !== 'viewers') this.publish?.(event);
    for (const client of this.clients) this.send(client.socket, event);
  }
  close() {
    clearInterval(this.heartbeat);
    for (const c of this.clients) c.socket.terminate();
    this.clients.clear();
    this.wss.close();
  }
}
