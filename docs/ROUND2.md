# Round 2 retest · 22 December 2026

The [subsequent VPS model test](M6.md) supersedes the commentary results below.

These are development checks that I ran again against release `56050f0` and isolated fixtures. They do not represent an external audit or an evaluator score. The public app runs one process. All chat and account creation in this pass used isolated fixtures.

| Area | Evidence and limits |
| --- | --- |
| M1 | An in-memory VPS app returned 201 for signup, ignored a requested admin role, and returned 200 on login. Simulation returned 401 anonymously, 403 for the fan and 200 for the private admin. Local tests also checked logout and tampering. |
| M2 | Public REST sequences 13763–14063 were contiguous. Recomputed 300 transitions across 10 innings changes, including 17 illegal deliveries and 15 wickets. Runs, wickets, legal balls, overs and run rate matched. The deployment preserved history. No full host reboot was performed. |
| M3 | Public WSS after deployment, 50 clients × five common live sequences 14025–14029. All 250 arrived in order. Estimated p50 29 ms, p95 41 ms, maximum 46 ms using a server time header and a minimum 46 ms round trip. Timing excludes replay. Reconnected from 14029 and received 14030 and 14031 before live 14032. This is a sample from one location. |
| M4 | Private API accepted exactly one racing duplicate (201 and 409), rejected a late pick after an opening wide (409), and awarded 10, 3 and 0 on one over. No public predictions made in this pass. |
| M5 | With real Groq on the isolated VPS app, an insult outside the keyword filter received 422 and praise received 201. Only praise reached SQLite and the WebSocket. The sixth attempt returned 429. Separate tests checked five accepted sends and a sixth rejection, and 503 during moderation failure. Hosted chat can become unavailable during quota exhaustion. |
| M6 | Public 14024–14049 matched REST replay exactly. 17 grammar-constrained Groq calls and nine reviewed library lines. A wider 301-ball sample included 266 library lines, 18 older model selections and 17 generated calls. Strict fresh generation on every delivery remains unmet. At 12 batches of 18 per day the ceiling is 216 of 28,800 deliveries, or 0.75%. Viewer activity and validation can reduce this. Stored-data Q&A and refusal tests passed locally. |
| M7 | Four views at 320, 375, 430, 768, 1024 and 1440 CSS pixels had no document overflow. Chrome with axe reported zero violations for selected WCAG 2.0/2.1 A/AA tags at 375 and 1440 across the four views. Public keyboard opening, Tab and Escape passed. Local loading, 503, retry and empty commentary passed. Manual assistive technology and real device behavior remain unverified. |
| G1 | Private Docker test with networking disabled and no production data mounts. Two Node processes, 25 clients per process, five ordered balls and leaderboard updates to every client in 319 ms total. Eight Redis commit notifications observed. A client moved between processes, replayed 6 and 7 then saw live 8. SQLite recovered 9 after deliberately disabling publication. Only the existing app container remained running afterward. |
| G2 | Cycle 234 innings one published a scorebook fallback then an AI ordering of three grounded highlights. Verified 68/0 in five overs, Rohit Sharma 48 from 18, eight boundaries and persistence after mobile-width reload. Historical snapshot at ball 14069 contained six AI-ordered summaries and 461 fallbacks across releases. The model orders existing facts. Free quota and viewer gating prevent universal coverage. |
| Bonus | Public offline reload and reconnect passed in desktop and mobile Chrome emulation. A temporary Chrome profile closed every match tab at 14036 and received a matching notification for wicket 14062, then unsubscribed. Chrome remained running. Simulated speech recognition populated a real question and keyboard submission worked locally. Physical phone, fully exited browser and microphone remain pending. |

## Reproduce

Use Node 24+, npm ci and Google Chrome. The private suite passed 45 server/unit tests and 12 browser cases. Six read-only browser checks also passed against the public release. Run public probes separately to avoid distorting timing. Viewing the feed may use the existing free background budget.

```sh
BIND_HOST=127.0.0.1 npm run check
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
node scripts/audit-score.mjs
node scripts/audit-fans.mjs
node scripts/audit-a11y.mjs
node --import tsx scripts/audit-commentary.mjs
node scripts/audit-summary.mjs
node scripts/verify-webpush.mjs
```

The summary check needs an eligible innings and can time out during cooldown. The push check creates and removes a temporary subscription. For the private Redis test use a disposable Linux Docker host with the repository and dependencies installed. Inspect the shell script before running with Docker access.

```sh
node_modules/.bin/esbuild scripts/private-pair.ts --bundle --platform=node --target=node24 --format=esm \
  --banner:js="import { createRequire } from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile=release/private-pair.mjs
sudo bash scripts/private-pair.sh < release/private-pair.mjs
```

The isolated moderation harness in `scripts/private-chat.ts` uses the VPS key mount and existing quota ledger. It binds a random loopback port and stores its accounts, sessions and messages in a separate in-memory database. It uses two real Groq requests. Keep credentials on the VPS.
