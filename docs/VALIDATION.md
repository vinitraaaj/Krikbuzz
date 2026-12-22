# Validation evidence

See [the innings rollout](G2.md), [the earlier commentary retest](M6.md) and [the prior audit](ROUND2.md) for earlier checks. The earlier observations below refer to previous builds.

Observed during development on macOS with Node.js 26.10.0 and on the deployed Oracle VPS with Node.js 24.24.0. The public app is https://krikbuzz.129.154.242.239.sslip.io.

| Check | Observed result |
| --- | --- |
| TypeScript | `npx tsc --noEmit` passed |
| Unit and integration suite | 36 tests passed across engine, API/realtime/persistence, and AI boundary tests |
| Local 50-client periodic feed | 50 fans × 5 deliveries = 250 live messages; p50 3 ms, p95 10 ms, maximum 10 ms |
| Local reconnect load check | Passed: two missed deliveries replayed before the next live delivery |
| Production dependency audit | Zero reported advisories in the production dependency audit |
| Desktop/mobile browser suite | All 6 tests passed: live views, keyboard dialog, signup, grounded answers, predictions, chat, offline reload and reconnect |
| Real AI provider | Groq verified on 21 December 2026. Public batting question at sequence 1323 and AI commentary at 1324 passed. Private moderation allowed praise and rejected an insult. Live summary verification is recorded below. |
| Public-host 50-client latency and replay | Passed: all 50 fans saw the same 5 ordered balls; p50 32 ms, p95 142 ms, max 145 ms, clock uncertainty 18 ms; reconnect replay passed |
| Public-host desktop/mobile browser suite | All 6 cases passed, including signup, predictions, chat, stored-data answers, offline reload and reconnect |
| Production bundle | Health, frontend, signup and stored-data answer smoke tests passed; bundle is built locally to avoid a build on the small VPS |
| Real persistent-volume restart | Passed on Docker: all 51 deliveries, 4 accounts, 2 predictions and 2 chats in the pre-sync snapshot survived container replacement. SQLite integrity check passed. Synthetic browser accounts were subsequently cleaned up |
| Resource isolation | Unprivileged container, 192 MiB RAM limit; observed RAM 74.7 MiB after sync |
| TLS | Valid independent certificate, expires 21 March 2027; certbot.timer scheduled and simulated renewal passed |
| Full code walkthrough with candidate | Pending final development review |

## Fresh Ubuntu deployment · 21 December 2026

The update from the initial installation to revision `9320e92` passed all 32 local tests. SHA-256 checks matched all eight release files on the new host. HTTP redirected to HTTPS. One health request returned 502 during the single-container swap. After startup, public health and both suites below passed.

```sh
TARGET_URL=https://krikbuzz.129.154.242.239.sslip.io npm run test:load
E2E_URL=https://krikbuzz.129.154.242.239.sslip.io PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

## Local commands

```sh
npx tsc --noEmit
npm test
TARGET_URL=http://127.0.0.1:3001 npm run test:load
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
npm audit --omit=dev
```

The integration suite uses isolated SQLite databases and controlled deliveries. It verifies auth and server roles, logout revocation, prediction races/locking/scoring, chat moderation and rate limits, stored-stat question grounding, durable history after restart, multi-batch replay while new balls are published, and delayed AI commentary that does not block score delivery. AI boundary tests use controlled responses; they do not prove a real provider account is configured.

The standalone load runs observed the actual three-second simulator, locally and then on the public host. Old replay balls are excluded from live fan-out delay statistics. The public run delivered 250 ordered ball messages across 50 fans; the observed sequence range was 55–59. Clock offset is estimated from health response timestamps; network jitter and clock-estimation uncertainty remain part of the measurement. These are observed development-session results, not an uptime guarantee through the evaluation period.

Initial browser runs exposed a hidden mobile status label and a duplicate-URL error during service-worker precaching. Both were fixed and the rebuilt app passed all six browser tests. Mobile quick navigation was included in that final build. No failed or interrupted run is represented as a pass.

## Round 2 audit on release 4634cb6

- Match 23, innings 1. A fresh mobile browser received the scorebook summary and then an AI summary with three facts in Groq-selected order. The score of 58/3 after 5.0 overs, six boundaries, and Suryakumar Yadav's 29 from 15 all matched the stored innings. The stats endpoint and Insights panel retained the same ordered highlights after reload.
- Summary calls are independent of commentary. The VPS allows 6 summaries and 12 background commentary calls within 90 total requests per rolling day, with a viewer required and a ten-minute cooldown per background category. Other innings use scorebook summaries. A sample before the fix had AI commentary on only 1 of 120 balls. Every-ball AI coverage remains a gap.
- Public fan login passed. Simulation rejected anonymous requests with 401 and fans with 403. REST replay was contiguous. A forecast question received a refusal.
- 50 clients received sequences 1390–1394 in order. Of 250 messages, 200 were live timing samples. Median 100 ms, p95 and maximum 108 ms, clock uncertainty 22 ms. Replay passed. Six public browser checks across desktop and mobile passed for live views, offline reload and footer isolation.

## Commentary audit, 22 December 2026

Release 2d9676d published a nonempty line on all 12,032 deliveries from sequence 1579 through 13610. All nine outcomes appeared. Of these, 37 were validated Groq batch compositions and 11,995 used the reviewed library. None required the emergency template. The sample excludes earlier releases.

A separate overlapping public WebSocket check on sequences 13606–13631 found 17 validated batch compositions and 9 library lines. REST replay matched all 26 original balls exactly. Both source labels appeared at widths 390 and 1366. The live check exposed a singular grammar issue on the penultimate ball, fixed with a regression test. The 50-client test delivered 250 ordered messages, including 200 live samples with p50 36 ms, p95 55 ms, maximum 56 ms and estimated clock uncertainty 22 ms. Reconnect replay passed.

## Background Web Push · 22 December 2026

Release 737e8e3 passed 43 automated tests. A temporary Chrome profile registered on the production origin, retained its subscription across reload, and closed all match tabs at sequence 13723. After the natural wicket at sequence 13766, the browser notification list contained tag `wicket-13766` with “Shubman Gill is out to Mitchell Starc. 1/1 after 0.2 overs.” The test unsubscribed successfully. This verifies browser receipt with the match tab closed. Native OS banner display, fully exited browsers and physical iOS/Android devices were not tested. Four live desktop/mobile regression checks passed for offline reload and match views.
