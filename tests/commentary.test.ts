import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { Store } from '../server/store.js';
import { initialState, generateBall } from '../server/engine.js';
import { Commentary, category, brief, validLine, type Brief } from '../server/commentary.js';
import { library } from '../server/library.js';

function setup(path = ':memory:', continuous = false) {
  const store = new Store(path);
  store.init(initialState());
  const editor = new Commentary(store, continuous);
  const tick = () => {
    const { state, seq } = store.snapshot();
    const ball = generateBall(state, seq + 1, editor.randomFor(seq + 1));
    store.transaction(() => {
      editor.publish(ball);
      store.saveBall(ball);
    });
    return ball;
  };
  return { store, editor, tick };
}
const compose = (item: Brief) => item.calls[0] + ' ' + item.details[0];
test('all nine outcomes get reviewed wording with no provider and no unfilled tokens', () => {
  const { store, editor } = setup();
  const kinds = new Set<string>();
  for (const roll of [0, 0.23, 0.51, 0.61, 0.68, 0.85, 0.92, 0.97, 0.99]) {
    const b = generateBall(initialState(), 1, () => roll);
    editor.publish(b);
    const kind = category(b)!;
    kinds.add(kind);
    assert.equal(b.commentarySource, 'ai_library');
    assert.ok(b.commentary && !/[{}]/.test(b.commentary));
    for (let i = 1; i <= library[kind].length; i++) {
      const item = brief({ ...b, seq: i });
      assert.ok(item.calls.every((s) => !/[{}]/.test(s)));
      assert.ok(validLine(item, compose(item)));
      assert.ok(!validLine(item, compose(item) + ' Invented wicket.'));
    }
  }
  assert.equal(kinds.size, 9);
  const records = store.db.prepare('SELECT DISTINCT line FROM commentary_library').all();
  assert.ok(records.length >= 925);
  for (const { line } of records) {
    for (const [token] of String(line).matchAll(/\{\w+\}/g))
      assert.match(
        token,
        /^\{(bat|bowl|score|personal|balls|overRuns|figures|rate|boundaries|overs|fours|sixes|extras)\}$/,
      );
  }
  const bad = generateBall(initialState(), 1, () => 0.23);
  bad.runs = 99;
  editor.publish(bad);
  assert.equal(bad.commentarySource, 'template');
  store.close();
});
test('private queue survives restart and late or invalid replies never rewrite published balls', async () => {
  const dir = mkdtempSync('/tmp/kb-batch-');
  let app = setup(dir + '/db');
  try {
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => (release = resolve));
    const pending = app.editor.prepare(async (items) => {
      assert.equal(items.length, 18);
      await waiting;
      return Object.fromEntries(
        items.map((i) => [i.seq, i.seq === 5 ? 'Made up facts' : compose(i)]),
      );
    });
    assert.equal(app.store.snapshot().seq, 0);
    assert.deepEqual(app.store.ballsAfter(0), []);
    for (let i = 0; i < 4; i++) assert.equal(app.tick().commentarySource, 'ai_library');
    release();
    await pending;
    assert.equal(app.store.ballsAfter(3)[0].commentarySource, 'ai_library');
    app.store.close();
    app = setup(dir + '/db');
    assert.equal(app.tick().commentarySource, 'ai_library');
    for (let i = 6; i <= 21; i++) {
      const b = app.tick();
      assert.equal(b.commentarySource, 'ai_batch');
      assert.equal(b.commentary, compose(brief(b)));
    }
    assert.equal(app.tick().commentarySource, 'ai_library');
    assert.equal(app.store.ballsAfter(0).length, 22);
  } finally {
    app.store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('a failed batch leaves the entire match playable and the library available', async () => {
  const { editor, store, tick } = setup();
  await assert.rejects(
    editor.prepare(async () => {
      throw Error('offline');
    }),
  );
  for (let i = 0; i < 130; i++) {
    const b = tick();
    assert.equal(b.commentarySource, 'ai_library');
    assert.ok(b.commentary);
  }
  assert.ok(store.snapshot().state.cycle > 1);
  store.close();
});

test('the last legal delivery remaining uses singular wording', () => {
  let state = initialState();
  for (let i = 1; i <= 28; i++) state = generateBall(state, i, () => 0.1).state;
  const item = brief(generateBall(state, 29, () => 0.1));
  assert.ok(item.details.includes('1 legal ball left in the innings.'));
});

test('constrained generation is checked against each outcome and rendered from its own ball', async () => {
  const { editor, tick, store } = setup();
  const calls = {
    dot: 'BOWL delivers a dot.',
    single: 'BAT takes one.',
    double: 'BAT collects two.',
    triple: 'BAT adds three.',
    four: 'BAT hits four off BOWL!',
    six: 'BAT hits six!',
    wicket: 'BOWL dismisses BAT.',
    wide: 'BOWL bowls a wide.',
    no_ball: 'BOWL bowls a no-ball.',
  };
  await editor.prepare(async (items) =>
    Object.fromEntries(
      items.map((i) => [i.seq, i.seq === 4 ? 'BAT hits ten off BOWL!' : calls[i.kind]]),
    ),
  );
  for (let i = 1; i <= 21; i++) {
    const b = tick();
    assert.equal(b.commentarySource, i <= 4 ? 'ai_library' : 'groq_generated');
    if (i > 4)
      assert.ok(
        b.commentary?.startsWith(
          calls[category(b)!].replace('BAT', b.batterName).replace('BOWL', b.bowlerName),
        ),
      );
  }
  store.close();
});

import { constraints, localModel, outcomes, type Outcome } from '../server/local-call.js';
import type { Ball } from '../shared/types.js';
const fakeCall = (_: Ball, kind: Outcome) =>
  Promise.resolve('BOWL to BAT: ' + outcomes[kind][0] + '.');
test('VPS decoding rejects wrong outcomes, made-up facts and malformed punctuation', () => {
  for (const k of Object.keys(outcomes) as Outcome[]) {
    const { regex } = constraints(k);
    for (const j of Object.keys(outcomes) as Outcome[]) {
      const line = 'BOWL to BAT: ' + outcomes[j][0] + '.';
      assert.equal(regex.test(line), j === k);
      assert.ok(!regex.test(line + ' Another six!'));
      assert.ok(!regex.test(line.slice(0, -1) + '?'));
    }
  }
});
const fakeBatch = (items: Delivery[]) =>
  Promise.all(items.map(({ ball, kind }) => fakeCall(ball, kind)));
test('private batches survive restart and cover every ball in order across matches', async () => {
  const dir = mkdtempSync('/tmp/kb-inference-');
  let app = setup(dir + '/db');
  const seqs: number[] = [];
  const infer = async (items: Delivery[]) => {
    seqs.push(...items.map((i) => i.ball.seq));
    return fakeBatch(items);
  };
  try {
    for (let i = 0; i < horizon / batchSize; i++) assert.ok(await app.editor.prepareBatch(infer));
    assert.equal(await app.editor.prepareBatch(infer), false);
    assert.deepEqual(app.store.ballsAfter(0), []);
    app.store.close();
    app = setup(dir + '/db');
    for (let i = 1; i <= 150; i++) {
      const b = app.tick();
      assert.equal(b.commentarySource, 'vps_llm');
      assert.equal(b.commentaryModel, localModel);
      assert.ok(
        b.commentary?.startsWith(
          b.bowlerName + ' to ' + b.batterName + ': ' + outcomes[category(b)!][0] + '.',
        ),
      );
      assert.equal(await app.editor.prepareBatch(infer), i % batchSize === 0);
    }
    assert.deepEqual(
      seqs,
      Array.from({ length: horizon + Math.floor(150 / batchSize) * batchSize }, (_, i) => i + 1),
    );
    assert.equal(app.store.ballsAfter(0).length, 150);
  } finally {
    app.store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('a slow or malformed completion cannot delay a delivery or overwrite replay', async () => {
  const { store, editor, tick } = setup();
  try {
    let done!: () => void;
    const waiting = new Promise<void>((resolve) => {
      done = resolve;
    });
    const late = editor.prepareBatch(async (items) => {
      await waiting;
      return fakeBatch(items);
    });
    const first = tick();
    assert.equal(first.commentarySource, 'ai_library');
    done();
    await late;
    assert.deepEqual(store.ballsAfter(0), [first]);
    await assert.rejects(
      editor.prepareBatch(async () => Array(batchSize).fill('An invented result!')),
    );
    assert.equal(tick().commentarySource, 'vps_llm');
    await editor.prepareBatch(fakeBatch);
    assert.equal(tick().commentarySource, 'vps_llm');
  } finally {
    store.close();
  }
});

import { quickCall } from '../server/trigram.js';
test('all outcomes stay grounded under word model sampling', () => {
  for (const k of Object.keys(outcomes) as Outcome[]) {
    const lines = new Set<string>();
    for (let i = 0; i < 150; i++) {
      const line = quickCall(k, () => i / 150);
      assert.ok(constraints(k).regex.test(line), line);
      lines.add(line);
    }
    assert.ok(lines.size >= 2);
  }
});
test('missed deadline gets a word model call, then a durable LLM update without changing play', async () => {
  const dir = mkdtempSync('/tmp/kb-repair-');
  const path = dir + '/db';
  let store = new Store(path);
  try {
    store.init(initialState());
    let editor = new Commentary(store, true);
    const b = generateBall(initialState(), 1, () => 0.68);
    store.transaction(() => {
      editor.publish(b);
      store.saveBall(b);
    });
    assert.equal(b.commentarySource, 'trigram');
    assert.ok(b.commentary?.length);
    store.close();
    store = new Store(path);
    editor = new Commentary(store, true);
    await assert.rejects(editor.finishMiss(async () => 'Invented wicket!'));
    const update = await editor.finishMiss(fakeCall);
    const saved = store.ballsAfter(0)[0];
    assert.equal(saved.commentarySource, 'vps_llm');
    assert.equal(saved.initialCommentarySource, 'trigram');
    assert.equal(saved.commentary, update?.commentary);
    assert.deepEqual(saved.state, b.state);
    assert.equal(await editor.finishMiss(fakeCall), undefined);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('late inference repairs the matching provisional delivery without another model request', async () => {
  const { store, editor, tick } = setup(':memory:', true);
  try {
    const corrected: number[] = [];
    const late = editor.prepareBatch(fakeBatch, (event) => corrected.push(event.seq));
    const first = tick();
    const second = tick();
    await late;
    assert.deepEqual(corrected, [first.seq, second.seq]);
    const [a, b] = store.ballsAfter(0);
    assert.equal(a.initialCommentarySource, 'trigram');
    assert.equal(a.commentarySource, 'vps_llm');
    assert.deepEqual(a.state, first.state);
    assert.deepEqual(b.state, second.state);
    assert.equal(b.commentarySource, 'vps_llm');

    assert.equal(await editor.finishMiss(fakeCall), undefined);
  } finally {
    store.close();
  }
});

import { callPlan, type Delivery, batchSize, horizon } from '../server/local-call.js';
test('batch decoder binds generated phrases to ordered outcomes and rejects shifted text', () => {
  const items = [0, 0.23, 0.51, 0.61, 0.68, 0.85, 0.92, 0.97, 0.99].map((roll, i) => {
    const ball = generateBall(initialState(), i + 1, () => roll);
    return { ball, kind: category(ball)! };
  });
  const phrases = {
    dot: ' gets nothing.',
    single: ' scores one!',
    double: ' takes two.',
    triple: ' adds three.',
    four: ' hits four!',
    six: ' scores six!',
    wide: ' bowls a wide.',
    no_ball: ' delivers a no-ball.',
    wicket: ' gets BAT out!',
  };
  const raw = items.map((i) => phrases[i.kind]).join('');
  const plan = callPlan(items);
  const lines = plan.parse(raw);
  assert.equal(lines.length, 9);
  for (const [i, line] of lines.entries()) assert.match(line, constraints(items[i].kind).regex);
  assert.throws(() => plan.parse(raw.replace('two', 'six')));
  assert.throws(() => plan.parse(raw.slice(0, -1)));
  assert.throws(() => plan.parse(raw + ' scores one.'));
  assert.throws(() => callPlan([...items, items[0]]));
});
