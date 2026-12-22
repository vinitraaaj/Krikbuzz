# Architecture

Krikbuzz Live uses one TypeScript service and one durable SQLite database. This makes the simulator the sole writer and keeps deployment small while meeting the 50-fan evaluation scenario. The client, API, and WebSocket connection share an origin.

```mermaid
flowchart LR
  Browser[React mobile web app] -->|HTTP + bearer token| API[Express API]
  Browser <-->|ordered ball / chat / leaderboard events| Hub[WebSocket hub]
  Timer[3-second simulator] --> Engine[Pure cricket engine]
  Engine -->|transaction: ball + snapshot + settlement| DB[(SQLite WAL on persistent disk)]
  DB -->|committed delivery| Hub
  API --> DB
  DB -->|stored match facts| Ask[Grounded question handler]
  Ask --> API
  Engine -.->|after publication| AI[Bounded AI work]
  AI <-->|commentary / moderation / intent / summary| LLM[External LLM provider]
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
4. The VPS consumes a private prepared line or renders a library entry inside the delivery transaction. The initial WebSocket event and REST replay carry identical commentary.

A reconnecting browser supplies its last applied sequence in `/ws?matchId=demo&since=N`. The hub captures a high-water sequence, reads persisted deliveries through that sequence in ascending batches, and queues newer live balls separately while replay runs. It yields between batches so large histories do not monopolize the event loop. After replay, it drains the queued balls in order before switching that connection to direct live delivery. The browser deduplicates by sequence and detects gaps rather than silently skipping them. `replay_complete` identifies the handoff.

Slow clients must not accumulate unbounded outbound memory; a disconnected slow fan can reconnect and use the durable log. Heartbeats clean up abandoned sockets. The HTTP endpoint `GET /api/matches/:id/balls?since=N` provides the same recovery source.

## Cricket and prediction rules

The five-over exhibition has two innings of at most 30 legal deliveries. Wides and no-balls add extras without advancing the legal-ball count. Overs are displayed as `floor(legalBalls / 6).(legalBalls % 6)`; run rate uses legal balls, not delivery count. Batter runs, balls, boundaries, strike changes, all-out innings, targets, and chase completion are handled by the engine and covered by focused tests.

Prediction API overs are **zero-based**. The UI displays one-based over labels. A fan may predict an unstarted over; the first delivery, including a wide or no-ball, locks it. After the over starts, the prediction window points at the next unstarted over. The server rechecks the window at insertion, and the database enforces uniqueness. A completed over awards 10 points for the correct bucket, 3 for an adjacent bucket, and 0 otherwise. Buckets are ordered `0–5`, `6–10`, `11+`. Predictions and leaderboard updates are shared through the live service.

## Grounded AI

The production worker plans 21 rolls using server randomness, simulating the next states privately without advancing the published sequence. The first three deliveries give inference a head start. For each remaining delivery Groq writes a short call from the sequence and outcome using a limited cricket grammar. The server checks the entire call against that outcome before substituting names and adding a score or milestone from the same ball. Model output never sets the roll, score, timing or winner.

The private prepared_commentary table holds sequence, roll and optional text. Only the simulator reads it. Each line must exactly match a permitted composition for its sequence, both when stored and when published. Late results cannot recreate consumed rows. The public balls table, prediction locks and replay all follow actual publication.

The reviewed commentary_library table contains 105 base calls expanded into 1,116 combinations with optional scorecard details. The public source is groq_generated for grammar-constrained calls, ai_batch for older model selections, ai_library for local rendering of reviewed wording, or template for an unsupported outcome. Earlier records keep their original labels. A separate legacy adapter handles generic development providers.

For questions, numerical results are computed from stored match state and delivery records. The LLM can choose a supported question intent, but arbitrary model text and SQL are not executed and model-provided numbers are not accepted as authoritative. The response includes evidence and the source sequence. Unsupported questions receive a refusal instead of an invented statistic.

Chat text is untrusted data. Auth, size limits, rate limits, and moderation all run on the server; a browser cannot opt out. Configure a real provider to evaluate AI moderation. The local keyless demo uses keyword screening. The hosted adapter returns HTTP 503 if its key, quota or model is unavailable.

## Security and operations

Passwords use the platform's scrypt implementation and random salts. Bearer sessions are random opaque tokens whose hashes are persisted. Roles come from persisted user records; signup always creates a fan, and only environment bootstrap creates an admin. Parameterized SQL separates input from statements. Input validation, JSON size limits, safe response headers, and same-origin deployment reduce common application risks. Do not place production secrets in the frontend bundle.

SQLite uses WAL on a persistent volume. Commit succeeds before the corresponding live event is sent. One process owns the simulator; running multiple independent replicas against separate disks would produce inconsistent matches. A persistent disk is mandatory in production. Back up the database and test recovery before relying on long-term availability.

## Trade-offs and 100,000 fans

This deployment deliberately avoids a second database service, a message broker, and multiple API instances. SQLite's synchronous statements are short, but a large replay or expensive query blocks the Node event loop; this design is not a claim of 100,000-fan capacity. WebSocket connection count, outbound bandwidth, per-client buffers, and replay queries become the first pressures.

To scale, move durable state to Postgres, give the simulator an elected single-writer lease, commit events through a transactional outbox, and distribute them to stateless hubs through Redis Streams or another durable stream. Plain pub/sub can fan out promptly but cannot itself replay missed data; sequence-based database or stream recovery remains necessary. Hubs need bounded buffers, pagination/streaming of long replay, regional placement, admission limits, load tests, and metrics. Predictions need database constraints and transactional locking across all replicas; rate limits need shared counters. Add two-instance integration tests before claiming G1.

The production worker has a bounded private queue, one pending batch request, SQLite-backed quota limits and a cooldown. At scale, monitor queue age, validation rejects and provider latency.

## Code walkthrough route

Start with shared types, then the pure engine, persistence/schema, auth, prediction transactions, WebSocket replay and publication, AI grounding, API routes, and finally client state and presentation. Finish by running tests and following one ball from generation through persistence, publication, replay, display, and asynchronous commentary. See `docs/AI_USAGE.md` for how AI assisted implementation; the author should understand every shipped line before submission.

## Web Push

The header bell requests browser consent and registers a subscription for the demo match. The server stores the browser-provided endpoint and encryption keys in SQLite for a 15-minute alert window. Registration, status and removal require the subscription details. These are device capabilities and should never be logged. The server accepts only known HTTPS push-service hosts and rate-limits changes. There is no public send endpoint.

After the delivery transaction commits and the hub publishes the ball, each wicket starts asynchronous encrypted Web Push delivery. Six workers per wicket dispatch payloads containing the committed score and sequence. Expired records are pruned on registration and wickets. HTTP 404/410 removes stale subscriptions. Delivery is best effort, with a maximum 60-second TTL. The service worker displays a notification tagged by sequence and focuses or opens the match when clicked.

## Private Redis experiment

The [separate test harness](docs/ROUND2.md) connects the writer's Hub to a Redis publisher. A second Node process subscribes via a Unix socket and runs a WebSocket-only Hub on loopback. The two processes share one SQLite WAL file. Each commit signal tells the subscriber to read durable balls after its cursor. A two-second poll repairs missing signals. Each socket ignores notifications already covered by its replay cutoff. Chat, commentary updates, summaries and leaderboard events travel as transient messages. Viewer counts are process-local. The relay has no API or simulator and production never starts it. A Redis outage can exceed the one-second goal during recovery.
