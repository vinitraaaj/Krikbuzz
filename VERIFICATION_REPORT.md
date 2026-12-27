# Verification ledger

Baseline 3605f44, Node 26.10.0. npm run check passed 61 tests and PLAYWRIGHT_CHANNEL=chrome npm run test:e2e passed 22 local browser cases. Logs in docs/evidence. Deployment verification follows separately.

|Requirement|Implementation|Procedure and expected outcome|Status|
|---|---|---|---|
|Contract and M1|server/app.ts, auth.ts|HTTP signup, login, fan denial and admin acceptance|NOT TESTED|
|M2|engine.ts, store.ts|recompute stored scores and intervals ≤3s|NOT TESTED|
|M3|hub.ts|50 clients, each delivery within 1s, ordered replay|NOT TESTED|
|M4|store.ts|race predictions and check 10/3/0 settlement|NOT TESTED|
|M5|app.ts|private chat, 422 abuse and sixth request 429|NOT TESTED|
|M6|local-call.ts, app.ts|verify calls and ask against snapshots|NOT TESTED|
|M7|client/src|browser matrix, keyboard, offline|NOT TESTED|
|G1/G2|scripts/private-pair.ts, server/innings.ts|two hubs, three grounded highlights|NOT TESTED|
|Bonus|public/sw.js, client/src|push, offline and speech|NOT TESTED|

## Final evaluation · December 27

