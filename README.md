# Krikbuzz Live

A mobile-first cricket match centre built around an ordered, replayable ball feed. An always-running India–Australia exhibition drives the scorecard, prediction game, fan conversation, and grounded match questions.

**Live demo** · [Open Krikbuzz](https://krikbuzz.129.154.242.239.sslip.io/). The fresh Oracle deployment passed public desktop, mobile and 50-client tests. [Validation results](docs/VALIDATION.md) cover HTTPS, replay and persistence. AI uses [manual Ollama sessions](docs/VPS.md#manual-ollama-mode) with Qwen3.5 9B. When the Mac is offline, the optional [Groq fallback](docs/VPS.md#groq-fallback) can process chat and match questions. When neither provider is available, the app labels its basic mode.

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

Open http://localhost:3001. Persist `DATABASE_PATH` across restarts. The simulator emits a delivery every three seconds, including when no browser is open, and loops into a new match cycle after two five-over innings. Sequences never reset.

## Configuration and AI

See [.env.example](.env.example). Copy it to `.env`, enter values locally, and use your host's secret settings in production. Never commit credentials.

```sh
cp .env.example .env
```

For the optional hosted provider, set `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_API_KEY` to a supported OpenAI-compatible chat-completions service. Full evaluation of commentary, AI moderation, and AI-assisted question interpretation requires a working provider key and sufficient quota. Without one, the interface identifies its template fallback honestly; it does not imply a model generated the text.

The example configuration uses Groq's `openai/gpt-oss-20b`, listed in the provider's [supported-model documentation](https://console.groq.com/docs/models). Listing is not an end-to-end verification: check your account's actual model access and limits, then test the real integration before submission.

Commentary work runs after score persistence and WebSocket publication, so slow inference cannot delay the live ball. Match answers are assembled from stored statistics; a model can select a supported question intent but cannot supply the final numbers. See [ARCHITECTURE.md](ARCHITECTURE.md) and the [AI usage log](docs/AI_USAGE.md).

At a three-second cadence, a continuously running simulator produces **28,800 deliveries per day**. A persistent semantic cache reuses model-generated commentary only when the supplied ball facts match; one Ollama worker or two hosted workers limit background requests and provider failures trigger a retry cooldown. This reduces calls after warm-up, but it is not a guarantee of free inference. Check provider rate limits and spend caps before keeping AI enabled through the evaluation period. Provider failures leave the scoreboard operational and the fallback visible.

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
| M1 Auth and roles | Server-enforced fan/admin roles; hashed passwords and bearer sessions | Verify signup/login and admin rejection on live URL |
| M2 Live score and storage | Immutable increasing delivery sequences; legal-ball scoring; persisted match snapshots | Confirm storage survives a host restart |
| M3 Realtime/replay | Commit-before-publish; ordered catch-up before live events | Run 50-client load test on final URL |
| M4 Predictions | One prediction per fan/cycle/innings/over; start lock; settlement and leaderboard | Verify with live fan accounts |
| M5 Chat | Match-scoped fan-out; sliding-window rate limit; moderation interface | Verify active session before demo |
| M6 AI | Async commentary; data-backed questions and refusal; explicit fallback | Keep manual session active for AI evaluation |
| M7 Product quality | Responsive UI; loading/error/empty states; keyboard controls | Review real mobile and screen-reader behavior |
| G1 Two-instance Redis hub | Not implemented | Single writer is intentional for this deployment |
| G2 Innings summary | Summary event and stored highlights | Validate real provider output |
| Bonus | Offline scorecard/PWA and supported-browser voice questions | Verify offline reload and speech capability on evaluator device |

Current validation evidence belongs in [docs/VALIDATION.md](docs/VALIDATION.md). Do not mark an item verified solely because its implementation exists.

## Submission

Use a fresh, public GitHub repository created after the permitted start time. Commit actual progress across the available working days; do not fabricate dates or rewrite history to simulate work. Keep the live service available through **31 January**, and test in an incognito window before submitting. The supplied brief says submission links lock after submission.

See [Oracle VPS deployment](docs/VPS.md) for the current deployment and [alternative hosting instructions](docs/DEPLOYMENT.md) for the optional Render configuration. Keep the app as one always-on process with a persistent disk. Free hosts that sleep or discard their local filesystem are unsuitable for the final demo.

The final walkthrough should cover the full codebase, with particular attention to replay ordering, grounded AI answers, prediction race conditions, and what must change at 100,000 fans.
