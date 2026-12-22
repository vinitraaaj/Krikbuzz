import assert from 'node:assert/strict';
const base = 'https://krikbuzz.129.154.242.239.sslip.io/api/matches/demo';
const { match } = await (await fetch(base)).json();
const since = Math.max(0, match.lastSeq - 300);
const { balls } = await (await fetch(base + '/balls?since=' + since)).json();
assert.ok(balls.length >= match.lastSeq - since);
let previous,
  extras = 0,
  wickets = 0,
  innings = 0;
const counts = {};
for (const [i, b] of balls.entries()) {
  assert.equal(b.seq, since + i + 1);
  assert.equal(b.legal, !['wide', 'no_ball'].includes(b.kind));
  assert.equal(b.wicket, b.kind === 'wicket');
  assert.equal(b.runs, b.batRuns + b.extras);
  assert.ok(b.commentary?.trim());
  counts[b.commentarySource] = (counts[b.commentarySource] ?? 0) + 1;
  if (previous) {
    const changed = b.cycle !== previous.cycle || b.innings !== previous.innings;
    if (changed) innings++;
    const last = changed ? { runs: 0, wickets: 0, legalBalls: 0 } : previous;
    const legal = last.legalBalls + Number(b.legal),
      runs = last.runs + b.runs;
    assert.equal(b.state.runs, runs);
    assert.equal(b.state.wickets, last.wickets + Number(b.wicket));
    assert.equal(b.state.legalBalls, legal);
    assert.equal(b.state.overs, Math.floor(legal / 6) + '.' + (legal % 6));
    assert.equal(b.state.runRate, legal ? Number(((runs * 6) / legal).toFixed(2)) : 0);
    extras += Number(!b.legal);
    wickets += Number(b.wicket);
  }
  previous = b.state;
}
console.log({
  since,
  last: balls.at(-1).seq,
  transitions: balls.length - 1,
  innings,
  extras,
  wickets,
  counts,
});
