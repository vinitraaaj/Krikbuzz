import { draftInnings, inningsPlan } from '../server/innings.js';
import { generateBall, initialState } from '../server/engine.js';
let state = initialState();
for (let seq = 1; seq <= 100; seq++) {
  state = generateBall(state, seq, () => (seq % 4 === 0 ? 0.7 : 0.23)).state;
  if (state.status === 'live') continue;
  const start = Date.now();
  const highlights = inningsPlan(state).render(await draftInnings('/ipc/model.sock', state));
  console.log(state.innings, Date.now() - start, highlights);
  if (state.status === 'complete') break;
}
