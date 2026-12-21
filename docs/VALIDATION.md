# Validation evidence

Observed during this development session on macOS with Node.js 26.10.0. The deployment image targets Node.js 24. Production-host measurements and real AI-provider verification remain separate gates.

| Check | Observed result |
| --- | --- |
| TypeScript | `npx tsc --noEmit` passed |
| Unit and integration suite | 32 tests passed across engine, API/realtime/persistence, and AI boundary tests |
| Local 50-client periodic feed | 50 fans × 5 deliveries = 250 live messages; p50 3 ms, p95 10 ms, maximum 10 ms |
| Local reconnect load check | Passed: two missed deliveries replayed before the next live delivery |
| Production dependency audit | Zero reported advisories in the production dependency audit |
| Desktop/mobile browser suite | All 6 tests passed: live views, keyboard dialog, signup, grounded answers, predictions, chat, offline reload and reconnect |
| Real AI provider | Pending API key/account access and quota verification |
| Public-host 50-client latency and replay | Pending deployment |
| Docker build and real persistent-volume restart | Pending deployment environment |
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

The standalone load run observed the actual local three-second simulator. Old replay balls are excluded from live fan-out delay statistics. Clock offset is estimated from health response timestamps; network jitter and clock-estimation uncertainty remain part of the measurement. These local latency figures are not a claim about a public host: repeat the same command on the final submission URL.

Initial browser runs exposed a hidden mobile status label and a duplicate-URL error during service-worker precaching. Both were fixed and the rebuilt app passed all six browser tests. Mobile quick navigation was included in that final build. No failed or interrupted run is represented as a pass.
