# Performance and capacity · 27 December 2026

Use Node 24+, npm ci, then node --import tsx scripts/measure.mjs local 50. Replace local with live only with permission. Local runs use SQLite in memory and five ticks 250 ms apart in the runner process. Production uses natural deliveries over HTTPS/WSS from one external machine. See [per-client samples](docs/evidence/post-live.json). Rows are clients and columns follow the seq list. Timing starts at connection setup including seven health checks. Five common deliveries are measured after replay. The server timestamps each ball at generation before commit, so latency includes storage and scheduling. The client uses the midpoint of the fastest health round trip to estimate clock offset. Network asymmetry introduces uncertainty, approximately ±26.5 ms on the final public run. These are receive times, excluding DOM paint.

|Run|Fans|Delivered / expected|Min|Mean|p50|p95|p99|Max|Duration ms|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|Local|1|5/5|0|0.8|1|2|2|2|1293|
|Local|10|50/50|1|2.22|2|3|3|3|1305|
|Clean local final|50|250/250|1|2.56|3|4|4|4|1384|
|Local|100|500/500|2|6.92|7|10|11|11|1505|
|Local|250|1250/1250|3|12.16|14|21|22|23|1830|
|Local|500|2500/2500|5|22.30|24|32|33|34|2375|
|Public baseline|50|250/250|23.5|31.65|31.5|37.5|42.5|42.5|15475|
|Public after API update|50|250/250|25|40.75|40|53|55|55|13879|
|Public final|50|250/250|30.5|55.03|44.5|175.5|175.5|176.5|16355|

All quantiles in ms. Each table row had 100% success with zero missing, duplicate, out-of-order, invalid or late deliveries, connection errors or unexpected closes. Final seq 156013–156017. Final health requests ranged 53–424 ms. A separate [reconnect run](docs/evidence/replay2) peaked at 318 ms, missed two balls deliberately and resumed at 155906, 155907, 155908 in order. The restart test reopens SQLite, exercises ten cursors and checks client cleanup. No real slow-reader stress was performed.

## Stability and infrastructure

[Baseline cadence](docs/evidence/cadence) peaked at 2631 ms. [Audit interruptions](docs/evidence/gaps) show four gaps of 14.659, 27.757, 5.878 and 3.577 seconds during the additional in-container harness and two restart gaps of 11.795 and 8.356 seconds. The timestamps alone cannot establish exclusive causation. The isolated replacement passed. [Post-restart](docs/evidence/steady) seq 155893–156025 had 132 intervals, mean 2602.55 ms, p95 2604 ms, max 2674 ms. No continuous uptime guarantee.

The [local accelerated soak](docs/evidence/soak) used 100 ms ticks, a no-viewer interval, a 30-second connected period spanning heartbeat and five more waves of 50. At seq 531 clients returned to zero with one upgrade listener. Combined server and runner RSS grew from 77.4 to 85.5 MB, SQLite from 0.28 to 1.88 MB and maximum event loop delay was 21.73 ms. This short run cannot rule out leaks over weeks. Private Redis missed its 1 s burst threshold during backup. The same test [rerun](docs/evidence/pair2) took 296 ms for five ticks across 50 fans, verified chat, leaderboard events, reconnect across hubs and recovery after dropped publication. Full broker outage and restart remain untested.

[Production snapshot](docs/evidence/resources) showed 58/192 MiB for the API, 129/245 MiB for inference, zero pending calls and 43 prepared lines. CPU snapshots 0.23% and 112.29% respectively are instantaneous Docker readings. Cached indexed SQLite reads averaged 1.56 ms for 100 payloads across 50 iterations. No production event loop profiler was attached. Nginx and certbot.timer were active, the served certificate expires 21 March 2027 UTC and Docker uses unless-stopped. The backup workflow completed twice. No restore drill or full host reboot was attempted.

## Through January 31

At 2.6 seconds per ball, allow 33,231 deliveries/day or about 1.20 million over a conservative 36 days. The 490 MB backup near seq 155810 implies roughly 3.8 GB incremental SQLite growth at unchanged density, before WAL, logs, users and retained full backups. Disk showed 41 GB free. Monitor disk and sequence progress daily, limit release frequency and review backups before deletion. A 5.97 KB frame implies about 198 MB/day for one continuous viewer or 9.9 GB/day for 50 before other events. At 100,000 fans this sample implies about 230 MB/s. See [walkthrough](INTERVIEW_GUIDE.md).

Nine calls per full batch imply roughly 3,693 local generations/day plus innings work. No remote fee per ball. The Groq adapter caps attempts at 5/minute and 90/rolling day, at most 3,240 in 36 days. The ledger showed 20 recent reservations. [Groq organization limits](https://console.groq.com/docs/rate-limits) may restrict this further. [Oracle idle reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) and dependence on public DNS remain risks. No new paid services were introduced. Account balances, other tenancy consumption and future free-tier eligibility are unknown.
