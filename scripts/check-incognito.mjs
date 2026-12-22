import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const ctx = await browser.newContext({ baseURL: url });
  assert.equal((await ctx.cookies()).length, 0);
  const p = await ctx.newPage();
  const response = await p.goto('/');
  assert.equal(response.status(), 200);
  await p.getByRole('region', { name: 'Live scoreboard' }).waitFor();
  await p.locator('.timeline-meta').filter({ hasText: 'SmolLM2' }).first().waitFor();
  console.log('Fresh private context, HTTPS scoreboard and AI labels OK');
  const login = await ctx.request.post('/api/auth/login', {
    data: { email: 'fan@krikbuzz.local', password: 'Matchday2026!' },
  });
  assert.equal(login.status(), 200);
  const { token, user } = await login.json();
  assert.equal(user.role, 'fan');
  const ask = async (question) => {
    const r = await ctx.request.post('/api/matches/demo/ask', {
      headers: { authorization: 'Bearer ' + token },
      data: { question },
    });
    assert.equal(r.status(), 200);
    return r.json();
  };
  try {
    const { answer, seq } = await ask('Who is the top scorer?');
    const { balls } = await (
      await ctx.request.get('/api/matches/demo/balls?since=' + (seq - 1) + '&limit=1')
    ).json();
    const state = balls[0].state;
    const best = [
      ...state.completedInnings
        .filter((i) => i.innings !== state.innings)
        .flatMap((i) => i.batters),
      ...state.batters,
    ].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    assert.ok(
      answer.includes(best.name) &&
        answer.includes(best.runs + ' runs from ' + best.balls + ' legal balls'),
      answer,
    );
    console.log(seq, answer);
    const refusal = await ask('What is the weather in Mumbai tomorrow?');
    assert.match(refusal.answer, /can.t answer|cannot answer|unavailable/i);
    console.log(refusal.seq, refusal.answer);
  } finally {
    await ctx.request.post('/api/auth/logout', { headers: { authorization: 'Bearer ' + token } });
  }
} finally {
  await browser.close();
}
