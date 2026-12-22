import { quickCall } from './trigram.js';
import {
  constraints,
  localModel,
  batchSize,
  horizon,
  type Delivery,
  type Outcome,
} from './local-call.js';
import { randomInt } from 'node:crypto';
import { library, variations } from './library.js';
import { generateBall, BALLS_PER_INNINGS } from './engine.js';
import { templateCommentary } from './ai.js';
import type { Store } from './store.js';
import type { Ball, ServerEvent } from '../shared/types.js';

export function category(b: Ball): keyof typeof library | null {
  const key =
    b.kind === 'run' ? ([null, 'single', 'double', 'triple'] as const)[b.batRuns] : b.kind;
  if (!key) return null;
  const runs = {
    dot: 0,
    single: 1,
    double: 2,
    triple: 3,
    four: 4,
    six: 6,
    wide: 0,
    no_ball: 0,
    wicket: 0,
  }[key];
  const extra = Number(key === 'wide' || key === 'no_ball');
  return b.batRuns === runs &&
    b.extras === extra &&
    b.runs === runs + extra &&
    b.legal === !extra &&
    b.wicket === (key === 'wicket')
    ? key
    : null;
}

function render(line: string, b: Ball) {
  const batter = b.state.batters.find((p) => p.id === b.batterId)!;
  return line
    .replaceAll('{bat}', b.batterName)
    .replaceAll('{bowl}', b.bowlerName)
    .replaceAll('{score}', b.state.runs + '/' + b.state.wickets)
    .replaceAll('{personal}', String(batter.runs))
    .replaceAll('{balls}', String(batter.balls))
    .replaceAll('{overRuns}', String(b.state.currentOverRuns))
    .replaceAll('{figures}', b.state.bowler.wickets + ' / ' + b.state.bowler.runs)
    .replaceAll('{rate}', b.state.runRate.toFixed(2))
    .replaceAll('{boundaries}', String(b.state.batters.reduce((n, x) => n + x.fours + x.sixes, 0)))
    .replaceAll('{overs}', b.state.overs)
    .replaceAll('{fours}', String(batter.fours))
    .replaceAll('{sixes}', String(batter.sixes))
    .replaceAll('{extras}', String(b.state.runs - b.state.batters.reduce((n, x) => n + x.runs, 0)))
    .replace(
      /\b1 (balls|fours|sixes|boundaries)\b/g,
      (_, word) =>
        '1 ' + (word === 'boundaries' ? 'boundary' : word === 'sixes' ? 'six' : word.slice(0, -1)),
    );
}

function spotlight(b: Ball) {
  const s = b.state;
  if (s.result) return s.result + '.';
  if (s.status === 'innings_break') return `Australia need ${s.runs + 1} to win.`;
  const batter = s.batters.find((p) => p.id === b.batterId)!;
  for (const milestone of [100, 50])
    if (batter.runs >= milestone && batter.runs - b.batRuns < milestone)
      return milestone === 100 ? `A century for ${b.batterName}!` : `Fifty for ${b.batterName}!`;
  if (s.freeHit) return 'Free hit coming up.';
  const remaining = BALLS_PER_INNINGS - s.legalBalls;
  if (s.target !== null && remaining <= 6)
    return `${s.target - s.runs} needed from ${remaining} legal ${remaining === 1 ? 'ball' : 'balls'}.`;
  if (b.legal && s.legalBalls % 6 === 0) return `End of the over. ${s.currentOverRuns} from it.`;
  return '';
}

function context(b: Ball) {
  const s = b.state;
  const facts = [`The score is ${s.runs}/${s.wickets} after ${s.overs} overs.`];
  const extra = spotlight(b);
  if (extra) facts.unshift(extra);
  else if (s.target !== null)
    facts.unshift(
      `${s.target - s.runs} needed from ${BALLS_PER_INNINGS - s.legalBalls} legal balls.`,
    );
  else {
    const left = BALLS_PER_INNINGS - s.legalBalls;
    facts.push(`${left} legal ${left === 1 ? 'ball' : 'balls'} left in the innings.`);
  }
  return facts;
}
// The model writes a short call using placeholders. Validate the entire sentence
// against the delivery before substituting any names or numbers.
export const grammar = {
  dot: 'BOWL (keeps BAT scoreless|allows no run|delivers a dot|holds BAT to a dot)',
  single: 'BAT (takes|collects|adds|picks up) (one|a single|one run)',
  double: 'BAT (takes|collects|adds|picks up) (two|a pair|two runs)',
  triple: 'BAT (takes|collects|adds|picks up) (three|three runs)',
  four: 'BAT (hits|collects|adds|scores) (four|a four|four runs)',
  six: 'BAT (hits|collects|adds|scores) (six|a six|six runs)',
  wicket: 'BOWL (dismisses BAT|gets BAT out|takes the wicket of BAT)',
  wide: 'BOWL (sends down|delivers|bowls) a wide',
  no_ball: 'BOWL (sends down|delivers|bowls) a no-ball',
};
export type Brief = { kind: keyof typeof grammar; seq: number; calls: string[]; details: string[] };
export function brief(b: Ball): Brief {
  const kind = category(b);
  if (!kind) throw Error('Unsupported outcome');
  const lines = library[kind];
  const start = b.seq % lines.length;
  return {
    kind,
    seq: b.seq,
    calls: [0, 1, 2].map((i) => render(lines[(start + i) % lines.length], b)),
    details: context(b),
  };
}
export function generatedLine(item: Brief, line: unknown): line is string {
  return (
    typeof line === 'string' &&
    line.length <= 100 &&
    new RegExp('^' + grammar[item.kind] + '(?: off BOWL)?[.!]$').test(line) &&
    (!line.includes('off BOWL') || line.startsWith('BAT '))
  );
}
export function validLine(item: Brief, line: unknown): line is string {
  return (
    typeof line === 'string' &&
    item.calls.some((call) => item.details.some((detail) => line === call + ' ' + detail))
  );
}