The first table records the initial plan. This matrix supersedes it. Each row is a scoped verification gate. Counts refer to rows, not individual assertions. Paths without a prefix in the evidence column are files in [docs/evidence](docs/evidence). Run npm run check for U (unit and private HTTP suites), and PLAYWRIGHT_CHANNEL=chrome npm run test:e2e with E2E_URL unset for B (private browser suite). U and B logs are recheck and rebrowser from a new clone. Public tests used the [deployed demo](https://krikbuzz.129.154.242.239.sslip.io/). The service path prefix M is /api/matches/:id with id demo. All server filenames below are relative to server/.

|ID and requirement|Implementation|Procedure and expectation|Actual and evidence|Status|Issue or fix|
|---|---|---|---|---|---|
|C1 GET /api/health|app.ts|audit-contract.mjs exact status ok JSON|200 deep equality, http and cadence|PASS|None|
|C2 POST /api/auth/signup email,password,name|app.ts|verify-http.mjs and U require token/user and fan|201 public and duplicate 409 private|PASS|Synthetic accounts remain|
|C3 POST /api/auth/login email,password|auth.ts, app.ts|Log in, require bearer identity|200 twice, demo role verified, http|PASS|Shared fan|
|C4 GET /api/matches|app.ts|audit-contract.mjs find demo|Sequence and id observed, cadence|PASS|One exhibition|
|C5 GET M/balls?since=seq|store.ts|Require every subsequent ordered ball in balls|final-score, replay2, U multi-page|PASS|Large replays cost bandwidth|
|C6 /ws?matchId=demo&since=seq|hub.ts|measure.mjs require type ball, matching integer seq|post-live.json 250/250|PASS|Public read stream|
|C7 POST M/predictions innings,over,bucket|app.ts|All buckets private, live 6-10 plus duplicate|201 then 409, http and U|PASS|Zero-based API|
|C8 GET M/leaderboard|store.ts|Poll for settled user|10 points, http|PASS|Two audit fans entered standings|
|C9 POST M/chat text|app.ts|Private allowed and blocked, live denials|isolated 201 and 422, http 401/400/422|PASS|No approved public message|
|C10 POST M/ask question|app.ts|Require answer and compare at seq|questions.jsonl 15/15|PASS|Limited scope|
|C11 POST M/simulate admin only|app.ts|Fan 403, guest 401, private admin 200|http and isolated|PASS|No public manual tick|
|C12 Public positive chat and admin simulation|app.ts|Publish then observe a real accepted message and extra ball|Production positive paths withheld|BLOCKED|Public post requires permission. Keep admin actions private|
|M1a Identity and roles|auth.ts|U signup role field, wrong password, duplicate, login, logout and expiry|recheck API and readiness tests|PASS|Server checks every protected request|
|M1b Session errors and payloads|app.ts|U bad JSON, wrong shapes, unknown ids, body limit|400, 404, 413, recheck|PASS|Added 413 handling|
|M1c Full live malformed/expired input matrix|app.ts|Repeat each negative case for every production endpoint|Only selective live negatives|NOT TESTED|No live expiry manipulation|
|M2a Automatic looping and ordinary cadence|engine.ts, app.ts|Recompute intervals and transitions over multiple cycles|score, steady, soak. Max 2674 ms after restart|PASS|Timer 2600 ms|
|M2b Uninterrupted cadence during maintenance|app.ts|No interval over 3 seconds during audit|gaps has six violations, max 27757 ms|FAIL|Guarded heavy helper. Single-writer restarts remain|
|M2c Legal counts, runs, extras, wickets, overs and rates|engine.ts|audit-score.mjs recompute totals, U fixtures for extras and strike|final-score 299 transitions, 11 extras, 14 wickets, recheck|PASS|Byes and leg-byes outside simulator|
|M2d Results and chases|engine.ts|U all out, free hit, tie, defence and chase on extra|recheck and final-summary|PASS|Five-over matches|
|M2e Durable sequence and replay|store.ts|Reopen fixture, compare stream, inspect SQLite index|replay.test.ts and resources. Release boundaries 155810 and 155892 persisted|PASS|Single owner only|
|M2f Automatic competing simulator exclusion|app.ts|Start multiple writers safely|No distributed ownership lease|NOT IMPLEMENTED|Keep one writer|
|M3a All 50 fans under 1 s|hub.ts|Five common live deliveries, measure every receipt|post-live.json maximum 176.5 ms, local-final.json 4 ms|PASS|Estimated clock offset|
|M3b Ordered reconnect|hub.ts|One, many, missing and invalid cursors, active publication, cycle and restart|U replay and API cases, replay2|PASS|No forced production restart for the test|
|M3c Heartbeat and cleanup|hub.ts|soak.mjs six waves and final zero clients|soak, 531 balls, one upgrade listener|PASS|Short local test|
|M3d Slow clients and multi-day memory|hub.ts|Throttle reads and monitor long-duration growth|No long soak or forced slow readers|NOT TESTED|Review buffers before scaling|
|M4a Lock and uniqueness|app.ts, store.ts|U race eight picks then start with extra|One accepted, seven conflicts, first wide locks|PASS|BEGIN IMMEDIATE and unique key|
|M4b 10/3/0 and boundaries|engine.ts, app.ts|U all nine combinations and 0/5/6/10/11, extras|readiness.test.ts, api.test.ts|PASS|Partial finishing over settles|
|M4c Ranking and feedback|store.ts, client/src/App.tsx|Live settlement and private browser submission|http, rebrowser. 201 for over index 2 followed by index 3 after 17 ms in earlier failed test|PASS|32de6c4 keeps receipt and checks the appropriate control|
|M4d Exact ties and interrupted settlement|store.ts|Force equal names and restart at settlement|Not directly exercised|NOT TESTED|Ordering by points, correct, name|
|M5a Authenticated realtime delivery|app.ts, hub.ts|Real private Groq allow, inspect socket and storage|isolated only allowed comment visible|PASS|Test moved outside serving container|
|M5b Five messages per ten seconds|store.ts|U race six and retry after 10050 ms|Five 201, sixth 429, retry 201|PASS|Rejected attempts also consume slots|
|M5c Abuse and provider failure|ai.ts, groq.ts|U language fixtures, unavailable provider and private real moderation|isolated 422, recheck outage, no rejected broadcast|PASS|d40955c expands local filter|
|M5d Full multilingual LLM and independent-user matrix|ai.ts|Each category through live provider, simultaneous separate quotas|Only a subset ran on real Groq|NOT TESTED|Avoid exhausting shared limits|
|M6a One grounded AI line per ball|commentary.ts, local-call.ts|audit-commentary.mjs validate model, outcome and replay|commentary and final-ai 60/60 first publication, final-score 300 stored|PASS|Constrained calls with deterministic context, no universal guarantee|
|M6b Slow or failed inference|app.ts, summary-queue.ts|U delayed, invalid and failed completions|recheck preserves seq and live delivery|PASS|Private fault injection only|
|M6c Grounded Q&A and refusal|app.ts|questions.mjs compare against matching seq, incognito top scorer|14/15 initially, 15/15 after 0102e4a. questions-before.jsonl and questions.jsonl|PASS|Four unsupported cricket scopes explicitly refused|
|M7a Responsive destinations|client/src|layout-review.mjs Chrome 20 sizes and WebKit five|post-layout and post-webkit clean. Inspected montages and states|PASS|Authentication selector now excludes closed mixer|
|M7b Keyboard, labels, motion, zoom|App.tsx, match.css|B, axe on first size, stress fixtures and 200% root text|post-ui, stress-final. Home link name and focusable main fixed|PASS|Automated scope|
|M7c Loading, error, retry, empty commentary|App.tsx|B route-controlled failures|rebrowser and network.png|PASS|Simulated failure|
|M7d Full state matrix|client/src|Expired auth, empty matches, all disabled and fallback states|Not all exercised|NOT TESTED|Demo always present|
|M7e Human screen-reader review|client/src|Listen for excessive live announcements|No assistive technology session|BLOCKED|Needs manual device review|
|G1 Private two-hub Redis|scripts/private-pair.ts|Two processes, 50 fans, move between hubs and drop publication|First burst missed threshold, rerun 296 ms, pair2|PASS|Private feasibility only. Performance inconsistent under contention|
|G1 Public multi-instance routing|scripts/redis-hub.ts|Check VPS deployment|One public API|NOT IMPLEMENTED|Private only by instruction|
|G2 Three highlights|innings.ts, summary-queue.ts|audit-summary.mjs compare score, top batter and boundaries against REST, socket, UI, reload|summary and final-summary four natural innings, all three highlights each|PASS|Delayed cases tested privately|
|B1 Background wicket push|push.ts, public/sw.js|Close all match tabs, inspect browser notifications, unsubscribe|push seq 155848 and unsubscribe 200|PASS|Chrome running|
|B2 Phone and exited browser push|public/sw.js|Real devices|Deferred by owner|BLOCKED|Physical test needed|
|B3 Offline scorecard|public/sw.js, client/src/api.ts|Disable networking and reload|post-ui desktop and mobile cached score|PASS|No physical install test|
|B4 Speech UI|client/src/App.tsx|B simulated recognition fills question and submits|rebrowser|PASS|Simulation only|
|B5 Actual microphone|client/src/App.tsx|Speak and verify transcript|Deferred by owner|BLOCKED|Needs permission and hardware|
|D1 Public eligible repository|scripts/check-repo.mjs|Read anonymous metadata and compare tracked files|repo creation Dec 21 22:25:56 IST|PASS|After midnight|
|D2 Earlier five-date condition|Git history|Count distinct IST commit dates|21, 22, 26, 27 December|FAIL|Final pasted brief uses creation cutoff. No rewritten dates|
|D3 Clean build and regression|package-lock.json|Fresh clone, npm ci, npm run check, browser suite|recheck 67, rebrowser 24, post-ui 18|PASS|Python setup test also passed|
|D4 Defensive scan|scripts/history-check.py|Scan reachable objects and builds, npm audit|No unexplained matches, npm-final.json zero known advisories|PASS|Signature scope only|
|D5 January availability|Oracle and Groq|Check certificate, quotas, capacity, external monitoring|resources and performance report. Future period unavailable|BLOCKED|Check account limits and monitor uptime|

### Scope and reproduction

54 rows. 42 executed with definitive results, comprising 40 PASS and 2 FAIL. Five BLOCKED, five NOT TESTED and two NOT IMPLEMENTED. Blocked rows can contain partial evidence. Counts are separate from test runner totals. All reports refer to December 27, 2026. The release API is 3fdba9f, followed by static updates through 32de6c4. The served JavaScript filename index-CiX8FYEn.js matched local dist. No submission was made.

- [Extended observation](docs/evidence/extended) had zero intervals above 3 seconds over 181 consecutive gaps after restart. [Read-only SQLite cross-check](docs/evidence/innings) found 184/184 initial SmolLM2 calls through 156076 and validated all six newly completed innings against final scores, leading batters and boundary totals. The archive includes historical upgrades. This does not establish historical first-publication coverage. Grammar-constrained generation and deterministic rendering limit expressive variety.
- The first production test expected a JSON 200 on logout. The route returns empty 204. Corrected scripts/verify-http.mjs and ran it again. Two real review accounts and their predictions remain. No successful public chat post. An isolated VPS process exercised approved and rejected messages on loopback. It used the actual provider ledger and key mount. Local suites include simulated outcomes and provider failures.
- The initial fresh-clone browser failure was 23/24. The trace showed a 201 at 5027.981 ms followed by two authoritative next-window responses at 5045.424 and 5045.483 ms. The previous test expected a locked button even for the next over. The replacement checks an exact server receipt plus disabled controls for the same window or a fresh selection for a different one. The final clone passed all 24. The authenticated receipt was verified privately. The final 18 public browser cases exclude write flows and include synthetic animation and audio events.
- Run node scripts/layout-review.mjs with TARGET_URL set to the public HTTPS origin and arguments 320x680 360x800 375x812 390x844 412x915 430x932 600x960 960x600 768x1024 1024x768 820x1180 1180x820 1024x1366 1366x1024 1280x720 1366x768 1440x900 1920x1080 2560x1440 3440x1440. CHECK_ONLY=1 omits pictures. WEBKIT=1 selects WebKit. STRESS=1 with 320x680 uses long fixtures and loading errors. Full-page captures extend the scrolling area for inspection. Native viewport checks separately exercise navigation and overflow. The original hidden dialog selector and axe findings were fixed. Browser emulation cannot establish readability on every real device.
- Other commands include node scripts/check-incognito.mjs, node scripts/audit-contract.mjs, node scripts/audit-score.mjs, node scripts/audit-fans.mjs, node --import tsx scripts/soak.mjs, node --import tsx scripts/audit-commentary.mjs, node scripts/audit-summary.mjs, node scripts/questions.mjs and node scripts/verify-webpush.mjs. The last two use hosted resources. Run questions separately from other Ask checks because of rate limits. Run python3 -B -m unittest discover -s tests and oxlint server client/src shared scripts tests. Python passed one case, lint finished clean after removing two unnecessary constructs. Earlier local Vite runs warned about NODE_ENV in the developer environment. The new clone built without that local file.

### Multi-hour follow-up

A later unauthenticated health request returned ok. AFTER_SEQ=155892 node scripts/audit-contract.mjs checked seq 155893 through 162354. All 6,461 intervals were within three seconds over about 4 hours 40 minutes. Mean 2601.11 ms, p95 2602 ms, maximum 2674 ms. A separate [read-only database check](docs/evidence/longaudit) through 162361 verified 6,469 consecutive first-publication SmolLM2 calls and all 216 newly completed innings with three validated highlights each. Zero pending calls at observation. This larger window overlaps the earlier samples. Earlier maintenance gaps remain recorded.
