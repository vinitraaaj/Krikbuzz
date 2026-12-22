import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  Ball,
  Bucket,
  ChatMessage,
  LeaderboardEntry,
  MatchState,
  Prediction,
  User,
} from '../shared/types.js';

export class Store {
  db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('fan','admin')));
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY,state TEXT NOT NULL,seq INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS balls(match_id TEXT NOT NULL,seq INTEGER NOT NULL,cycle INTEGER NOT NULL,innings INTEGER NOT NULL,over_no INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(match_id,seq));
      CREATE INDEX IF NOT EXISTS balls_over ON balls(match_id,cycle,innings,over_no);
      CREATE TABLE IF NOT EXISTS predictions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),match_id TEXT NOT NULL,cycle INTEGER NOT NULL,innings INTEGER NOT NULL,over_no INTEGER NOT NULL,bucket TEXT NOT NULL CHECK(bucket IN ('0-5','6-10','11+')),points INTEGER,actual_bucket TEXT,UNIQUE(user_id,match_id,cycle,innings,over_no));
      CREATE TABLE IF NOT EXISTS chat(id TEXT PRIMARY KEY,match_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id),text TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS chat_match ON chat(match_id,created_at);
      CREATE TABLE IF NOT EXISTS chat_attempts(user_id TEXT NOT NULL,at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS attempts_user ON chat_attempts(user_id,at);
      CREATE TABLE IF NOT EXISTS summaries(match_id TEXT NOT NULL,cycle INTEGER NOT NULL,innings INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(match_id,cycle,innings));
      CREATE TABLE IF NOT EXISTS ai_jobs(seq INTEGER PRIMARY KEY,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS ai_cache(key TEXT PRIMARY KEY,commentary TEXT NOT NULL);
    `);
  }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  init(state: MatchState) {
    this.db
      .prepare('INSERT OR IGNORE INTO matches(id,state,seq) VALUES(?,?,0)')
      .run('demo', JSON.stringify(state));
  }
  snapshot(): { state: MatchState; seq: number } {
    const row = this.db.prepare("SELECT state,seq FROM matches WHERE id='demo'").get()!;
    return { state: JSON.parse(String(row.state)), seq: Number(row.seq) };
  }
  saveBall(ball: Ball) {
    this.db
      .prepare('INSERT INTO balls(match_id,seq,cycle,innings,over_no,payload) VALUES(?,?,?,?,?,?)')
      .run(ball.matchId, ball.seq, ball.cycle, ball.innings, ball.over, JSON.stringify(ball));
    this.db
      .prepare('UPDATE matches SET state=?,seq=? WHERE id=?')
      .run(JSON.stringify(ball.state), ball.seq, ball.matchId);
  }
  ballsAfter(since: number, until = Number.MAX_SAFE_INTEGER, limit?: number): Ball[] {
    const sql =
      'SELECT payload FROM balls WHERE match_id=? AND seq>? AND seq<=? ORDER BY seq' +
      (limit ? ' LIMIT ?' : '');
    const args: (number | string)[] = ['demo', since, until];
    if (limit) args.push(limit);
    return this.db
      .prepare(sql)
      .all(...args)
      .map((row) => JSON.parse(String(row.payload)) as Ball);
  }
  recentBalls(limit = 120): Ball[] {
    return this.db
      .prepare('SELECT payload FROM balls WHERE match_id=? ORDER BY seq DESC LIMIT ?')
      .all('demo', limit)
      .reverse()
      .map((r) => JSON.parse(String(r.payload)));
  }
  overStarted(cycle: number, innings: number, over: number) {
    return !!this.db
      .prepare(
        'SELECT 1 FROM balls WHERE match_id=? AND cycle=? AND innings=? AND over_no=? LIMIT 1',
      )
      .get('demo', cycle, innings, over);
  }
  overRuns(cycle: number, innings: number, over: number) {
    return this.db
      .prepare('SELECT payload FROM balls WHERE match_id=? AND cycle=? AND innings=? AND over_no=?')
      .all('demo', cycle, innings, over)
      .reduce((sum, r) => sum + (JSON.parse(String(r.payload)) as Ball).runs, 0);
  }
  updateCommentary(
    seq: number,
    commentary: string,
    source: 'ai' | 'template' | 'vps_llm',
    model?: string,
  ) {
    const row = this.db
      .prepare('SELECT payload FROM balls WHERE match_id=? AND seq=?')
      .get('demo', seq);
    if (!row) return;
    const ball: Ball = JSON.parse(String(row.payload));
    ball.commentary = commentary;
    if (source === 'vps_llm' && ball.commentarySource === 'trigram')
      ball.initialCommentarySource = 'trigram';
    if (model) ball.commentaryModel = model;
    ball.commentarySource = source;
    this.db
      .prepare('UPDATE balls SET payload=? WHERE match_id=? AND seq=?')
      .run(JSON.stringify(ball), 'demo', seq);
  }
  userByEmail(email: string) {
    return this.db.prepare('SELECT * FROM users WHERE email=?').get(email);
  }
  userById(id: string): User | null {
    const row = this.db.prepare('SELECT id,email,name,role FROM users WHERE id=?').get(id);
    return row ? (row as unknown as User) : null;
  }
  createUser(email: string, name: string, password: string, role: 'fan' | 'admin' = 'fan'): User {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO users(id,email,name,password,role) VALUES(?,?,?,?,?)')
      .run(id, email, name, password, role);
    return { id, email, name, role };
  }
  getPrediction(userId: string, cycle: number, innings: number, over: number): Prediction | null {
    const r = this.db
      .prepare(
        'SELECT * FROM predictions WHERE user_id=? AND match_id=? AND cycle=? AND innings=? AND over_no=?',
      )
      .get(userId, 'demo', cycle, innings, over);
    return r ? this.prediction(r) : null;
  }
  prediction(r: Record<string, unknown>): Prediction {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings),
      over: Number(r.over_no),
      bucket: r.bucket as Bucket,
      points: r.points === null ? null : Number(r.points),
      actualBucket: r.actual_bucket as Bucket | null,
    };
  }
  leaderboard(): LeaderboardEntry[] {
    return this.db
      .prepare(
        `SELECT u.id as userId,u.name,COALESCE(SUM(p.points),0) as points,SUM(CASE WHEN p.points=10 THEN 1 ELSE 0 END) as correct,COUNT(*) as predictions FROM predictions p JOIN users u ON p.user_id=u.id WHERE p.match_id='demo' AND p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC,correct DESC,u.name ASC LIMIT 50`,
      )
      .all() as unknown as LeaderboardEntry[];
  }
  chats(): ChatMessage[] {
    return this.db
      .prepare(
        'SELECT c.id,c.match_id as matchId,c.user_id as userId,u.name,c.text,c.created_at as createdAt FROM chat c JOIN users u ON u.id=c.user_id WHERE match_id=? ORDER BY c.rowid DESC LIMIT 60',
      )
      .all('demo')
      .reverse() as unknown as ChatMessage[];
  }
  addChat(user: User, text: string): ChatMessage {
    const message = {
      id: randomUUID(),
      matchId: 'demo',
      userId: user.id,
      name: user.name,
      text,
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare('INSERT INTO chat(id,match_id,user_id,text,created_at) VALUES(?,?,?,?,?)')
      .run(message.id, 'demo', user.id, text, message.createdAt);
    return message;
  }
  reserveChat(userId: string, now = Date.now()): boolean {
    return this.transaction(() => {
      this.db.prepare('DELETE FROM chat_attempts WHERE at<=?').run(now - 10000);
      const count = this.db
        .prepare('SELECT COUNT(*) as n FROM chat_attempts WHERE user_id=? AND at>?')
        .get(userId, now - 10000)!;
      if (Number(count.n) >= 5) return false;
      this.db.prepare('INSERT INTO chat_attempts(user_id,at) VALUES(?,?)').run(userId, now);
      return true;
    });
  }
  saveSummary(
    cycle: number,
    innings: number,
    highlights: string[],
    source: 'ai' | 'template',
    metadata?: { seq: number; model?: string; pending?: boolean; backfilled?: boolean },
  ) {
    this.db
      .prepare('INSERT OR REPLACE INTO summaries(match_id,cycle,innings,payload) VALUES(?,?,?,?)')
      .run(
        'demo',
        cycle,
        innings,
        JSON.stringify({ cycle, innings, highlights, source, ...metadata }),
      );
  }
  summaries() {
    return this.db
      .prepare(
        'SELECT payload FROM summaries WHERE match_id=? ORDER BY cycle DESC,innings DESC LIMIT 6',
      )
      .all('demo')
      .map((r) => JSON.parse(String(r.payload)));
  }
  close() {
    this.db.close();
  }
}
