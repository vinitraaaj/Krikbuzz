# Validation evidence

Observed during development on macOS with Node.js 26.10.0 and on the deployed Oracle VPS with Node.js 24.24.0. The public app is https://krikbuzz.129.154.242.239.sslip.io. Real AI-provider verification remains a separate gate.

| Check | Observed result |
| --- | --- |
| TypeScript | `npx tsc --noEmit` passed |
| Unit and integration suite | 32 tests passed across engine, API/realtime/persistence, and AI boundary tests |
| Local 50-client periodic feed | 50 fans × 5 deliveries = 250 live messages; p50 3 ms, p95 10 ms, maximum 10 ms |
| Local reconnect load check | Passed: two missed deliveries replayed before the next live delivery |
| Production dependency audit | Zero reported advisories in the production dependency audit |
| Desktop/mobile browser suite | All 6 tests passed: live views, keyboard dialog, signup, grounded answers, predictions, chat, offline reload and reconnect |
| Real AI provider | Pending API key/account access and quota verification |
| Public-host 50-client latency and replay | Passed: all 50 fans saw the same 5 ordered balls; 243 live latency samples, p50 33 ms, p95 45 ms, max 50 ms; clock uncertainty 19 ms; reconnect replay passed |
| Public-host desktop/mobile browser suite | All 6 cases passed, including signup, predictions, chat, stored-data answers, offline reload and reconnect |
| Production bundle | Health, frontend, signup and stored-data answer smoke tests passed; bundle is built locally to avoid a build on the small VPS |
| Real persistent-volume restart | Passed on Docker: seq 63 before restart, seq 64 after; 4 user accounts retained |
| Resource isolation | Unprivileged container, 192 MiB RAM limit; observed RAM 96.27 MiB, 371 MiB host memory available after deployment |
| Existing Huee service | Existing Nginx site hashes unchanged; localhost:3000 returned the same HTTP status before/after deployment |
| TLS | Valid independent certificate, expires 21 March 2027; snap.certbot.renew timer scheduled |
| Full code walkthrough with candidate | Pending final development review |

## Commands

```sh
npx tsc --noEmit
npm test
TARGET_URL=http://127.0.0.1:3001 npm run test:load
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
npm audit --omit=dev
```

The integration suite uses isolated SQLite databases and controlled deliveries. It verifies auth and server roles, logout revocation, prediction races/locking/scoring, chat moderation and rate limits, stored-stat question grounding, durable history after restart, multi-batch replay while new balls are published, and delayed AI commentary that does not block score delivery. AI boundary tests use controlled responses; they do not prove a real provider account is configured.

The standalone load runs observed the actual three-second simulator, locally and then on the public host. Old replay balls are excluded from live fan-out delay statistics. The public run delivered 250 ordered ball messages across 50 fans; 7 initial catch-up messages were excluded from the 243 live latency samples. Clock offset is estimated from health response timestamps; network jitter and clock-estimation uncertainty remain part of the measurement. These are observed development-session results, not an uptime guarantee through the evaluation period.

Initial browser runs exposed a hidden mobile status label and a duplicate-URL error during service-worker precaching. Both were fixed and the rebuilt app passed all six browser tests. Mobile quick navigation was included in that final build. No failed or interrupted run is represented as a pass.
