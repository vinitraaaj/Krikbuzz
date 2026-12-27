# Architecture

Krikbuzz Live uses one TypeScript service and one durable SQLite database. One API process owns writes and its simulator owns ball generation and keeps deployment small while meeting the 50-fan evaluation scenario. The client, API, and WebSocket connection share an origin.

```mermaid
flowchart LR
  Browser[React mobile web app] -->|HTTP + bearer token| API[Express API]
  Browser <-->|ordered ball / chat / leaderboard events| Hub[WebSocket hub]
  Timer[2.6-second simulator] --> Engine[Pure cricket engine]
  Engine -->|transaction: ball + snapshot + settlement| DB[(SQLite WAL on persistent disk)]
  DB -->|committed delivery| Hub
  API --> DB
  DB -->|stored match facts| Ask[Grounded question handler]
  Ask --> API
  Engine -.->|after publication| AI[Bounded AI work]
  AI <-->|moderation, intent| LLM[Groq]
  AI <-->|calls and innings highlights via Unix socket| Model[SmolLM2 via llama.cpp]
  AI -->|commentary update| DB
  AI --> Hub
```

## Data model

The core persisted entities are users, sessions, match state, balls, predictions, chat messages, chat rate-limit attempts, innings summaries, AI jobs, and a commentary cache. Password hashes and session-token hashes are kept server-side; API responses expose only safe user fields.

Every delivery stores its globally increasing `seq`, cycle, innings, zero-based over, legality, batsman/bowler, runs/extras/wicket, timestamp, and the resulting scoreboard snapshot. The snapshot is sufficient to restore the scorecard after a restart. The full immutable delivery log is the replay source, not a lossy in-memory buffer.

A match `cycle` distinguishes repeated demo matches. Sequences continue increasing when the demo loops. Predictions are unique on `(match, user, cycle, innings, over)`; using an over number alone would let a prediction from an earlier loop collide with a later one. Settled points and actual buckets persist with the prediction. Chat messages retain their authenticated author and match.

## Delivery path and reconnect ordering

1. The timer asks the pure engine for the next delivery and resulting state.
2. A synchronous SQLite transaction stores that ball and state, and settles a completed over's predictions.
3. Only after commit does the hub publish the ball. An event contains both `type: "ball"` and its increasing integer `seq`.
4. The first frame includes a call. A late LLM completion can replace a provisional word-model call at the same sequence. Stored replay retains its initial source.

A reconnecting browser supplies its last applied sequence in `/ws?matchId=demo&since=N`. The hub captures a high-water sequence, reads persisted deliveries through that sequence in ascending batches, and queues newer live balls separately while replay runs. It yields between batches so large histories do not monopolize the event loop. After replay, it drains the queued balls in order before switching that connection to direct live delivery. The browser deduplicates by sequence and detects gaps rather than silently skipping them. `replay_complete` identifies the handoff.

Slow clients must not accumulate unbounded outbound memory; a disconnected slow fan can reconnect and use the durable log. Heartbeats clean up abandoned sockets. The HTTP endpoint `GET /api/matches/:id/balls?since=N` provides the same recovery source.

## Cricket and prediction rules

The five-over exhibition has two innings of at most 30 legal deliveries. Wides and no-balls add extras without advancing the legal-ball count. Overs are displayed as `floor(legalBalls / 6).(legalBalls % 6)`; run rate uses legal balls, not delivery count. Batter runs, balls, boundaries, strike changes, all-out innings, targets, and chase completion are handled by the engine and covered by focused tests.

Prediction API overs are **zero-based**. The UI displays one-based over labels. A fan may predict an unstarted over; the first delivery, including a wide or no-ball, locks it. After the over starts, the prediction window points at the next unstarted over. The server rechecks the window at insertion, and the database enforces uniqueness. A completed over awards 10 points for the correct bucket, 3 for an adjacent bucket, and 0 otherwise. Buckets are ordered `0–5`, `6–10`, `11+`. Predictions and leaderboard updates are shared through the live service.

