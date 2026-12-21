import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Store } from './store.js';
import type { User } from '../shared/types.js';
const scrypt = promisify(scryptCallback);
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(password: string, hash: string) {
  const [salt, expected] = hash.split(':');
  if (!salt || !expected) return false;
  const key = (await scrypt(password, salt, 64)) as Buffer;
  const wanted = Buffer.from(expected, 'hex');
  return wanted.length === key.length && timingSafeEqual(key, wanted);
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export function issueToken(store: Store, userId: string) {
  const token = randomBytes(32).toString('base64url');
  store.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
  store.db
    .prepare('INSERT INTO sessions(hash,user_id,expires) VALUES(?,?,?)')
    .run(digest(token), userId, Date.now() + 7 * 86400000);
  return token;
}
export function authenticate(store: Store, authorization?: string): User | null {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7);
  if (token.length > 256) return null;
  const row = store.db
    .prepare('SELECT user_id FROM sessions WHERE hash=? AND expires>?')
    .get(digest(token), Date.now());
  return row ? store.userById(String(row.user_id)) : null;
}
