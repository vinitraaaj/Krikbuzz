import { category } from '../server/commentary.ts';
import { constraints, localModel } from '../server/local-call.ts';
import assert from 'node:assert/strict';
const url = 'https://krikbuzz.129.154.242.239.sslip.io';
const path = url + '/api/matches/demo';
const count = Number(process.env.COUNT || 30);
assert.ok(Number.isInteger(count) && count > 0 && count <= 300);
const { match } = await (await fetch(path)).json();
let start = match.lastSeq;
let live = false;
console.log('Public start', start);
const w = new WebSocket(url.replace('https', 'wss') + '/ws?matchId=demo&since=' + start);
const seen = [];
const timeout = setTimeout(() => process.exit(1), count * 3500 + 15000);
w.onmessage = async (event) => {
  const m = JSON.parse(event.data);
  if (m.type === 'replay_complete') {
    start = m.seq;
    live = true;
    console.log('Live after', start);
    return;
  }
  if (!live || m.type !== 'ball') return;
  assert.equal(m.seq, m.ball.seq);
  const b = m.ball;
  assert.equal(b.seq, start + seen.length + 1);
  assert.ok(b.commentary?.trim() && !/[{}]/.test(b.commentary));
  const kind = category(b);
  assert.ok(kind);
  assert.ok(!('roll' in b));
  if (b.commentarySource === 'vps_llm') {
    assert.equal(b.commentaryModel, localModel);
    assert.equal(b.initialCommentarySource, undefined);
    const call = b.commentary.replace(b.batterName, 'BAT').replace(b.bowlerName, 'BOWL');
    const valid = call
      .split(' ')
      .some((_, i, words) => constraints(kind).regex.test(words.slice(0, i + 1).join(' ')));
    assert.ok(valid, b.commentary);
  }
  seen.push(b);
  console.log(b.seq, b.commentarySource, b.commentary);
  if (seen.length === count) {
    w.close();
    const stored = (await (await fetch(path + '/balls?since=' + start)).json()).balls;
    assert.equal(stored.length >= count, true);
    const changed = seen.filter((b, i) => b.commentary !== stored[i].commentary).length;
    console.log(
      'First publication sources',
      Object.fromEntries(
        [...new Set(seen.map((b) => b.commentarySource))].map((source) => [
          source,
          seen.filter((b) => b.commentarySource === source).length,
        ]),
      ),
      'corrected before replay',
      changed,
    );
    assert.deepEqual(stored.slice(0, count), seen);
    const generated = seen.filter((b) => b.commentarySource === 'vps_llm').length;
    console.log(
      'Matched replay',
      seen.length,
      'generated',
      generated,
      'distinct calls',
      new Set(seen.map((b) => b.commentary)).size,
    );
    assert.equal(generated, count);
    clearTimeout(timeout);
  }
};