## Grounded AI

The worker reserves up to 54 private simulator rolls, independent of viewer count. It computes each delivery with the same engine as publication. SmolLM2 receives nine ordered outcomes in one prompt and generates a separate verb and outcome phrase for each under a constrained grammar. The tokenizer identifies whole words to favor during decoding. Only token IDs are cached by the app. The model server disables its extra prompt history cache. The server rejects a malformed batch before writing any of its lines. Names, milestones and score context come from the actual ball.

The private `prepared_commentary` table stores sequence, roll and optional model call. Each tick consumes its roll and line atomically with the score. Inference runs outside that transaction. A slow or malformed completion cannot change play. A bounded word-level decoder uses outcome-conditioned trigram counts, shorter contexts and smoothing learned from reviewed examples to generate a provisional call when the buffer runs dry. The grammar restricts next words to consistent outcomes.

The `pending_calls` table holds published provisional sequences. A late batch updates the matching provisional calls. When fewer than nine slots need filling, spare inference capacity completes older jobs in sequence order. The worker updates only commentary, preserves `initialCommentarySource` and emits a commentary event. When CPU throughput stays below simulator throughput this backlog can grow. Current source labels are `vps_llm` and `trigram`. Historical and local-development sources include `groq_generated`, `ai_batch`, `ai_library`, `ai` and `template`.

For questions, numerical results are computed from stored match state and delivery records. The LLM can choose a supported question intent, but arbitrary model text and SQL are not executed and model-provided numbers are not accepted as authoritative. The response includes evidence and the source sequence. Unsupported questions receive a refusal instead of an invented statistic.

Chat text is untrusted data. Auth, size limits, rate limits, and moderation all run on the server; a browser cannot opt out. Configure a real provider to evaluate AI moderation. The local keyless demo uses keyword screening. The hosted adapter returns HTTP 503 if its key, quota or model is unavailable.

## Three innings highlights

The same VPS inference worker handles ball calls and summaries serially. With at least ten calls ready, it simulates only already-reserved rolls from the current snapshot. If it reaches the end of an innings it requests a single three-part SmolLM2 completion. An outcome-specific grammar limits each sentence to verified facts. Names, scores, overs, runs, legal balls and boundary counts are server-supplied. The score line also includes a computed target or result.

The private `summary_jobs` table stores draft text under the final delivery sequence. No client sees it before that ball. The simulator validates again against the actual innings and persists the three highlights in the same transaction as the final ball. The WebSocket event follows the commit. On a missed deadline the app sends three scorebook facts with `pending: true`. A durable retry replaces those facts and emits the update even if the next match has started. No viewers or cloud quota are required. Reconnect replay includes the latest six summaries, and Insights displays the latest two.

The worker processes older records when at least 46 upcoming calls are ready and no ball corrections are pending. It attempts at most one historical job per minute. Original records are preserved in `original_summaries`, and replacements carry `backfilled: true`. The backlog can stall on a busy host. A scorebook fallback or historical AI ordering does not count as a newly generated summary.

## Security and operations

Passwords use the platform's scrypt implementation and random salts. Bearer sessions are random opaque tokens whose hashes are persisted. Roles come from persisted user records; signup always creates a fan, and only environment bootstrap creates an admin. Parameterized SQL separates input from statements. Input validation, JSON size limits, safe response headers, and same-origin deployment reduce common application risks. Do not place production secrets in the frontend bundle.

SQLite uses WAL on a persistent volume. Commit succeeds before the corresponding live event is sent. One process owns the simulator; running multiple independent replicas against separate disks would produce inconsistent matches. A persistent disk is mandatory in production. Back up the database and test recovery before relying on long-term availability.

## Trade-offs and 100,000 fans

