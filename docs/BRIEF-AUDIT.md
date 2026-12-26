# Krikbuzz Live · 26 December 2026

These are developer-run checks against the supplied contract. Public tests use HTTPS and WSS. Tests that create accounts, change roles, simulate deliveries, send chat or place predictions use isolated application fixtures.

## Mandatory checks

| Area | Evidence |
| --- | --- |
| M1 | Private VPS signup returned 201 and ignored a requested admin role. Login returned 200. Simulation returned 401 anonymously, 403 as a fan and 200 as a private admin. Sessions use random bearer tokens with hashed storage and expiry. Passwords use salted scrypt. Public demo login and logout worked in a fresh browser context. |
| M2 | The initial REST sample covered 134138–134437. All 299 transitions matched independently computed scores, wickets, legal balls, overs and run rates. It included 13 extras, 17 wickets and nine innings changes. Timer measurements and the fix are below. |
| M3 | The first public run delivered 250 ordered frames to 50 clients, with an estimated maximum delay of 100 ms. A reconnect recovered 134439 and 134440 before 134441. Tests measure a finite sample from one location. |
| M4 | Local API tests covered duplicate submissions, first-wide locking, 10/3/0 points and leaderboard updates. The database enforces uniqueness on fan, match, cycle, innings and over. |
| M5 | A private in-memory app on the VPS used real Groq moderation. Abuse outside the keyword filter returned 422, praise returned 201 and only praise reached storage and the socket. The sixth attempt returned 429. Rejected attempts count toward the sliding ten-second window. Provider failure returns 503. |
| M6 | At 134438 the demo fan received Travis Head, 39 from 18 legal balls, matching REST. A weather question was refused. Tests cover unsupported scope and injected numbers. The model supplies an intent and code computes answers. All 30 initial live calls at 134433–134462 matched REST. See [four-day evidence](M6.md) for the 33 provisional calls at rollout. |
| M7 | Twelve isolated Chrome tests passed across desktop and emulated mobile, including loading, empty, error, retry and keyboard states. No overflow on four views at six widths from 320 to 1440 px. Selected axe checks found no violations at 375 and 1440 px. Manual screen-reader navigation remains unverified. |

## Optional and bonus

- The private Redis exercise ran two Node processes with 50 clients and eight notifications. Five ordered deliveries reached the clients in 287 ms total. Reconnect recovered 6, 7 and 8, and SQLite recovered a dropped publication. Production runs one application process.
- Both innings ending at 134442 and 134472 had immediate three-highlight SmolLM2 summaries. Mobile reload, WebSocket and REST agreed.
- A temporary Chrome profile closed all match tabs after 134447. It received the notification for wicket 134451 and unsubscribed successfully. Chrome was running. Phone and fully exited browser delivery remain unverified.
- Six public desktop and mobile-emulation checks covered keyboard navigation, offline scorecard reload, reconnect and footer behavior. Voice recognition passed with a simulated transcript. A physical microphone remains untested.

## Operating limits

TLS was trusted through 21 March 2027. Docker, Nginx and the renewal timer were enabled. Both containers used restart policies and the model had networking disabled. The host reported 42 GB available and 408 MB of application data. These checks cannot guarantee uninterrupted service through 31 January. The VPS, SQLite writer and private model are single points of failure. Large replays from zero can transfer the entire history. Use the latest stored sequence on reconnect.

## Release and submission review

GitHub reports creation on 21 December 2026 at 22:25:56 IST, after midnight. The public repository includes setup, a restricted fan login, feature status, the AI usage log, an environment template and architecture documentation covering the diagram, data model and trade-offs. Admin credentials remain private. The public branch history spans three IST dates. The final pasted checklist specifies a creation cutoff. An earlier version also asked for commits on five dates, which this history does not meet.

The ten required HTTP method and path declarations plus the WebSocket path and query names match the brief. No separate named AI tools were specified. A fresh public clone of c3d8c46 installed with npm ci, built and passed all 59 tests. The Python credential-helper test passed and the production npm audit reported no known vulnerabilities. Automated secret checks are limited to detectable patterns in reachable history.

### Timing correction

With the previous 3,000 ms timer, 208 of 299 stored intervals exceeded 3,000 ms. Maximum gap was 3,175 ms. Release fd3583e now caps the requested interval at 2,600 ms, including for existing hosts configured to request 3,000 ms. The previous process ended at 134526. Measure from 134527 onward with `AFTER_SEQ=134526 node scripts/audit-contract.mjs` shortly after release, or omit AFTER_SEQ to sample the most recent 300 deliveries. Startup and maintenance gaps are outside this sample. A timer cannot guarantee a hard deadline under arbitrary host stalls.

The post-deployment public fan test delivered all 250 frames at 134529–134533 with median 35.5 ms, p95 44.5 ms and maximum 49.5 ms. The fastest calibration round trip was 43 ms. Reconnect delivered 134534 and 134535 before live 134536. Fresh Chrome verified the top scorer at 134540 against REST and received a refusal for weather at 134541. The six public UI tests and the accessibility scan remained clear.

From 134527 to 134570 all 43 intervals met the three-second threshold. The mean was 2,601.5 ms, p95 was 2,602 ms and maximum was 2,632 ms. A separate 300-ball score check spanned the restart with contiguous sequences. At 134529–134558 all 30 deliveries had distinct rendered SmolLM2 calls on arrival, with no corrections and identical REST replay. Match 2237 ended its innings at 134536 and 134568. Both published immediate AI summaries with three verified facts each, including after mobile reload.
