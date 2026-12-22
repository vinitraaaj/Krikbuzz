import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('websocket', (w) =>
    w.on('framereceived', (e) => {
      let m = JSON.parse(e.payload);
      if (m.type === 'summary') console.log(m);
    }),
  );
  await page.goto(url);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const panel = page.locator('.summary-panel').filter({ hasText: 'AI summary' }).first();
  const m = await (await fetch(url + '/api/matches/demo')).json();
  console.log(m.match.aiStatus, m.match.state.innings, m.match.state.overs, m.match.lastSeq);
  await panel.waitFor({ timeout: 138000 });
  const stats = await (await fetch(url + '/api/matches/demo/stats')).json();
  const s = stats.summaries.find((x) => x.source === 'ai');
  const state = stats.balls.find(
    (b) => b.cycle === s.cycle && b.innings === s.innings && b.state.status !== 'live',
  ).state;
  const best = [...state.batters].sort((a, b) => b.runs - a.runs)[0];
  const facts = [
    state.runs + '/' + state.wickets + ' in ' + state.overs + ' overs.',
    best.name + ' led the innings with ' + best.runs + ' from ' + best.balls + ' balls.',
    state.batters.reduce((n, b) => n + b.fours + b.sixes, 0) +
      ' boundaries scored across the innings.',
  ];
  console.log(s, facts);
  assert.deepEqual([...s.highlights].sort(), facts.sort());
  await page.reload();
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await panel.waitFor({ timeout: 10000 });
  assert.deepEqual(await panel.locator('.summary-highlight p').allTextContents(), s.highlights);
  console.log('PASS: live summary, scorecard, storage and mobile reload');
} finally {
  await browser.close();
}
