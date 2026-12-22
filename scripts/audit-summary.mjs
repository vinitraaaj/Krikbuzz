import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io';
const path = url + '/api/matches/demo';
const stats = async () => (await fetch(path + '/stats')).json();
const count = Number(process.env.INNINGS || 2);
assert.ok([1, 2].includes(count));
function verify(b, s) {
  assert.ok(b && s);
  assert.equal(s.seq, b.seq);
  assert.equal(s.cycle, b.cycle);
  assert.equal(s.innings, b.innings);
  assert.equal(s.source, 'ai');
  assert.equal(s.model, 'SmolLM2-135M-Instruct-Q4_K_M');
  assert.equal(s.backfilled, false);
  assert.equal(s.highlights.length, 3);
  const state = b.state;
  const [score, leader, power] = s.highlights;
  assert.equal(new Set(s.highlights).size, 3);
  assert.ok(
    score.includes(state.runs + '/' + state.wickets) && score.includes(state.overs + ' over'),
  );
  assert.ok(
    score.includes(
      state.innings === 1 ? 'Australia need ' + (state.runs + 1) + ' to win.' : state.result,
    ),
  );
  const best = state.batters
    .filter((x) => x.balls)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  if (best?.runs)
    assert.ok(
      leader.includes(best.name) &&
        new RegExp('\\b' + best.runs + ' (from|off) ' + best.balls + ' balls?\\b').test(leader),
      leader,
    );
  else assert.match(leader, /No batter|All runs/);
  const fours = state.batters.reduce((n, x) => n + x.fours, 0);
  const sixes = state.batters.reduce((n, x) => n + x.sixes, 0);
  assert.ok(
    power.includes(fours + ' four') &&
      power.includes(sixes + ' six') &&
      power.includes(fours * 4 + sixes * 6 + ' runs'),
    power,
  );
}
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const ends = [],
    events = [];
  let live = false;
  p.on('websocket', (ws) =>
    ws.on('framereceived', (e) => {
      const m = JSON.parse(e.payload);
      if (m.type === 'replay_complete') live = true;
      if (!live) return;
      if (m.type === 'ball' && m.ball.state.status !== 'live') {
        ends.push(m.ball);
        console.log('End', m.seq, m.ball.cycle, m.ball.innings);
      }
      if (m.type === 'summary' && !m.backfilled) {
        events.push(m);
        console.log('Summary', m.seq, m.source, m.highlights);
      }
    }),
  );
  await p.goto(url);
  const insights = p.getByRole('button', { name: 'Insights', exact: true });
  await insights.click();
  const start = Date.now();
  while (
    ends.length < count ||
    ends.slice(0, count).some((b) => !events.some((e) => e.seq === b.seq && e.source === 'ai'))
  ) {
    assert.ok(Date.now() - start < 135000 * count + 30000, 'No timely AI update');
    await p.waitForTimeout(500);
  }
  const data = await stats();
  for (const b of ends.slice(0, count)) {
    const s = data.summaries.find((x) => x.seq === b.seq);
    verify(b, s);
    const same = events.filter((e) => e.seq === b.seq);
    assert.deepEqual(same.at(-1).highlights, s.highlights);
    console.log('Validated', b.seq, 'initial', same[0].source);
  }
  const panels = async () => {
    for (const b of ends.slice(0, count)) {
      const panel = p.getByRole('region', {
        name: 'Match ' + b.cycle + ', innings ' + b.innings + ' highlights',
      });
      await panel.waitFor();
      assert.deepEqual(
        await panel.locator('.summary-highlight p').allTextContents(),
        data.summaries.find((s) => s.seq === b.seq).highlights,
      );
      assert.match(await panel.innerText(), /SmolLM2/i);
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await panels();
  await p.reload();
  await insights.click();
  await panels();
  console.log('PASS live events, REST, three facts, mobile display and reload');
} finally {
  await browser.close();
}
