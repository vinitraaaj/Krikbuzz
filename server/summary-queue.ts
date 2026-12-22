import type { Ball, MatchState, ServerEvent } from '../shared/types.js';
import { summaryFacts } from './ai.js';
import { generateBall } from './engine.js';
import { inningsPlan } from './innings.js';
import { localModel, horizon, batchSize } from './local-call.js';
import type { Store } from './store.js';

type Event = Extract<ServerEvent, { type: 'summary' }>;
type Generate = (state: MatchState) => Promise<string>;
export class SummaryQueue {
  private lastPlanned = 0;
  private archiveAfter = 0;
  constructor(
    private store: Store,
    private generate: Generate,
  ) {
    const { db } = store;
    db.exec(`CREATE TABLE IF NOT EXISTS summary_jobs(
    seq INTEGER PRIMARY KEY, archive INTEGER NOT NULL DEFAULT 0,
    retry INTEGER NOT NULL DEFAULT 0, draft TEXT
  );
  CREATE TABLE IF NOT EXISTS original_summaries AS SELECT * FROM summaries WHERE 0;`);
  }

  // Only inspect the selected innings, after startup and with the ball buffer full.
  // A correlated max(seq) on every historical row can scan the match thousands of times.
  private nextArchive(now: number) {
    const db = this.store.db;
    const queued = db
      .prepare(
        'SELECT seq FROM summary_jobs WHERE archive=1 AND retry<=? ORDER BY seq DESC LIMIT 1',
      )
      .get(now);
    if (queued) return queued;
    const row = db
      .prepare(
        `SELECT cycle,innings FROM summaries
      WHERE match_id='demo' AND json_extract(payload,'$.model') IS NOT ?
      AND json_extract(payload,'$.pending') IS NOT 1
      ORDER BY cycle DESC,innings DESC LIMIT 1`,
      )
      .get(localModel);
    if (!row) return;
    const last = db
      .prepare(
        `SELECT max(seq) AS seq FROM balls INDEXED BY balls_over
      WHERE match_id='demo' AND cycle=? AND innings=?`,
      )
      .get(row.cycle, row.innings);
    if (!last?.seq) return;
    const inserted = db
      .prepare('INSERT OR IGNORE INTO summary_jobs(seq,archive) VALUES(?,1)')
      .run(last.seq);
    return inserted.changes ? last : undefined;
  }
  private save(ball: Ball, draft: string, archive = false): Event {
    const { cycle, innings, seq } = ball;
    const highlights = inningsPlan(ball.state).render(draft);
    const metadata = { seq, model: localModel, backfilled: archive };
    if (archive)
      this.store.db
        .prepare(
          "INSERT INTO original_summaries SELECT * FROM summaries WHERE match_id='demo' AND cycle=? AND innings=?",
        )
        .run(cycle, innings);
    this.store.saveSummary(cycle, innings, highlights, 'ai', metadata);
    this.store.db.prepare('DELETE FROM summary_jobs WHERE seq=?').run(seq);
    return { type: 'summary', cycle, innings, highlights, source: 'ai', ...metadata };
  }
  // Called inside the terminal ball transaction. Re-render with committed facts.
  publish(ball: Ball): Event {
    const { db } = this.store;
    const { seq, cycle, innings } = ball;
    const row = db.prepare('SELECT draft FROM summary_jobs WHERE seq=?').get(seq);
    if (typeof row?.draft === 'string' && inningsPlan(ball.state).regex.test(row.draft))
      return this.save(ball, row.draft);
    db.prepare('INSERT OR REPLACE INTO summary_jobs(seq) VALUES(?)').run(seq);
    const highlights = summaryFacts(ball.state);
    this.store.saveSummary(cycle, innings, highlights, 'template', { seq, pending: true });
    return { type: 'summary', cycle, innings, highlights, source: 'template', pending: true, seq };
  }
  // Only replay rolls the simulator has already committed to. Future calls stay private.
  private forecast() {
    const { seq, state } = this.store.snapshot();
    const rows = this.store.db
      .prepare('SELECT seq,roll FROM prepared_commentary WHERE seq>? ORDER BY seq LIMIT ?')
      .all(seq, horizon);
    let current = state,
      cursor = seq;
    for (const row of rows) {
      if (row.seq !== ++cursor) break;
      const b = generateBall(current, cursor, () => Number(row.roll));
      current = b.state;
      if (current.status !== 'live') return b;
    }
  }
  async run(emit: (event: Event) => void, now = Date.now()) {
    const { db } = this.store;
    const ready = Number(db.prepare('SELECT count(line) AS n FROM prepared_commentary').get()!.n);
    let job = db
      .prepare(
        'SELECT seq FROM summary_jobs WHERE archive=0 AND draft IS NULL AND retry<=? ORDER BY seq LIMIT 1',
      )
      .get(now);
    let ball: Ball | undefined;
    let archive = false;
    if (!job && ready >= 10) {
      const latest = Number(db.prepare('SELECT max(seq) AS n FROM prepared_commentary').get()!.n);
      if (latest !== this.lastPlanned) {
        this.lastPlanned = latest;
        const candidate = this.forecast();
        if (candidate && !db.prepare('SELECT 1 FROM summary_jobs WHERE seq=?').get(candidate.seq))
          ball = candidate;
      }
    }
    if (
      !job &&
      !ball &&
      ready > horizon - batchSize &&
      now >= this.archiveAfter &&
      !db.prepare('SELECT 1 FROM pending_calls LIMIT 1').get()
    ) {
      job = this.nextArchive(now);
      archive = true;
      this.archiveAfter = now + 60000;
    }
    if (job) ball = this.store.ballsAfter(Number(job.seq) - 1, Number(job.seq), 1)[0];
    if (!ball) return false;
    const { seq } = ball;
    try {
      const draft = await this.generate(ball.state);
      if (!inningsPlan(ball.state).regex.test(draft)) throw Error('Bad summary');
      if (seq > this.store.snapshot().seq) {
        db.prepare('INSERT OR REPLACE INTO summary_jobs(seq,draft) VALUES(?,?)').run(seq, draft);
      } else {
        const actual = this.store.ballsAfter(seq - 1, seq, 1)[0];
        const event = this.store.transaction(() => this.save(actual, draft, archive));
        if (!archive || this.store.summaries().some((s) => s.seq === seq)) emit(event);
      }
    } catch {
      // A forecast may become a real pending job while inference is running.
      db.prepare('UPDATE summary_jobs SET retry=? WHERE seq=?').run(Date.now() + 15000, seq);
      console.warn('Summary inference deferred for sequence', seq);
    }
    return true;
  }
}
