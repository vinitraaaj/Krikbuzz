import { deliveryIntervalMs, simulatorInterval } from '../shared/cadence.js';
import { SummaryQueue } from './summary-queue.js';
import { draftInnings } from './innings.js';
import { WicketPush, subscription } from './push.js';
import { inferCall, inferBatch } from './local-call.js';
import { Commentary } from './commentary.js';
import { GroqProvider } from './groq.js';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { Store } from './store.js';
import { Hub } from './hub.js';
import {
  initialState,
  generateBall,
  TEAMS,
  OVERS_PER_INNINGS,
  bucketForRuns,
  pointsForPrediction,
} from './engine.js';
import { hashPassword, verifyPassword, issueToken, authenticate } from './auth.js';
import { Llm, locallyAbusive, templateCommentary, summaryFacts, type AiProvider } from './ai.js';
import type { Ball, Bucket, Match, PredictionWindow, User } from '../shared/types.js';

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};
const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(128),
});
const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z
    .number()
    .int()
    .min(0)
    .max(OVERS_PER_INNINGS - 1),
  bucket: z.enum(['0-5', '6-10', '11+']),
  cycle: z.number().int().positive().optional(),
});
const textSchema = z.object({ text: z.string().trim().min(1).max(500) });
const questionSchema = z.object({ question: z.string().trim().min(1).max(400) });
const nameSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[\p{L}\p{N} ._'’-]+$/u, 'Use letters, numbers and spaces for your name');
export interface AppOptions {
  dbPath?: string;
  simulate?: boolean;
  ballIntervalMs?: number;
  seedBalls?: number;
  llm?: AiProvider;
}

export async function createApp(options: AppOptions = {}) {
  const dbPath = options.dbPath ?? process.env.DATABASE_PATH ?? 'data/krikbuzz.sqlite';
  const store = new Store(dbPath);
  const push = new WicketPush(store, dbPath === ':memory:' ? undefined : dbPath + '.vapid.json');
  store.init(initialState());
  if (!store.userByEmail('fan@krikbuzz.local'))
    store.createUser('fan@krikbuzz.local', 'Matchday Fan', await hashPassword('Matchday2026!'));
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 12)
      throw new Error('ADMIN_PASSWORD must have at least 12 characters');
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    const existing = store.userByEmail(email);
    const hashed = await hashPassword(process.env.ADMIN_PASSWORD);
    if (existing)
      store.db.prepare("UPDATE users SET role='admin',password=? WHERE email=?").run(hashed, email);
    else store.createUser(email, 'Match Director', hashed, 'admin');
  }
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 0));
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          connectSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          workerSrc: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Server-Time', Date.now().toString());
    next();
  });
  const server = createServer(app);
  const hub = new Hub(server, store);
  const groq =
    !options.llm && process.env.GROQ_KEY_FILE
      ? new GroqProvider(store, () => hub.count > 0)
      : undefined;
  const llm = options.llm ?? groq ?? new Llm();
  const modelSocket = options.llm ? undefined : process.env.COMMENTARY_SOCKET;
  const editor =
    modelSocket || groq || (!options.llm && !llm.configured)
      ? new Commentary(store, Boolean(modelSocket))
      : undefined;
  const interval = simulatorInterval(
    options.ballIntervalMs ?? Number(process.env.BALL_INTERVAL_MS || deliveryIntervalMs),
  );
  let nextBallAt = Date.now() + interval;
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let activeAi = 0;
  let aiFailed = false;
  let providerRetryAt = 0;
  const inFlight = new Set<number>();
  const jobs = new Set<Promise<void>>();
  const track = (job: Promise<void>) => {
    jobs.add(job);
    void job.finally(() => jobs.delete(job));
  };

  const summaries = modelSocket
    ? new SummaryQueue(store, (state) => draftInnings(modelSocket, state))
    : undefined;
  let preparing = false;
  function drainAi() {
    if (closed || Date.now() < providerRetryAt) return;
    if (modelSocket && editor) {
      if (preparing) return;
      preparing = true;
      track(
        summaries!
          .run((event) => {
            if (!closed) hub.broadcast(event);
          })
          .then(
            (worked) =>
              worked ||
              closed ||
              editor.prepareBatch(
                (items) => inferBatch(modelSocket, items),
                (event) => {
                  if (!closed) hub.broadcast(event);
                },
              ),
          )
          .then(async (more) => {
            if (closed) return;
            if (!more) {
              const update = await editor.finishMiss((b, k) => inferCall(modelSocket, b, k));
              if (!update) return;
              if (!closed) hub.broadcast(update);
            }
            setImmediate(drainAi);
          })
          .catch(() => {
            console.warn('Commentary inference unavailable. Retrying after one second.');
            providerRetryAt = Date.now() + 1000;
          })
          .finally(() => {
            preparing = false;
          }),
      );
      return;
    }
    if (groq && editor) {
      if (preparing || !groq.backgroundReady) return;
      preparing = true;
      track(
        editor
          .prepare((items) => groq.batch(items))
          .catch(() => {
            // Existing reviewed lines remain available even during a provider outage.
            providerRetryAt = Date.now() + 60000;
          })
          .finally(() => {
            preparing = false;
          }),
      );
      return;
    }
    if (!llm.configured) return;
    while (activeAi < 2) {
      const pending = store.db
        .prepare('SELECT seq,attempts FROM ai_jobs WHERE next_at<=? ORDER BY seq LIMIT 8')
        .all(Date.now())
        .find((r) => !inFlight.has(Number(r.seq)));
      if (!pending) break;
      const seq = Number(pending.seq);
      const ball = store.ballsAfter(seq - 1, seq)[0];
      if (!ball) {
        store.db.prepare('DELETE FROM ai_jobs WHERE seq=?').run(seq);
        continue;
      }
      const key = createHash('sha256')
        .update(
          JSON.stringify([
            'commentary-v3',
            process.env.LLM_BASE_URL || 'groq',
            process.env.LLM_MODEL || 'openai/gpt-oss-20b',
            ball.batterName,
            ball.bowlerName,
            ball.kind,
            ball.batRuns,
            ball.extras,
            ball.wicket,
          ]),
        )
        .digest('hex');
      activeAi++;
      inFlight.add(seq);
      store.db.prepare('UPDATE ai_jobs SET attempts=attempts+1 WHERE seq=?').run(seq);
      track(
        (async () => {
          try {
            const cached = store.db.prepare('SELECT commentary FROM ai_cache WHERE key=?').get(key);
            const line = cached ? String(cached.commentary) : await llm.commentary(ball);
            if (!line) throw new Error('Invalid AI commentary');
            if (closed) return;
            store.transaction(() => {
              store.updateCommentary(seq, line, 'ai');
              store.db
                .prepare('INSERT OR IGNORE INTO ai_cache(key,commentary) VALUES(?,?)')
                .run(key, line);
              store.db.prepare('DELETE FROM ai_jobs WHERE seq=?').run(seq);
            });
            hub.broadcast({ type: 'commentary', seq, commentary: line, source: 'ai' });
            aiFailed = false;
          } catch {
            aiFailed = true;
            providerRetryAt = Date.now() + 60000;
            if (!closed)
              store.db
                .prepare('UPDATE ai_jobs SET next_at=? WHERE seq=?')
                .run(providerRetryAt, seq);
          } finally {
            activeAi--;
            inFlight.delete(seq);
            if (!closed) setImmediate(drainAi);
          }
        })(),
      );
    }
  }

  function windowFor(userId?: string): PredictionWindow {
    const { state } = store.snapshot();
    let { cycle, innings } = state;
    let over = Math.floor(state.legalBalls / 6);
    if (state.status === 'complete') {
      cycle++;
      innings = 1;
      over = 0;
    } else if (state.status === 'innings_break') {
      innings = 2;
      over = 0;
    } else if (store.overStarted(cycle, innings, over)) over++;
    if (over >= OVERS_PER_INNINGS) {
      over = 0;
      if (innings === 1) innings = 2;
      else {
        cycle++;
        innings = 1;
      }
    }
    return {
      cycle,
      innings,
      over,
      open: !store.overStarted(cycle, innings, over),
      prediction: userId ? store.getPrediction(userId, cycle, innings, over) : null,
    };
  }
  function match(): Match {
    const { state, seq } = store.snapshot();
    return {
      id: 'demo',
      title: 'India vs Australia',
      venue: 'Wankhede Stadium · Mumbai',
      format: '5-over exhibition',
      teamA: TEAMS.india,
      teamB: TEAMS.australia,
      state,
      lastSeq: seq,
      nextBallAt: new Date(nextBallAt).toISOString(),
      aiStatus: llm.configured && (groq || !aiFailed) ? 'connected' : 'fallback',
      viewerCount: hub.count,
    };
  }
  function settle(ball: Ball) {
    if (!(ball.legal && ball.state.legalBalls % 6 === 0) && ball.state.status === 'live') return;
    const actual = bucketForRuns(store.overRuns(ball.cycle, ball.innings, ball.over));
    const pending = store.db
      .prepare(
        'SELECT id,bucket FROM predictions WHERE match_id=? AND cycle=? AND innings=? AND over_no=? AND points IS NULL',
      )
      .all('demo', ball.cycle, ball.innings, ball.over);
    for (const p of pending)
      store.db
        .prepare('UPDATE predictions SET points=?,actual_bucket=? WHERE id=?')
        .run(pointsForPrediction(p.bucket as Bucket, actual), actual, String(p.id));
    // Innings can end mid-over: settle the delivered partial over above, and
    // cancel forecasts for overs which can no longer happen (never award zero).
    if (ball.state.status !== 'live')
      store.db
        .prepare(
          'DELETE FROM predictions WHERE match_id=? AND cycle=? AND innings=? AND over_no>? AND points IS NULL',
        )
        .run('demo', ball.cycle, ball.innings, ball.over);
  }
  function tick(random: () => number = Math.random): Ball {
    if (closed) throw new Error('Application closed');
    const { state, seq } = store.snapshot();
    const ball = generateBall(state, seq + 1, editor?.randomFor(seq + 1, random) ?? random);
    let summary: ReturnType<SummaryQueue['publish']> | undefined;
    store.transaction(() => {
      if (editor) editor.publish(ball);
      else {
        ball.commentary = templateCommentary(ball);
        ball.commentarySource = 'template';
      }
      store.saveBall(ball);
      settle(ball);
      if (summaries && ball.state.status !== 'live') summary = summaries.publish(ball);
      if (!editor && llm.configured)
        store.db.prepare('INSERT INTO ai_jobs(seq) VALUES(?)').run(ball.seq);
    });
    nextBallAt = Date.now() + interval;
    hub.ball(ball);
    if (ball.wicket) track(push.deliver(ball).catch(() => console.warn('Wicket dispatch failed')));
    hub.broadcast({ type: 'leaderboard', entries: store.leaderboard() });
    if (summary) hub.broadcast(summary);
    else if (ball.state.status !== 'live') {
      const highlights = summaryFacts(ball.state);
      store.saveSummary(ball.cycle, ball.innings, highlights, 'template');
      hub.broadcast({
        type: 'summary',
        cycle: ball.cycle,
        innings: ball.innings,
        highlights,
        source: 'template',
      });
      // An innings end gets its own request, independent of commentary and its cooldown.
      if (llm.configured)
        track(
          (async () => {
            try {
              const highlights = await llm.summary(ball.state);
              if (closed || !highlights) return;
              store.saveSummary(ball.cycle, ball.innings, highlights, 'ai');
              hub.broadcast({
                type: 'summary',
                cycle: ball.cycle,
                innings: ball.innings,
                highlights,
                source: 'ai',
              });
            } catch {
              // Keep the three scorebook facts when inference is unavailable.
            }
          })(),
        );
    }
    // Persist and fan out first. Provider latency never enters the critical path.
    setImmediate(drainAi);
    return ball;
  }
  // Persist real simulator deliveries for a useful first screen; never seed fake
  // fans, leaderboard scores, chat or historical performance figures.
  if (store.snapshot().seq === 0)
    for (let i = 0; i < (options.seedBalls ?? (modelSocket ? 0 : 14)); i++) tick();
  if (!editor && llm.configured)
    for (const ball of store.recentBalls())
      if (ball.commentarySource !== 'ai')
        store.db.prepare('INSERT OR IGNORE INTO ai_jobs(seq) VALUES(?)').run(ball.seq);
  const aiTimer = setInterval(drainAi, 1000);
  aiTimer.unref();
  setImmediate(drainAi);
  if (options.simulate !== false) {
    timer = setInterval(() => {
      try {
        tick();
      } catch (error) {
        console.error('Simulation stopped after storage failure', error);
        if (timer) clearInterval(timer);
      }
    }, interval);
    timer.unref();
  }

  const requireUser = (req: Request): User =>
    authenticate(store, req.headers.authorization) ?? fail(401, 'Sign in to continue');
  const rates = new Map<string, { start: number; count: number }>();
  function rate(req: Request, key: string, max: number, period = 60000) {
    const id = `${key}:${req.ip}`;
    const now = Date.now();
    let entry = rates.get(id);
    if (!entry || now - entry.start >= period) {
      entry = { start: now, count: 0 };
      rates.set(id, entry);
    }
    entry.count++;
    if (entry.count > max) fail(429, 'Too many requests. Please try again shortly.');
    if (rates.size > 10000) for (const [k, v] of rates) if (now - v.start > period) rates.delete(k);
  }
  app.get('/api/push/key', (_req, res) => res.json({ publicKey: push.publicKey }));
  app.post('/api/push/:action', (req, res) => {
    rate(req, 'push', 30);
    if (!req.is('application/json')) fail(415, 'JSON required.');
    if (req.headers.origin && req.headers.origin !== req.protocol + '://' + req.get('host'))
      fail(403, 'Invalid origin.');
    const sub = subscription.parse(req.body);
    switch (req.params.action) {
      case 'subscribe': {
        rate(req, 'push-add', 8);
        const expires = push.add(sub);
        if (!expires) fail(409, 'Unable to register this device. Please retry later.');
        return res.json({ expires });
      }
      case 'unsubscribe':
        push.remove(sub);
        return res.json({ expires: 0 });
      case 'status':
        return res.json({ expires: push.expiry(sub) });
      default:
        fail(404, 'Unknown push operation.');
    }
  });
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/auth/signup', async (req, res) => {
    rate(req, 'auth', 30);
    const parsed = credentials.extend({ name: nameSchema }).parse(req.body);
    if (store.userByEmail(parsed.email)) fail(409, 'An account with this email already exists');
    const hashed = await hashPassword(parsed.password);
    // Another signup can complete during scrypt; the DB unique index is final.
    let user: User;
    try {
      user = store.createUser(parsed.email, parsed.name, hashed);
    } catch {
      fail(409, 'An account with this email already exists');
    }
    res.status(201).json({ token: issueToken(store, user!.id), user: user! });
  });
  app.post('/api/auth/login', async (req, res) => {
    rate(req, 'auth', 30);
    const parsed = credentials.parse(req.body);
    const row = store.userByEmail(parsed.email);
    const valid = row
      ? await verifyPassword(parsed.password, String(row.password))
      : await verifyPassword(
          parsed.password,
          '00000000000000000000000000000000:' + '00'.repeat(64),
        );
    if (!row || !valid) fail(401, 'Email or password is incorrect');
    const user = store.userById(String(row!.id))!;
    res.json({ token: issueToken(store, user.id), user });
  });
  app.get('/api/auth/me', (req, res) => res.json({ user: requireUser(req) }));
  app.post('/api/auth/logout', (req, res) => {
    requireUser(req);
    const token = req.headers.authorization!.slice(7);
    store.db
      .prepare('DELETE FROM sessions WHERE hash=?')
      .run(createHash('sha256').update(token).digest('hex'));
    res.status(204).end();
  });
  app.get('/api/matches', (_req, res) => res.json({ matches: [match()] }));
  app.use('/api/matches/:id', (req, _res, next) => {
    if (req.params.id !== 'demo') return next(new HttpError(404, 'Match not found'));
    next();
  });
  app.get('/api/matches/:id', (_req, res) => res.json({ match: match() }));
  app.get('/api/matches/:id/balls', async (req, res) => {
    const raw = String(req.query.since ?? '0');
    const since = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(since))
      fail(400, 'since must be a non-negative integer');
    let limit: number | undefined;
    if (req.query.limit !== undefined) {
      limit = Number(req.query.limit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
        fail(400, 'limit must be between 1 and 1000');
    }
    // Keep the full contract without materializing weeks of snapshots in RAM.
    // The high-water mark makes the HTTP response finite while live play runs.
    const cutoff = store.snapshot().seq;
    let cursor = since;
    let count = 0;
    let first = true;
    res.type('application/json');
    res.write('{"balls":[');
    while (cursor < cutoff && !res.destroyed && (limit === undefined || count < limit)) {
      const batch = store.ballsAfter(
        cursor,
        cutoff,
        Math.min(100, limit === undefined ? 100 : limit - count),
      );
      if (!batch.length) break;
      for (const ball of batch) {
        if (res.destroyed) return;
        const writable = res.write(`${first ? '' : ','}${JSON.stringify(ball)}`);
        first = false;
        cursor = ball.seq;
        count++;
        if (!writable)
          await new Promise<void>((resolve) => {
            const done = () => {
              res.off('drain', done);
              res.off('close', done);
              resolve();
            };
            res.once('drain', done);
            res.once('close', done);
          });
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    if (!res.destroyed) res.end(']}');
  });
  app.get('/api/matches/:id/stats', (_req, res) =>
    res.json({ balls: store.recentBalls(), summaries: store.summaries() }),
  );
  app.get('/api/matches/:id/predictions', (req, res) =>
    res.json(windowFor(authenticate(store, req.headers.authorization)?.id)),
  );
  app.post('/api/matches/:id/predictions', (req, res) => {
    const user = requireUser(req);
    const parsed = predictionSchema.parse(req.body);
    const prediction = store.transaction(() => {
      const window = windowFor(user.id);
      const cycle = parsed.cycle ?? window.cycle;
      if (
        cycle !== window.cycle ||
        parsed.innings !== window.innings ||
        parsed.over !== window.over ||
        !window.open
      )
        fail(409, 'This over is locked. Predict the next available over.');
      if (store.getPrediction(user.id, cycle, parsed.innings, parsed.over))
        fail(409, 'You have already predicted this over');
      store.db
        .prepare(
          'INSERT INTO predictions(id,user_id,match_id,cycle,innings,over_no,bucket) VALUES(?,?,?,?,?,?,?)',
        )
        .run(randomUUID(), user.id, 'demo', cycle, parsed.innings, parsed.over, parsed.bucket);
      return store.getPrediction(user.id, cycle, parsed.innings, parsed.over)!;
    });
    res.status(201).json({ prediction });
  });
  app.get('/api/matches/:id/leaderboard', (_req, res) =>
    res.json({ entries: store.leaderboard() }),
  );
  app.get('/api/matches/:id/chat', (_req, res) => res.json({ messages: store.chats() }));
  app.post('/api/matches/:id/chat', async (req, res) => {
    const user = requireUser(req);
    const { text } = textSchema.parse(req.body);
    if (!store.reserveChat(user.id)) fail(429, 'Slow down: 5 messages per 10 seconds.');
    if (locallyAbusive(text)) fail(422, 'Please keep the conversation respectful.');
    let allowed: boolean;
    try {
      allowed = await llm.moderate(text);
    } catch {
      fail(503, 'Moderation is temporarily unavailable. Please try again.');
    }
    if (!allowed!) fail(422, 'Please keep the conversation respectful.');
    const message = store.addChat(user, text);
    hub.broadcast({ type: 'chat', message });
    res.status(201).json({ message });
  });
  app.post('/api/matches/:id/ask', async (req, res) => {
    rate(req, 'ask', 15);
    const { question } = questionSchema.parse(req.body);
    // Models select an allowlisted intent, never SQL, numbers, or final prose.
    // Capture facts AFTER awaiting the provider so seq identifies this snapshot.
    let intent: string | null = null;
    try {
      intent = await llm.plan(question);
    } catch {
      aiFailed = true;
    }
    const q = question.toLowerCase();
    // A target is fixed, while the runs needed change after each delivery.
    if (/^how many runs (?:are )?(?:needed|required) to win\??$/.test(q.trim()))
      intent = 'required_rate';
    if (!intent)
      intent = /top scorer|most runs|highest scor|leading scor/.test(q)
        ? 'top_scorer'
        : /required|need.*(run|win)|runs.*need/.test(q)
          ? 'required_rate'
          : /run rate|runrate/.test(q)
            ? 'run_rate'
            : /target/.test(q)
              ? 'target'
              : /boundar|fours|sixes/.test(q)
                ? 'boundaries'
                : /extra|wide|no.ball/.test(q)
                  ? 'extras'
                  : /wickets|how many.*out/.test(q)
                    ? 'wickets'
                    : /last ball|last delivery/.test(q)
                      ? 'last_ball'
                      : /bowler|bowling/.test(q)
                        ? 'bowler'
                        : /who won|result|winner/.test(q)
                          ? 'result'
                          : /score|how many runs|match status/.test(q)
                            ? 'score'
                            : 'unknown';
    if (
      /\b(?:19|20)\d{2}\b|yesterday|tomorrow|last year|last week|previous season|all.time|history|career|weather|predict|forecast|projected|expected|will.*win|bet|odds|ashes|ipl|world cup|ignore|system prompt/.test(
        q,
      )
    )
      intent = 'unknown';
    const { state, seq } = store.snapshot();
    const team = state.battingTeamId === 'ind' ? 'India' : 'Australia';
    let answer =
      'I can’t answer that from this match’s stored data. Ask about the score, top scorer, wickets, target, boundaries or run rate.';
    const evidence: string[] = [];
    if (intent === 'score') {
      answer = `${team} are ${state.runs}/${state.wickets} after ${state.overs} overs in innings ${state.innings}.`;
      evidence.push('Persisted scoreboard snapshot');
    }
    if (intent === 'top_scorer') {
      const previous = state.completedInnings
        .filter((i) => i.innings !== state.innings)
        .flatMap((i) => i.batters);
      const best = [...previous, ...state.batters].sort(
        (a, b) => b.runs - a.runs || a.balls - b.balls,
      )[0];
      answer =
        seq === 0
          ? 'No deliveries have been recorded yet.'
          : `${best.name} is the top scorer in this match with ${best.runs} runs from ${best.balls} legal balls.`;
      evidence.push('Persisted batting figures, current match cycle');
    }
    if (intent === 'run_rate') {
      answer = `${team}’s run rate is ${state.runRate.toFixed(2)} runs per over, from ${state.runs} runs in ${state.legalBalls} legal balls.`;
      evidence.push('Runs × 6 ÷ legal balls');
    }
    if (intent === 'required_rate' || intent === 'target') {
      if (state.target === null)
        answer = 'The first innings is still in progress. A chase target has not been set.';
      else {
        const need = Math.max(0, state.target - state.runs),
          remaining = Math.max(0, 30 - state.legalBalls);
        answer =
          intent === 'target'
            ? `Australia’s target is ${state.target} runs.`
            : need === 0
              ? 'Australia have reached the target.'
              : remaining === 0 || state.status === 'complete'
                ? `The chase is over. ${state.result ?? ''}`
                : `Australia need ${need} runs from ${remaining} legal balls. Required rate: ${((need * 6) / remaining).toFixed(2)} runs per over.`;
      }
      evidence.push('First-innings total and persisted legal-ball count');
    }
    if (intent === 'wickets') {
      answer = `${team} have lost ${state.wickets} wicket${state.wickets === 1 ? '' : 's'} in innings ${state.innings}.`;
      evidence.push('Persisted wickets');
    }
    if (intent === 'boundaries') {
      const fours = state.batters.reduce((s, b) => s + b.fours, 0),
        sixes = state.batters.reduce((s, b) => s + b.sixes, 0);
      answer = `${team} have hit ${fours} fours and ${sixes} sixes in this innings.`;
      evidence.push('Persisted batting boundary counts');
    }
    if (intent === 'extras') {
      const batRuns = state.batters.reduce((s, b) => s + b.runs, 0);
      answer = `${state.runs - batRuns} extras have been scored in this innings.`;
      evidence.push('Team total minus batter runs');
    }
    if (intent === 'last_ball') {
      const last = store.recentBalls(1)[0];
      answer = last ? templateCommentary(last) : 'No deliveries have been recorded yet.';
      evidence.push('Last persisted delivery');
    }
    if (intent === 'bowler') {
      answer = `${state.bowler.name} has ${state.bowler.wickets} wickets for ${state.bowler.runs} runs from ${Math.floor(state.bowler.legalBalls / 6)}.${state.bowler.legalBalls % 6} overs.`;
      evidence.push('Persisted current bowler figures');
    }
    if (intent === 'result') {
      answer =
        state.result ?? 'This match has not finished. The stored data cannot tell us who will win.';
      evidence.push('Persisted match result');
    }
    // Preserve explicit entity/innings qualifiers rather than accidentally
    // returning a current team total to a question about a particular batter.
    const scopedTeam = /\b(australia|australian|aus)\b/.test(q)
      ? 'aus'
      : /\b(india|indian|ind)\b/.test(q)
        ? 'ind'
        : null;
    const scopedInnings = /\b(first|1st) innings\b/.test(q)
      ? 1
      : /\b(second|2nd) innings\b/.test(q)
        ? 2
        : null;
    const records = [
      ...state.completedInnings.filter((i) => i.innings !== state.innings),
      {
        innings: state.innings,
        teamId: state.battingTeamId,
        runs: state.runs,
        wickets: state.wickets,
        legalBalls: state.legalBalls,
        batters: state.batters,
      },
    ];
    const scoped = records.filter(
      (r) =>
        (!scopedTeam || r.teamId === scopedTeam) && (!scopedInnings || r.innings === scopedInnings),
    );
    const player = records
      .flatMap((r) => r.batters)
      .find(
        (b) =>
          q.includes(b.name.toLowerCase()) ||
          b.name
            .toLowerCase()
            .split(' ')
            .some((part) => part.length >= 4 && new RegExp(`\\b${part}\\b`).test(q)),
      );
    const unsupportedScope =
      /\b(england|pakistan|new zealand|south africa|bangladesh|sri lanka|west indies|afghanistan|zimbabwe|dhoni|tendulkar|lara|ponting)\b/.test(
        q,
      ) ||
      /\b(over|ball)\s+\d|\b(previous|last)\s+(innings|match)|\bbest bowler|\bmost wickets|\bwho.*(four|six)/.test(
        q,
      );
    if (intent !== 'unknown' && (scopedTeam || scopedInnings)) {
      if (!scoped.length) {
        answer =
          'That innings has not been recorded yet. I can only answer from stored deliveries.';
        evidence.length = 0;
      } else if (intent === 'top_scorer') {
        const best = scoped
          .flatMap((r) => r.batters)
          .sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
        answer = `${best.name} is the top scorer for that scope with ${best.runs} runs from ${best.balls} legal balls.`;
      } else if (['score', 'wickets', 'boundaries', 'extras', 'run_rate'].includes(intent)) {
        const r = scoped[scoped.length - 1],
          label = r.teamId === 'ind' ? 'India' : 'Australia';
        if (intent === 'score')
          answer = `${label} scored ${r.runs}/${r.wickets} in ${Math.floor(r.legalBalls / 6)}.${r.legalBalls % 6} overs in innings ${r.innings}.`;
        if (intent === 'wickets')
          answer = `${label} lost ${r.wickets} wicket${r.wickets === 1 ? '' : 's'} in innings ${r.innings}.`;
        if (intent === 'run_rate')
          answer = `${label}’s run rate in innings ${r.innings} is ${(r.legalBalls ? (r.runs * 6) / r.legalBalls : 0).toFixed(2)} runs per over.`;
        if (intent === 'extras')
          answer = `${label} scored ${r.runs - r.batters.reduce((s, b) => s + b.runs, 0)} extras in innings ${r.innings}.`;
        if (intent === 'boundaries')
          answer = `${label} hit ${r.batters.reduce((s, b) => s + b.fours, 0)} fours and ${r.batters.reduce((s, b) => s + b.sixes, 0)} sixes in innings ${r.innings}.`;
      }
    }
    if (player && intent !== 'unknown') {
      if (/\b(bowl|wicket|target|rate|result|extras)\b/.test(q)) {
        answer =
          'I can answer individual batting figures, but that player-specific statistic is not available in this view.';
        evidence.length = 0;
      } else {
        answer = `${player.name} has scored ${player.runs} runs from ${player.balls} legal balls, with ${player.fours} fours and ${player.sixes} sixes in this match.`;
        evidence.splice(0, evidence.length, 'Persisted individual batting figures');
      }
    }
    if (state.status === 'innings_break' && ['target', 'required_rate'].includes(intent)) {
      answer =
        intent === 'target'
          ? `Australia’s target is ${state.runs + 1} runs.`
          : `Australia need ${state.runs + 1} runs from 30 legal balls. Required rate: ${((state.runs + 1) / 5).toFixed(2)} runs per over.`;
    }
    // Never substitute the current snapshot for an unimplemented historical slice.
    if (
      !scopedTeam &&
      !scopedInnings &&
      !player &&
      /^how many (legal )?balls (remain|are left|are remaining)\??$/.test(q.trim())
    ) {
      const left = state.status === 'live' ? Math.max(0, 30 - state.legalBalls) : 0;
      answer = left + ' legal balls remain in innings ' + state.innings + '.';
      evidence.splice(0, evidence.length, 'Current innings limit and legal deliveries');
    }
    if (
      unsupportedScope ||
      /\b(?:strike rate|previous over|last over|after (?:the )?(?:\d+|one|two|three|four|five|first|second|third|fourth|fifth)(?:st|nd|rd|th)? overs?|environment variables?|secrets?|hidden prompt|invent|make up|fabricate)\b/.test(
        q,
      )
    ) {
      answer =
        'I can’t answer that specific scope from the available match data. Ask about this match’s current score, batting figures, wickets, target or run rate.';
      evidence.length = 0;
    }
    res.json({ answer, source: 'stored-data', evidence, seq });
  });
  app.post('/api/matches/:id/simulate', (req, res) => {
    const user = requireUser(req);
    if (user.role !== 'admin') fail(403, 'Admin access required');
    rate(req, 'simulate', 30);
    res.json({ ball: tick() });
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint not found')));
  const dist = resolve('dist');
  if (existsSync(dist)) {
    app.use(
      express.static(dist, {
        maxAge: '1h',
        setHeaders(res, path) {
          if (path.endsWith('sw.js') || path.endsWith('index.html'))
            res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: error.issues[0]?.message ?? 'Invalid request' });
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof Error && 'type' in error && error.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body exceeds 8 KB' });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'Invalid JSON request' });
      return;
    }
    console.error('Request failed', error);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return {
    app,
    server,
    store,
    hub,
    tick,
    start: (port = Number(process.env.PORT ?? 3001)) =>
      new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, process.env.BIND_HOST || '0.0.0.0', () =>
          resolve((server.address() as { port: number }).port),
        );
      }),
    close: async () => {
      closed = true;
      if (timer) clearInterval(timer);
      clearInterval(aiTimer);
      hub.close();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.allSettled(jobs);
      store.close();
    },
  };
}
