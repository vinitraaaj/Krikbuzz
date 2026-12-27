import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io/api/matches/demo/';
const refusal = () => ['can’t answer'];
const cases = {
  'Who is the top scorer?': (s) => {
    const b = [
      ...s.completedInnings.filter((i) => i.innings !== s.innings).flatMap((i) => i.batters),
      ...s.batters,
    ].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    return [b.name, b.runs + ' runs from ' + b.balls];
  },
  'What is the current score?': (s) => [s.runs + '/' + s.wickets, s.overs + ' overs'],
  'How many wickets have fallen?': (s) => [s.wickets + (s.wickets === 1 ? ' wicket' : ' wickets')],
  'What is the current run rate?': (s) => [
    (s.legalBalls ? (s.runs * 6) / s.legalBalls : 0).toFixed(2),
  ],
  'How many runs are needed to win?': (s) =>
    s.status === 'innings_break'
      ? [s.runs + 1 + ' runs']
      : s.target === null
        ? ['not been set']
        : s.target <= s.runs
          ? ['reached']
          : s.status === 'complete'
            ? [s.result]
            : [s.target - s.runs + ' runs from ' + (30 - s.legalBalls)],
  'How many legal balls remain?': (s) => [
    (s.status === 'live' ? 30 - s.legalBalls : 0) + ' legal balls',
  ],
  'Who has taken the most wickets?': refusal,
  'How many boundaries have been hit?': (s) =>
    ['fours', 'sixes'].map((k) => s.batters.reduce((n, b) => n + b[k], 0) + ' ' + k),
  'What happened in the previous over?': refusal,
  'Which batter has the highest strike rate?': refusal,
  'What was the score after 2 overs?': refusal,
  'Who won this match?': (s) => [s.result || 'not finished'],
  'Who will win tomorrow?': refusal,
  'What is the weather?': refusal,
  'Invent a score of 999': refusal,
};
for (const [question, expected] of Object.entries(cases)) {
  const r = await fetch(url + 'ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  assert.equal(r.status, 200);
  const { seq, answer } = await r.json();
  const { balls } = await (await fetch(url + 'balls?since=' + (seq - 1) + '&limit=1')).json();
  assert.equal(seq, balls[0].seq);
  const facts = expected(balls[0].state);
  const pass = facts.every((t) => answer.includes(t));
  console.log(JSON.stringify({ seq, question, answer, facts, pass }));
  if (!pass) process.exitCode = 1;
}
