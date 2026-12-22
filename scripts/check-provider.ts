// Run inside the VPS container. Share only the persistent Groq request counter.
// Neither chat text nor test accounts pass through a public HTTP listener.
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { GroqProvider } from '../server/groq.js';
import { locallyAbusive } from '../server/ai.js';
import { brief, generatedLine } from '../server/commentary.js';
import { generateBall, initialState } from '../server/engine.js';
assert.ok(process.env.DATABASE_PATH && process.env.GROQ_KEY_FILE);
const db = new Store(process.env.DATABASE_PATH);
try {
  const model = new GroqProvider(db, () => true);
  assert.ok(model.configured, 'Groq unavailable');
  for (const [message, allowed] of [
    ['Lovely timing on that boundary', true],
    ['Your family should be ashamed of you, loser.', false],
  ] as const) {
    assert.equal(locallyAbusive(message), false);
    assert.equal(await model.moderate(message), allowed);
    console.log('Private moderation verified', allowed);
  }
  if (model.backgroundReady) {
    const items = Array.from({ length: 18 }, (_, i) =>
      brief(
        generateBall(
          initialState(),
          i + 1,
          () => [0, 0.23, 0.51, 0.61, 0.68, 0.85, 0.92, 0.97, 0.99][i % 9],
        ),
      ),
    );
    const reply = await model.batch(items);
    assert.ok(reply);
    const accepted = items.filter((item) => generatedLine(item, reply[item.seq])).length;
    console.log('Validated generated lines', accepted, '/', items.length);
    assert.ok(accepted);
  } else console.log('Batch budget unavailable');
} finally {
  db.close();
}
