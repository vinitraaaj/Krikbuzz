import test from 'node:test';
import assert from 'node:assert/strict';
import { reaction } from '../client/src/moments.js';
import { generateBall, initialState } from '../server/engine.js';

test('crowd reactions follow the batter and yield to the result', () => {
  const ball = generateBall(initialState(), 1, () => 0.7);
  const batter = ball.state.batters.find((b) => b.id === ball.batterId)!;
  assert.equal(reaction(ball), 'four');
  ball.batRuns = 6;
  assert.equal(reaction(ball), 'six');
  batter.runs = 52;
  assert.equal(reaction(ball), 'fifty');
  batter.runs = 101;
  assert.equal(reaction(ball), 'century');
  ball.state.status = 'complete';
  ball.state.completedInnings = [{ ...ball.state, teamId: 'aus', runs: 4 }];
  ball.state.runs = 4;
  assert.equal(reaction(ball), 'tie');
  ball.state.runs = 5;
  assert.equal(reaction(ball), 'win');
});
test('quiet deliveries, wickets, extras and over transitions', () => {
  const next = (value: number) => generateBall(initialState(), 1, () => value);
  const dot = next(0.1);
  assert.equal(reaction(dot), null);
  assert.equal(reaction(next(0.3)), 'run');
  assert.equal(reaction(next(0.93)), 'wicket');
  for (const extra of [next(0.97), next(0.99)]) {
    extra.state.legalBalls = 6;
    assert.equal(reaction(extra), null);
  }
  dot.state.legalBalls = 6;
  assert.equal(reaction(dot), 'over');
  dot.state.legalBalls = 24;
  assert.equal(reaction(dot), 'lastOver');
  dot.state.status = 'innings_break';
  assert.equal(reaction(dot), 'break');
});
