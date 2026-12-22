// Public unauthenticated requests, pinned to one remote commit for the whole check.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const repo = 'vinitraaaj/Krikbuzz';
const api = 'https://api.github.com/repos/' + repo;
async function get(url) {
  const r = await fetch(url);
  assert.equal(r.status, 200, url);
  return r;
}
const meta = await (await get(api)).json();
assert.equal(meta.private, false);
assert.ok(Date.parse(meta.created_at) >= Date.parse('2026-12-21T00:00:00+05:30'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sha = git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0];
assert.equal(sha, git('rev-parse', 'HEAD'));
const dates = new Set(
  git('log', sha, '--format=%cI')
    .split('\n')
    .map((d) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(
        new Date(d),
      ),
    ),
);
console.log('Public', repo, meta.created_at, sha, 'commit days IST', [...dates]);
if (dates.size < 5) console.log('PENDING: commits on five dates');
const files = [
  'README.md',
  'ARCHITECTURE.md',
  '.env.example',
  'docs/AI_USAGE.md',
  'server/app.ts',
  'server/hub.ts',
];
for (const file of files) {
  const text = await (
    await get('https://raw.githubusercontent.com/' + repo + '/' + sha + '/' + file)
  ).text();
  assert.ok(text.length && text === readFileSync(file, 'utf8'), file);
  console.log('Public file matches:', file);
}
const readme = readFileSync(files[0], 'utf8');
for (const label of [
  'Run locally',
  '.env.example',
  'Test access',
  'fan@krikbuzz.local',
  'Feature status',
  'docs/AI_USAGE.md',
])
  assert.ok(readme.includes(label), label);
const architecture = readFileSync(files[1], 'utf8');
for (const label of ['mermaid', 'Data model', 'Trade-offs'])
  assert.ok(architecture.includes(label), label);
const source = readFileSync('server/app.ts', 'utf8');
for (const [method, paths] of Object.entries({
  get: ['health', 'matches', 'matches/:id/balls', 'matches/:id/leaderboard'],
  post: [
    'auth/signup',
    'auth/login',
    'matches/:id/predictions',
    'matches/:id/chat',
    'matches/:id/ask',
    'matches/:id/simulate',
  ],
})) {
  for (const path of paths)
    assert.ok(source.includes('app.' + method + "('/api/" + path + "'"), path);
}
const hub = readFileSync('server/hub.ts', 'utf8');
for (const label of ["'/ws'", "get('since')", "get('matchId')"])
  assert.ok(hub.includes(label), label);
console.log('All 10 required HTTP route declarations plus WebSocket path and query names present.');
