import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bucketForRuns,
  generateBall,
  initialState,
  pointsForPrediction,
} from '../server/engine.js';
import type { MatchState } from '../shared/types.js';

const dot = () => 0.1;
const single = () => 0.3;
const four = () => 0.7;
const wicket = () => 0.93;
const wide = () => 0.97;
const noBall = () => 0.99;

function advance(state: MatchState, count: number, random = dot, firstSeq = 1): MatchState {
  for (let index = 0; index < count; index++)
    state = generateBall(state, firstSeq + index, random).state;
  return state;
}

test('legal deliveries alone advance overs; extras do not count as batter runs or balls', () => {
  let state = initialState();
  state = generateBall(state, 1, wide).state;
  state = generateBall(state, 2, noBall).state;
  assert.equal(state.runs, 2);
  assert.equal(state.legalBalls, 0);
  assert.equal(state.overs, '0.0');
  assert.equal(state.batters[0].runs, 0);
  assert.equal(state.batters[0].balls, 0);
  state = advance(state, 6, dot, 3);
  assert.equal(state.overs, '1.0');
  assert.equal(state.runRate, 2);
  assert.equal(state.bowler.legalBalls, 6);
});

test('repeated extras at the start of an over are retained in its total', () => {
  let state = advance(initialState(), 6, four);
  assert.equal(state.currentOverRuns, 24);
  state = generateBall(state, 7, wide).state;
  const secondBowler = state.bowler.name;
  assert.equal(state.currentOverRuns, 1);
  state = generateBall(state, 8, wide).state;
  state = generateBall(state, 9, single).state;
  assert.equal(state.currentOverRuns, 3);
  assert.equal(state.bowler.name, secondBowler);
  assert.equal(state.bowler.runs, 3);
  assert.equal(state.overs, '1.1');
});

test('strike rotates on odd runs and again at the end of an over', () => {
  const initial = initialState();
  let state = generateBall(initial, 1, single).state;
  assert.equal(state.strikerId, initial.nonStrikerId);
  state = advance(state, 5, dot, 2);
  assert.equal(state.strikerId, initial.strikerId);
  assert.equal(state.batters[0].runs, 1);
  assert.equal(state.batters[0].balls, 1);
  assert.equal(state.batters[1].balls, 5);
});

test('a wicket replaces the striker; ten wickets end an innings early', () => {
  let state = initialState();
  const dismissed = state.strikerId;
  state = generateBall(state, 1, wicket).state;
  assert.equal(state.wickets, 1);
  assert.equal(state.batters.find((batter) => batter.id === dismissed)?.out, true);
  assert.equal(state.strikerId, 'ind-3');
  assert.equal(state.nonStrikerId, 'ind-2');
  state = advance(state, 9, wicket, 2);
  assert.equal(state.wickets, 10);
  assert.equal(state.legalBalls, 10);
  assert.equal(state.status, 'innings_break');
  assert.equal(state.completedInnings.length, 1);
  const second = generateBall(state, 11, dot);
  assert.equal(second.innings, 2);
  assert.equal(second.state.wickets, 0);
  assert.equal(second.state.target, 1);
});

test('no-ball grants a free hit, wide retains it, and the next legal ball consumes it', () => {
  let state = generateBall(initialState(), 1, noBall).state;
  assert.equal(state.freeHit, true);
  state = generateBall(state, 2, wide).state;
  assert.equal(state.freeHit, true);
  const protectedBall = generateBall(state, 3, wicket);
  assert.equal(protectedBall.kind, 'dot');
  assert.equal(protectedBall.wicket, false);
  assert.equal(protectedBall.state.wickets, 0);
  assert.equal(protectedBall.state.freeHit, false);
  state = generateBall(protectedBall.state, 4, wicket).state;
  assert.equal(state.wickets, 1);
});

test('five overs finish an innings; the chase can finish on an extra', () => {
  const first = advance(initialState(), 30);
  assert.equal(first.status, 'innings_break');
  assert.equal(first.overs, '5.0');
  const winningBall = generateBall(first, 31, wide);
  assert.equal(winningBall.innings, 2);
  assert.equal(winningBall.state.target, 1);
  assert.equal(winningBall.state.status, 'complete');
  assert.equal(winningBall.state.legalBalls, 0);
  assert.equal(winningBall.state.result, 'Australia won by 10 wickets');
  assert.equal(winningBall.state.completedInnings.length, 2);
  const newCycle = generateBall(winningBall.state, 32, single);
  assert.equal(newCycle.seq, 32);
  assert.equal(newCycle.cycle, 2);
  assert.equal(newCycle.innings, 1);
  assert.equal(newCycle.state.completedInnings.length, 0);
});

test('result distinguishes a tie from a successful defence', () => {
  const first = advance(initialState(), 30, single);
  const tied = advance(first, 30, single, 31);
  assert.equal(tied.status, 'complete');
  assert.equal(tied.result, 'Match tied');
  const defended = advance(first, 30, dot, 31);
  assert.equal(defended.result, 'India won by 30 runs');
});

test('input snapshots and completed innings remain immutable', () => {
  const state = initialState();
  const previous = structuredClone(state);
  const ball = generateBall(state, 1, four, '2026-12-21T00:00:00.000Z');
  assert.deepEqual(state, previous);
  assert.equal(ball.createdAt, '2026-12-21T00:00:00.000Z');
  assert.equal(ball.state.batters[0].fours, 1);
  const first = advance(initialState(), 30, four);
  const firstRecord = structuredClone(first.completedInnings[0]);
  advance(first, 5, four, 31);
  assert.deepEqual(first.completedInnings[0], firstRecord);
});

test('prediction buckets include their boundaries; scoring rewards adjacent buckets only', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
  assert.equal(pointsForPrediction('0-5', '0-5'), 10);
  assert.equal(pointsForPrediction('6-10', '11+'), 3);
  assert.equal(pointsForPrediction('11+', '6-10'), 3);
  assert.equal(pointsForPrediction('0-5', '11+'), 0);
  assert.equal(pointsForPrediction('11+', '0-5'), 0);
});

test('several simulated matches maintain arithmetic and delivery identity invariants', () => {
  let state = initialState();
  let seed = 42;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const inningsTotals = new Map<
    string,
    { runs: number; extras: number; legal: number; wickets: number }
  >();
  for (let seq = 1; seq <= 1500; seq++) {
    const ball = generateBall(state, seq, random);
    const key = `${ball.cycle}:${ball.innings}`;
    const tally = inningsTotals.get(key) ?? { runs: 0, extras: 0, legal: 0, wickets: 0 };
    assert.equal(ball.over, Math.floor(tally.legal / 6));
    assert.equal(ball.ballNumber, (tally.legal % 6) + 1);
    tally.runs += ball.runs;
    tally.extras += ball.extras;
    tally.legal += Number(ball.legal);
    tally.wickets += Number(ball.wicket);
    inningsTotals.set(key, tally);
    state = ball.state;
    assert.equal(state.runs, tally.runs);
    assert.equal(state.legalBalls, tally.legal);
    assert.equal(state.wickets, tally.wickets);
    assert.equal(
      state.batters.reduce((sum, batter) => sum + batter.runs, 0) + tally.extras,
      state.runs,
    );
    assert.equal(
      state.batters.reduce((sum, batter) => sum + batter.balls, 0),
      state.legalBalls,
    );
    assert.ok(state.legalBalls <= 30);
    assert.ok(state.wickets <= 10);
  }
  assert.ok(state.cycle > 10);
});
