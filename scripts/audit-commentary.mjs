import { brief, validLine, category } from '../server/commentary.ts';
import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io';
const path = url + '/api/matches/demo';
const { match } = await (await fetch(path)).json();
const start = match.lastSeq;
console.log('Public start', start, match.aiStatus);
const w = new WebSocket(url.replace('https', 'wss') + '/ws?matchId=demo&since=' + start);
const seen = [];
const timeout = setTimeout(() => process.exit(1), 120000);
w.onmessage = async (event) => {
  const m = JSON.parse(event.data);
  if (m.type !== 'ball') return;
  const b = m.ball;
  assert.equal(b.seq, start + seen.length + 1);
  assert.ok(b.commentary?.trim() && !/[{}]/.test(b.commentary));
  assert.ok(category(b));
  if (b.commentarySource !== 'ai_library') assert.equal(b.commentaryModel, 'openai/gpt-oss-20b');
  if (b.commentarySource === 'ai_batch') assert.ok(validLine(brief(b), b.commentary));
  assert.ok(['ai_library', 'ai_batch', 'groq_generated'].includes(b.commentarySource));
  assert.ok(!('roll' in b));
  seen.push(b);
  console.log(b.seq, b.commentarySource, b.commentary);
  if (seen.length === 26) {
    w.close();
    clearTimeout(timeout);
    const stored = (await (await fetch(path + '/balls?since=' + start)).json()).balls;
    assert.deepEqual(stored.slice(0, seen.length), seen);
    console.log(
      'PASS live vs replay',
      seen.length,
      seen.filter((b) => b.commentarySource === 'groq_generated').length,
      'generated',
    );
  }
};
