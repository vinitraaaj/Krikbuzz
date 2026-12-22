import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.js';
import { SummaryQueue } from '../server/summary-queue.js';
import { inningsPlan } from '../server/innings.js';
import { Commentary } from '../server/commentary.js';
import { localModel } from '../server/local-call.js';
import { generateBall, initialState } from '../server/engine.js';
import type { MatchState } from '../shared/types.js';

const zero = 'TEAM posted SCORE in OVERS.|No batter scored.|FOURS and SIXES brought POWER.';
const chase =
  'TEAM made SCORE in OVERS.|PLAYER led the batting with RUNS from BALLS.|TEAM scored POWER from FOURS and SIXES.';
function setup(path = ':memory:') {
  const store = new Store(path);
  store.init(initialState());
  new Commentary(store);
  return store;
}
function reserve(store: Store, n: number) {
  for (let i = 1; i <= n; i++)
    store.db
      .prepare('INSERT INTO prepared_commentary VALUES(?,?,?)')
      .run(store.snapshot().seq + i, 0.1, 'reserved');
}
function tick(store: Store, q: SummaryQueue, roll = 0.1) {
  const { state, seq } = store.snapshot();
  const b = generateBall(state, seq + 1, () => roll);
  return store.transaction(() => {
    store.db.prepare('DELETE FROM prepared_commentary WHERE seq=?').run(b.seq);
    store.saveBall(b);
    if (b.state.status !== 'live') return q.publish(b);
  });
}
test('private drafts stay invisible until the final transaction, then publish exactly three highlights', async () => {
  const store = setup();
  try {
    const q = new SummaryQueue(store, async () => zero);
    for (let i = 0; i < 15; i++) tick(store, q);
    reserve(store, 15);
    assert.equal(await q.run(() => assert.fail()), true);
    assert.deepEqual(store.summaries(), []);
    assert.equal(store.snapshot().seq, 15);
    for (let i = 0; i < 14; i++) assert.equal(tick(store, q), undefined);
    const event = tick(store, q)!;
    assert.equal(event.model, localModel);
    assert.deepEqual(event.highlights, [
      'India posted 0/0 in 5.0 overs. Australia need 1 to win.',
      'No batter scored.',
      '0 fours and 0 sixes brought 0 runs.',
    ]);
    assert.deepEqual(store.summaries()[0].highlights, event.highlights);
    const second = tick(store, q, 0.68)!;
    assert.equal(second.pending, true);
    const recovery = new SummaryQueue(store, async () => chase);
    await recovery.run((e) => {
      assert.equal(e.innings, 2);
      assert.deepEqual(e.highlights, [
        'Australia made 4/0 in 0.1 overs. Australia won by 10 wickets.',
        'Travis Head led the batting with 4 from 1 ball.',
        'Australia scored 4 runs from 1 four and 0 sixes.',
      ]);
    });
    assert.equal(store.summaries().length, 2);
    assert.ok(store.summaries().every((s) => s.model === localModel));
  } finally {
    store.close();
  }
});
test('invalid score, unsupported claim, missing line and extra line fail validation', () => {
  let s = initialState();
  for (let i = 1; i <= 30; i++) s = generateBall(s, i, () => 0.1).state;
  const plan = inningsPlan(s);
  for (const bad of [
    zero.replace('SCORE', '555/2'),
    zero + '|Extras.',
    zero.split('|')[0],
    chase,
    zero.replace('posted', 'invented'),
  ])
    assert.throws(() => plan.render(bad));
  assert.throws(() => inningsPlan(initialState()));
});
test('failed summary survives restart and a retry updates only its original innings', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'g2-'));
  const path = join(dir, 'app.sqlite');
  let store = setup(path);
  try {
    const q = new SummaryQueue(store, async () => 'bad reply');
    for (let i = 0; i < 30; i++) tick(store, q);
    await q.run(() => assert.fail());
    assert.equal(store.summaries()[0].pending, true);
    store.close();
    store = setup(path);
    const worker = new SummaryQueue(store, async () => zero);
    assert.equal(await worker.run(() => assert.fail(), 0), false);
    const before = store.snapshot();
    assert.ok(await worker.run((e) => assert.equal(e.seq, 30), Date.now() + 30000));
    assert.deepEqual(store.snapshot(), before);
    assert.equal(store.summaries()[0].source, 'ai');
    assert.equal(await worker.run(() => assert.fail()), false);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('late completion publishes once even if a new innings started during inference', async () => {
  const store = setup();
  try {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const q = new SummaryQueue(store, async () => {
      await gate;
      return zero;
    });
    for (let i = 0; i < 19; i++) tick(store, q);
    reserve(store, 11);
    const events: number[] = [];
    const work = q.run((e) => events.push(e.innings));
    for (let i = 0; i < 11; i++) tick(store, q);
    tick(store, q, 0.68);
    release();
    await work;
    assert.deepEqual(events, [1]);
    assert.equal(store.summaries()[0].pending, true);
    assert.equal(store.summaries()[1].model, localModel);
  } finally {
    store.close();
  }
});
test('historical work runs only with a full ball buffer and preserves the original record', async () => {
  const store = setup();
  try {
    let state: MatchState = initialState();
    for (let i = 1; i <= 30; i++) {
      const b = generateBall(state, i, () => 0.1);
      state = b.state;
      store.saveBall(b);
    }
    store.saveSummary(1, 1, ['old', 'three', 'facts'], 'template');
    const worker = new SummaryQueue(store, async () => zero);
    assert.equal(await worker.run(() => assert.fail()), false);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM summary_jobs').get()!.n, 0);
    reserve(store, 54);
    // Forecast the next terminal ball before spending spare time on history.
    assert.equal(await worker.run(() => assert.fail()), true);
    assert.ok(
      store.db.prepare('SELECT 1 FROM summary_jobs WHERE seq=60 AND draft IS NOT NULL').get(),
    );
    assert.equal(store.summaries()[0].source, 'template');
    assert.equal(await worker.run((e) => assert.ok(e.backfilled)), true);
    assert.equal(store.summaries()[0].model, localModel);
    assert.ok(store.db.prepare('SELECT 1 FROM original_summaries').get());
  } finally {
    store.close();
  }
});

import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';

test('no viewer or API key is needed to finish a summary, and reconnect includes it', async () => {
  const dir = mkdtempSync('/tmp/kb-g2-');
  const socket = join(dir, 'mock.sock');
  const previous = process.env.COMMENTARY_SOCKET;
  let requests = 0;
  const endpoint = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (req.url === '/tokenize') {
        res.end(
          JSON.stringify({
            tokens: [
              { id: 1, piece: ' takes' },
              { id: 2, piece: ' ' },
              { id: 3, piece: '.' },
            ],
          }),
        );
        return;
      }
      const { prompt, logit_bias } = JSON.parse(raw);
      const summary = prompt.startsWith('Cricket recap.');
      if (summary) {
        assert.equal(logit_bias, undefined);
        requests++;
      } else
        assert.deepEqual(logit_bias, [
          [1, 25],
          [3, 25],
        ]);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          content: summary
            ? 'T posted S in O.|No batter scored.|F and X brought Y.'
            : ' takes no run.',
          tokens_predicted: 15,
        }),
      );
    });
  });
  endpoint.listen(socket);
  await once(endpoint, 'listening');
  process.env.COMMENTARY_SOCKET = socket;
  const app = await createApp({ dbPath: ':memory:', simulate: false, seedBalls: 0 });
  try {
    const port = await app.start(0);
    for (let i = 0; i < 30; i++) app.tick(() => 0.1);
    assert.equal(app.store.summaries()[0].pending, true);
    const deadline = Date.now() + 3000;
    while (app.store.summaries()[0].pending && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(requests, 1);
    const stats = (await (
      await fetch('http://127.0.0.1:' + port + '/api/matches/demo/stats')
    ).json()) as { summaries: { model: string }[] };
    assert.equal(stats.summaries[0].model, localModel);
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=30');
    try {
      const replay = await new Promise<unknown>((resolve, reject) => {
        ws.on('message', (raw) => {
          const m = JSON.parse(raw.toString());
          if (m.type === 'replay_complete') resolve(m.summaries);
        });
        ws.once('error', reject);
        setTimeout(() => reject(Error('no replay')), 3000).unref();
      });
      assert.deepEqual(replay, stats.summaries);
    } finally {
      ws.terminate();
    }
  } finally {
    await app.close();
    endpoint.closeAllConnections();
    endpoint.close();
    if (previous === undefined) delete process.env.COMMENTARY_SOCKET;
    else process.env.COMMENTARY_SOCKET = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
