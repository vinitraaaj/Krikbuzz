# Krikbuzz Live

A mobile-first cricket match centre built around an ordered, replayable ball feed. An always-running India–Australia exhibition drives the scorecard, prediction game, fan conversation, and grounded match questions.

**Live demo** · [Open Krikbuzz](https://krikbuzz.129.154.242.239.sslip.io/). The fresh Oracle deployment passed public desktop, mobile and 50-client tests. [Latest brief audit](VERIFICATION_REPORT.md) and [validation results](docs/VALIDATION.md) cover HTTPS, replay and persistence. A private SmolLM2 model on the VPS generates delivery calls and innings highlights. [Groq](docs/VPS.md#groq) handles moderation and question intent.

**Stack:** React + TypeScript + Vite; Express + native WebSockets; SQLite in WAL mode; an OpenAI-compatible LLM provider. One service serves the web app, API, simulator, and WebSocket endpoint from the same origin.

## Run locally

Use Node.js **24 or later** and npm. No database service or paid account is needed to try the app locally.

```sh
npm ci
npm run dev
```

Open **http://localhost:5173**. The API is at http://localhost:3001. Vite proxies `/api` and `/ws`; production serves everything from one origin.

For the production build:

```sh
npm run build
npm start
```

Open http://localhost:3001. Persist `DATABASE_PATH` across restarts. The simulator emits a delivery about every 2.6 seconds, including when no browser is open, and loops into a new match cycle after two five-over innings. Sequences never reset.

## Configuration and AI

See [.env.example](.env.example). Copy it to `.env`, enter values locally, and use your host's secret settings in production. Never commit credentials.

```sh
cp .env.example .env
```

The default development setup works without credentials and uses reviewed library calls. For the production per-ball model follow the [VPS model setup](docs/VPS.md#local-commentary). For moderation, intent selection and highlights, configure the hosted provider separately. Developer settings are `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`. Production uses a mounted key file.

The example configuration uses Groq's `openai/gpt-oss-20b`, listed in the provider's [supported-model documentation](https://console.groq.com/docs/models). Listing is not an end-to-end verification: check your account's actual model access and limits, then test the real integration before submission.

The VPS publishes commentary with each delivery, without waiting for the network. Match answers use stored statistics. See [architecture](ARCHITECTURE.md) and the [AI usage log](docs/AI_USAGE.md).

The simulator runs about every 2.6 seconds, even with no viewers. SmolLM2 generates nine separate delivery calls per completion over a private Unix socket. The worker prepares up to 54 committed deliveries ahead of play. The simulator validates its wording and adds player names and score context. On deadline misses, a small word model generates a provisional call. A later SmolLM2 update retains the original source in replay. No per-ball provider requests, Mac connection or new paid service are needed. Groq quota exhaustion can temporarily disable hosted chat.

## Test access

The public, restricted demo fan is:

| Email | Password | Role |
| --- | --- | --- |
| `fan@krikbuzz.local` | `Matchday2026!` | fan |

You can also register your own fan. Registration never grants admin rights. To bootstrap an admin, set `ADMIN_EMAIL` and a unique, strong `ADMIN_PASSWORD` in the service environment before startup. Admin credentials are deliberately absent from this repository and README. `POST /api/matches/:id/simulate` requires an authenticated admin.

## Verify

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

The integration suite checks auth and roles, validation, persisted replay, a 50-client WebSocket fan-out, reconnect ordering, prediction locking and scoring, chat limits, grounded answers, and restart persistence. Engine tests cover cricket scoring rules. Browser tests exercise the actual app at desktop and mobile sizes.

Against a running local server or the final public submission URL:

```sh
TARGET_URL=http://localhost:3001 npm run test:load
TARGET_URL=https://your-submission.example npm run test:load
```

The load check connects 50 clients, compares ordered sequences, reports p50/p95/maximum delivery delay, and verifies missed-ball replay before live events. Its latency estimate uses a server-clock response header when available and reports clock uncertainty. A passing local run is not evidence that the public host meets the same target: repeat this on the actual live link.

## Feature status

| Requirement | Implementation | Submission gate |
| --- | --- | --- |
| M1 Auth and roles | Server-enforced fan/admin roles; hashed passwords and bearer sessions | Public fan login and 401/403 rejection verified |
| M2 Live score and storage | Immutable increasing delivery sequences; legal-ball scoring; persisted match snapshots | 300 live transitions checked. Process restart covered privately. |
| M3 Realtime/replay | Commit-before-publish; ordered catch-up before live events | 50-client load and replay passed |
| M4 Predictions | One prediction per fan/cycle/innings/over; start lock; settlement and leaderboard | Private API test verified racing duplicates, first-wide lock and 10/3/0 settlement |
| M5 Chat | Match-scoped fan-out; sliding-window rate limit; moderation interface | Groq allow and block cases verified privately |
| M6 AI | Batched SmolLM2 calls for each delivery, grounded questions and refusals | [Live evidence and deadline behavior](docs/M6.md) |
| M7 Product quality | Responsive UI; loading/error/empty states; keyboard controls | Review real mobile and screen-reader behavior |
| G1 Two-instance Redis hub | [Private two-process test](docs/ROUND2.md) | 50 clients passed. Public deployment remains single-process |
| G2 Innings summary | Three constrained SmolLM2 highlights per completed innings | [Generation and verification](docs/G2.md). Insights shows scorebook facts while inference is pending. |
| Bonus | Offline scorecard/PWA and supported-browser voice questions | Offline reload verified. Voice needs a supported browser. Background Web Push for wickets is opt-in for 15 minutes. |

See [M6 and repository checks](docs/M6.md), the [earlier Round 2 retest](docs/ROUND2.md) and [validation notes](docs/VALIDATION.md).

## Submission

Use a fresh, public GitHub repository created after the permitted start time. Commit actual progress across the available working days; do not fabricate dates or rewrite history to simulate work. Keep the live service available through **31 January**, and test in an incognito window before submitting. The supplied brief says submission links lock after submission.

See [Oracle VPS deployment](docs/VPS.md) for the current deployment and [alternative hosting instructions](docs/DEPLOYMENT.md) for the optional Render configuration. Keep the app as one always-on process with a persistent disk. Free hosts that sleep or discard their local filesystem are unsuitable for the final demo.

The final walkthrough should cover the full codebase, with particular attention to replay ordering, grounded AI answers, prediction race conditions, and what must change at 100,000 fans.

## Wicket alerts

Tap the bell in the header and grant notifications. This browser receives wicket alerts for 15 minutes, even after the match tab closes. Tap again to stop early. Each device opts in separately. The demo loops indefinitely, so alerts expire automatically. Delivery depends on browser and OS notification settings. For iOS or iPadOS 16.4 or newer, install the site on the Home Screen and open it there.

Run `node scripts/verify-webpush.mjs` with Chrome installed for an opt-in live test. It registers a disposable subscription, closes the match tab, waits up to four minutes for a wicket and checks the service worker's notifications. It removes the test registration afterward.

## December 27 release checks

[Verification](VERIFICATION_REPORT.md) · [Latency and capacity](PERFORMANCE_REPORT.md) · [Security](SECURITY_REPORT.md) · [Walkthrough](INTERVIEW_GUIDE.md) · [Submission](SUBMISSION_CHECKLIST.md)

[Mobile](docs/evidence/390x844.png) · [Tablet](docs/evidence/768x1024.png) · [Mobile destinations](docs/evidence/states.png)

![Desktop match centre](docs/evidence/1280x720.png)

Node creates SQLite tables and indexes on first start. Keep the data directory across upgrades. No migration CLI is required. Use one simulator owner. The browser consumes same-origin REST and /ws. See [contract](docs/CONTRACT.md) and [architecture](ARCHITECTURE.md). Local runs without credentials use simulated match data and fallback text. The hosted service uses constrained VPS inference and a bounded Groq adapter. Chat can be unavailable if moderation runs out of budget. Restarts interrupt play.

Run npm run check, then PLAYWRIGHT_CHANNEL=chrome npm run test:e2e with Chrome installed and E2E_URL unset. For a private performance test run node --import tsx scripts/measure.mjs local 50. The production HTTP audit script creates a real account and prediction. Use it only with permission. Keep scripts/private-chat.ts in its own capped container with the existing budget ledger. Running a second Node process inside the serving container can stall live deliveries.
