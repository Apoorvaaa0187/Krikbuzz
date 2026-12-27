import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMomentum, groupOvers, summarizeOver } from '../src/matches/analytics.js';

function ball(seq, over, ballNumber, runs, extras = {}, legalDelivery = true, wickets = []) {
  return { matchId: 'demo', seq, innings: 1, over, ball: ballNumber, runs, extras, legalDelivery, wickets };
}

test('over summary includes extras in runs and keeps wides/no-balls out of legal count', () => {
  const summary = summarizeOver([
    ball(1, 1, 1, 0), ball(2, 1, 2, 1), ball(3, 1, 3, 0, { type: 'wide', runs: 1 }, false),
    ball(4, 1, 3, 4), ball(5, 1, 4, 0, { type: 'no-ball', runs: 1 }, false),
  ]);
  assert.equal(summary.totalRuns, 7);
  assert.equal(summary.legalBalls, 3);
  assert.equal(summary.extras, 2);
  assert.equal(summary.dots, 1);
  assert.equal(summary.boundaries, 1);
});

test('momentum responds deterministically to recent wickets and boundaries', () => {
  const steady = Array.from({ length: 12 }, (_, index) => ball(index + 1, 1, index + 1, 1));
  const wicket = calculateMomentum([...steady, ball(13, 3, 1, 0, {}, true, [{ kind: 'bowled', playerOut: 'Batter' }])], 1);
  const boundary = calculateMomentum([...steady, ball(13, 3, 1, 4), ball(14, 3, 2, 6)], 1);
  const steadyScore = calculateMomentum(steady, 1).score;
  assert.ok(wicket.score < steadyScore);
  assert.ok(boundary.score > steadyScore);
  assert.equal(wicket.direction, 'Falling');
  assert.equal(boundary.direction, 'Rising');
});

test('over grouping separates current incomplete and completed over data', () => {
  const deliveries = Array.from({ length: 6 }, (_, index) => ball(index + 1, 1, index + 1, 1));
  deliveries.push(ball(7, 2, 1, 4));
  const grouped = groupOvers(deliveries, 1);
  assert.equal(grouped.completed.length, 1);
  assert.equal(grouped.completed[0].totalRuns, 6);
  assert.equal(grouped.current.over, 2);
  assert.equal(grouped.current.legalBalls, 1);
});