This deployment deliberately avoids a second database service, a message broker, and multiple API instances. SQLite's synchronous statements are short, but a large replay or expensive query blocks the Node event loop; this design is not a claim of 100,000-fan capacity. WebSocket connection count, outbound bandwidth, per-client buffers, and replay queries become the first pressures.

To scale, move durable state to Postgres, give the simulator an elected single-writer lease, commit events through a transactional outbox, and distribute them to stateless hubs through Redis Streams or another durable stream. Plain pub/sub can fan out promptly but cannot itself replay missed data; sequence-based database or stream recovery remains necessary. Hubs need bounded buffers, pagination/streaming of long replay, regional placement, admission limits, load tests, and metrics. Predictions need database constraints and transactional locking across all replicas; rate limits need shared counters. Add two-instance integration tests before claiming G1.

One in-flight inference request limits CPU and memory pressure on the small host. Monitor inference duration, the number of ready calls, the oldest pending sequence and the fraction of initial frames generated by SmolLM2.

## Code walkthrough route

Start with shared types, then the pure engine, persistence/schema, auth, prediction transactions, WebSocket replay and publication, AI grounding, API routes, and finally client state and presentation. Finish by running tests and following one ball from generation through persistence, publication, replay, display, and asynchronous commentary. See `docs/AI_USAGE.md` for how AI assisted implementation; the author should understand every shipped line before submission.

## Web Push

The header bell requests browser consent and registers a subscription for the demo match. The server stores the browser-provided endpoint and encryption keys in SQLite for a 15-minute alert window. Registration, status and removal require the subscription details. These are device capabilities and should never be logged. The server accepts only known HTTPS push-service hosts and rate-limits changes. There is no public send endpoint.

After the delivery transaction commits and the hub publishes the ball, each wicket starts asynchronous encrypted Web Push delivery. Six workers per wicket dispatch payloads containing the committed score and sequence. Expired records are pruned on registration and wickets. HTTP 404/410 removes stale subscriptions. Delivery is best effort, with a maximum 60-second TTL. The service worker displays a notification tagged by sequence and focuses or opens the match when clicked.

## Private Redis experiment

The [separate test harness](docs/ROUND2.md) connects the writer's Hub to a Redis publisher. A second Node process subscribes via a Unix socket and runs a WebSocket-only Hub on loopback. The two processes share one SQLite WAL file. Each commit signal tells the subscriber to read durable balls after its cursor. A two-second poll repairs missing signals. Each socket ignores notifications already covered by its replay cutoff. Chat, commentary updates, summaries and leaderboard events travel as transient messages. Viewer counts are process-local. The relay has no API or simulator and production never starts it. A Redis outage can exceed the one-second goal during recovery.

## Browser and deployment boundaries

React renders the scoreboard and hash destinations in client/src/App.tsx. client/src/api.ts orders socket events, fills gaps from REST and caches the last public match snapshot. public/sw.js versions the shell independently. A fresh fan starts near the head. Returning fans replay from their saved cursor. The browser can opt into audio, speech and wicket notifications independently.

Nginx terminates HTTPS and upgrades /ws on the same host. One Docker API listener maps to loopback port 3101. Its read-only release, writable /data SQLite volume, private Groq key and private model socket have distinct mounts. The service does not need a developer laptop. The optional Redis relay is separate from production.

Sessions reference users. Predictions reference users and identify the match, cycle, innings and over. Chat references its author. The composite balls primary key orders replay. Summaries have a separate match/cycle/innings key. These are logical links to demo, not foreign keys to every delivery. Store startup uses idempotent schema creation. There is one synchronous SQLite handle per Store and no connection pool. Future schema changes need explicit migrations.

scripts/vps-update.sh validates the archive and backup, stops the previous writer, checks the new service and restores the previous container on a staging failure. Restart can leave a delivery gap. A live process can still stop ticking after a storage error. Monitor the sequence as well as process health. See PERFORMANCE_REPORT.md for the measured limits.
