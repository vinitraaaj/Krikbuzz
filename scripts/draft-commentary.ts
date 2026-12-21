// Operator-only, run inside the VPS. Output is a draft for human review.
// No client endpoint, no match data and no automatic retries.
import { readFileSync } from 'node:fs';
import { Store } from '../server/store.js';
import { GroqBudget } from '../server/groq.js';

async function draft() {
  const key = readFileSync(process.env.GROQ_KEY_FILE!, 'utf8').trim();
  const store = new Store(process.env.DATABASE_PATH!);
  try {
    if (!new GroqBudget(store).reserve(false)) throw new Error('Quota unavailable');
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        reasoning_effort: 'low',
        include_reasoning: false,
        max_completion_tokens: 3800,
        temperature: 0.95,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Write concise, varied cricket commentary for a live scoreboard. Output a JSON object only. Use literal tokens {bat} for batter and {bowl} for bowler. Every line must contain at least one token. Only the outcome is known. Never invent shots, fielders, deliveries, locations, dismissal type, crowd, previous balls, running speed, strike changes, milestones, tactics or match context. No team totals. Avoid gendered pronouns. Each line should be a standalone sentence under 85 characters. Think like a professional commentator. Mix short calls with full sentences. Never append redundant words like "{bowl} bowls" or "{bowl} delivers". Each set of lines must have DIFFERENT sentence structures. Examples: "No way through for {bat}. A dot for {bowl}.", "Two more to {bat} off {bowl}.", "That’s four! {bat} finds the boundary.", "A wicket for {bowl}! That’s the end of {bat}.", "Wide from {bowl}. An extra and another ball to come." ',
          },
          {
            role: 'user',
            content:
              'Write 6 distinct lines for each of these 9 JSON keys, each value an array of strings. dot (zero runs), single (exactly one run), double (exactly two runs), triple (exactly three runs), four (boundary four), six (six runs), wicket (batter out, no runs, bowler credited), wide (one extra, does not count as a legal delivery), no_ball (one extra, no bat runs, next ball a free hit). Clearly state the event or run amount in each line.',
          },
        ],
      }),
    });
    if (!response.ok) throw new Error('Provider status ' + response.status);
    const result = (await response.json()) as { choices: { message: { content: string } }[] };
    console.log(JSON.stringify(JSON.parse(result.choices[0].message.content), null, 2));
  } finally {
    store.close();
  }
}
draft().catch(() => {
  console.error('Draft unavailable. Check quota and settings.');
  process.exitCode = 1;
});