// Neither forecast rolls nor prepared lines enter the public store until tick().
export class Commentary {
  private variants = new Map<string, string[]>();
  constructor(
    private store: Store,
    private continuous = false,
  ) {
    store.db
      .exec(`CREATE TABLE IF NOT EXISTS commentary_library(kind TEXT,variant INTEGER,line TEXT NOT NULL,PRIMARY KEY(kind,variant));
    CREATE TABLE IF NOT EXISTS pending_calls(seq INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS prepared_commentary(seq INTEGER PRIMARY KEY,roll REAL NOT NULL,line TEXT);`);
    const save = store.db.prepare('INSERT OR REPLACE INTO commentary_library VALUES(?,?,?)');
    store.transaction(() => {
      store.db.exec('DELETE FROM commentary_library');
      for (const [kind, lines] of Object.entries(library)) {
        variations(lines).forEach((line, i) => save.run(kind, i, line));
      }
      for (const row of store.db
        .prepare('SELECT kind,line FROM commentary_library ORDER BY kind,variant')
        .all()) {
        const kind = String(row.kind);
        const lines = this.variants.get(kind) ?? [];
        lines.push(String(row.line));
        this.variants.set(kind, lines);
      }
      store.db.prepare('DELETE FROM prepared_commentary WHERE seq<=?').run(store.snapshot().seq);
    });
  }
  // Called in the same transaction as saving the published delivery.
  publish(b: Ball) {
    const kind = category(b);
    const row = this.store.db
      .prepare('SELECT line FROM prepared_commentary WHERE seq=?')
      .get(b.seq);
    this.store.db.prepare('DELETE FROM prepared_commentary WHERE seq<=?').run(b.seq);
    const lines = kind && this.variants.get(kind);
    const raw = String(row?.line ?? '');
    const prefix = localModel + ':';
    if (kind && raw.startsWith(prefix) && constraints(kind).regex.test(raw.slice(prefix.length))) {
      const call = raw
        .slice(prefix.length)
        .replace('BAT', b.batterName)
        .replace('BOWL', b.bowlerName);
      b.commentary = call + ' ' + context(b)[0];
      b.commentarySource = 'vps_llm';
      b.commentaryModel = localModel;
      return;
    }
    if (kind && this.continuous) {
      const call = quickCall(kind);
      b.commentary =
        call.replace('BAT', b.batterName).replace('BOWL', b.bowlerName) + ' ' + context(b)[0];
      b.commentarySource = 'trigram';
      b.commentaryModel = 'cricket-trigram-v1';
      this.store.db.prepare('INSERT INTO pending_calls(seq) VALUES(?)').run(b.seq);
      return;
    }
    if (kind && generatedLine(brief(b), row?.line)) {
      b.commentary =
        String(row?.line).replace('BAT', b.batterName).replace('BOWL', b.bowlerName) +
        ' ' +
        context(b)[0];
      b.commentarySource = 'groq_generated';
    } else if (kind && row?.line && validLine(brief(b), row.line)) {
      b.commentary = row.line;
      b.commentarySource = 'ai_batch';
    } else if (lines && lines.length) {
      const extra = spotlight(b);
      const pool = extra || randomInt(3) !== 0 ? library[kind] : lines;
      let index = randomInt(pool.length);
      const previous = this.store.recentBalls(1)[0]?.commentary;
      const compose = (i: number) => render(pool[i], b) + (extra ? ' ' + extra : '');
      if (previous === compose(index)) index = (index + 1) % pool.length;
      b.commentary = compose(index);
      b.commentarySource = 'ai_library';
      return;
    } else {
      b.commentary = templateCommentary(b);
      b.commentarySource = 'template';
      return;
    }
    b.commentaryModel = 'openai/gpt-oss-20b';
  }
  randomFor(seq: number, fallback: () => number = Math.random) {
    const row = this.store.db.prepare('SELECT roll FROM prepared_commentary WHERE seq=?').get(seq);
    return row ? () => Number(row.roll) : fallback;
  }
  // Reserve rolls in order. No DB transaction spans a model request.
  async prepareBatch(
    generate: (items: Delivery[]) => Promise<string[]>,
    emit?: (event: Extract<ServerEvent, { type: 'commentary' }>) => void,
  ) {
    const { db } = this.store;
    const { seq, state } = this.store.snapshot();
    const rows = db
      .prepare('SELECT seq,roll,line FROM prepared_commentary WHERE seq>? AND seq<=? ORDER BY seq')
      .all(seq, seq + horizon);
    if (rows.filter((r) => r.line).length > horizon - batchSize) return false;
    const items: (Delivery & { roll: number })[] = [];
    this.store.transaction(() => {
      const reserve = db.prepare('INSERT INTO prepared_commentary(seq,roll) VALUES(?,?)');
      let current = state;
      for (let i = 1; i <= horizon && items.length < batchSize; i++) {
        const next = seq + i;
        const row = rows.find((r) => r.seq === next);
        const roll = row ? Number(row.roll) : randomInt(1000000) / 1000000;
        if (!row) reserve.run(next, roll);
        const ball = generateBall(current, next, () => roll);
        current = ball.state;
        if (row?.line) continue;
        const kind = category(ball);
        if (!kind) throw Error('Unexpected ball outcome');
        items.push({ ball, kind, roll });
      }
    });
    const lines = await generate(items);
    if (
      lines.length !== items.length ||
      items.some(({ kind }, i) => !constraints(kind).regex.test(lines[i]))
    )
      throw Error('Rejected commentary batch');
    const late = this.store.transaction(() => {
      const save = db.prepare(
        'UPDATE prepared_commentary SET line=? WHERE seq=? AND roll=? AND line IS NULL',
      );
      return items.filter(
        ({ ball, roll }, i) => !save.run(localModel + ':' + lines[i], ball.seq, roll).changes,
      );
    });
    // The simulator may have consumed part of the batch during inference.
    for (const item of late) {
      const next = item.ball.seq;
      if (!this.continuous || !db.prepare('SELECT 1 FROM pending_calls WHERE seq=?').get(next))
        continue;
      const actual = this.store.ballsAfter(next - 1, next, 1)[0];
      if (actual?.commentarySource === 'trigram' && category(actual) === item.kind) {
        const update = this.saveCorrection(actual, lines[items.indexOf(item)]);
        emit?.(update);
      }
    }
    return true;
  }
  // Only use spare capacity for missed deadlines. Keep the original provenance
  // visible in replay and never touch the match snapshot or scoring.
  async finishMiss(generate: (b: Ball, k: Outcome) => Promise<string>) {
    const db = this.store.db;
    const pending = db.prepare('SELECT seq FROM pending_calls ORDER BY seq LIMIT 1').get();
    if (!pending) return;
    const seq = Number(pending.seq);
    const b = this.store.ballsAfter(seq - 1, seq, 1)[0];
    if (!b || b.commentarySource !== 'trigram') throw Error('Invalid pending call');
    const kind = category(b)!;
    const line = await generate(b, kind);
    if (!constraints(kind).regex.test(line)) throw Error('Rejected recovery');
    return this.saveCorrection(b, line);
  }
  private saveCorrection(b: Ball, line: string) {
    const { db } = this.store;
    const seq = b.seq;
    const commentary =
      line.replace('BAT', b.batterName).replace('BOWL', b.bowlerName) + ' ' + context(b)[0];
    this.store.transaction(() => {
      this.store.updateCommentary(seq, commentary, 'vps_llm', localModel);
      db.prepare('DELETE FROM pending_calls WHERE seq=?').run(seq);
    });
    return {
      type: 'commentary' as const,
      seq,
      commentary,
      source: 'vps_llm' as const,
      model: localModel,
    };
  }
  async prepare(generate: (items: Brief[]) => Promise<Record<string, unknown> | null>) {
    const db = this.store.db;
    if (db.prepare('SELECT 1 FROM prepared_commentary LIMIT 1').get()) return;
    const { state, seq } = this.store.snapshot();
    let current = state;
    const items: Brief[] = [];
    const insert = db.prepare('INSERT INTO prepared_commentary(seq,roll) VALUES(?,?)');
    this.store.transaction(() => {
      // Leave three deliveries for network latency. Publish the same rolls even
      // if generation fails so the model can never influence who wins.
      for (let i = 1; i <= 21; i++) {
        const roll = randomInt(1_000_000) / 1_000_000;
        const b = generateBall(current, seq + i, () => roll);
        current = b.state;
        insert.run(b.seq, roll);
        if (i > 3) items.push(brief(b));
      }
    });
    const reply = await generate(items);
    if (!reply) return;
    const save = db.prepare('UPDATE prepared_commentary SET line=? WHERE seq=?');
    this.store.transaction(() => {
      for (const item of items) {
        const line = reply[String(item.seq)];
        if (generatedLine(item, line) || validLine(item, line)) save.run(line, item.seq);
      }
    });
  }
}
