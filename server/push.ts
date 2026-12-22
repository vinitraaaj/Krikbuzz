import { generateVAPIDKeys, sendNotification, type PushSubscription } from 'web-push';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import type { Store } from './store.js';
import type { Ball } from '../shared/types.js';

// Only browser push services can receive outbound HTTPS requests.
function trustedEndpoint(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      u.pathname.length > 1 &&
      (u.hostname === 'fcm.googleapis.com' ||
        u.hostname === 'updates.push.services.mozilla.com' ||
        u.hostname === 'web.push.apple.com' ||
        u.hostname.endsWith('.notify.windows.com'))
    );
  } catch {
    return false;
  }
}
export const subscription = z.object({
  endpoint: z.string().max(2048).refine(trustedEndpoint, 'Unsupported push service'),
  keys: z.object({
    p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
export const lifetime = 15 * 60 * 1000;

export class WicketPush {
  private keys: ReturnType<typeof generateVAPIDKeys>;
  constructor(
    private store: Store,
    file?: string,
    private send = sendNotification,
  ) {
    if (file && existsSync(file)) this.keys = JSON.parse(readFileSync(file, 'utf8'));
    else {
      this.keys = generateVAPIDKeys();
      if (file) writeFileSync(file, JSON.stringify(this.keys), { mode: 0o600, flag: 'wx' });
    }
    store.db.exec(
      'CREATE TABLE IF NOT EXISTS wicket_push(endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL,auth TEXT NOT NULL,expires INTEGER NOT NULL)',
    );
  }
  get publicKey() {
    return this.keys.publicKey;
  }
  remove(s: PushSubscription) {
    this.store.db
      .prepare('DELETE FROM wicket_push WHERE endpoint=? AND auth=? AND p256dh=?')
      .run(s.endpoint, s.keys.auth, s.keys.p256dh);
  }
  expiry(s: PushSubscription) {
    const r = this.store.db
      .prepare(
        'SELECT expires FROM wicket_push WHERE endpoint=? AND auth=? AND p256dh=? AND expires>?',
      )
      .get(s.endpoint, s.keys.auth, s.keys.p256dh, Date.now());
    return Number(r?.expires ?? 0);
  }
  prune() {
    this.store.db.prepare('DELETE FROM wicket_push WHERE expires<=?').run(Date.now());
  }
  add(s: PushSubscription) {
    this.prune();
    if (
      !this.expiry(s) &&
      Number(this.store.db.prepare('SELECT count(*) AS n FROM wicket_push').get()!.n) >= 500
    )
      return 0;
    const expires = Date.now() + lifetime;
    this.store.db
      .prepare(
        'INSERT INTO wicket_push VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET expires=excluded.expires WHERE auth=excluded.auth AND p256dh=excluded.p256dh',
      )
      .run(s.endpoint, s.keys.p256dh, s.keys.auth, expires);
    return this.expiry(s);
  }
  async deliver(ball: Ball) {
    if (!ball.wicket) return;
    this.prune();
    const rows = this.store.db.prepare('SELECT * FROM wicket_push').all();
    const payload = JSON.stringify({
      seq: ball.seq,
      body: `${ball.batterName} is out to ${ball.bowlerName}. ${ball.state.runs}/${ball.state.wickets} after ${ball.state.overs} overs.`,
    });
    const work = async () => {
      for (let r = rows.pop(); r; r = rows.pop()) {
        const sub = {
          endpoint: String(r.endpoint),
          keys: { p256dh: String(r.p256dh), auth: String(r.auth) },
        };
        const remaining = Math.floor((this.expiry(sub) - Date.now()) / 1000);
        if (remaining < 1) continue;
        try {
          await this.send(sub, payload, {
            vapidDetails: { ...this.keys, subject: 'https://krikbuzz.129.154.242.239.sslip.io/' },
            TTL: Math.min(60, remaining),
            urgency: 'high',
            timeout: 6000,
          });
        } catch (e) {
          const status = Number((e as { statusCode?: number }).statusCode);
          if (status === 410 || status === 404) this.remove(sub);
          else console.warn('Wicket push failed', Number.isFinite(status) ? status : 'transport');
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, rows.length) }, work));
  }
}
