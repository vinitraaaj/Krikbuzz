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
4. The transaction also enqueues AI commentary when a provider is configured. A separate worker runs afterward; its completion publishes a commentary event for the original sequence. It cannot delay or replace the delivery event.

A reconnecting browser supplies its last applied sequence in `/ws?matchId=demo&since=N`. The hub captures a high-water sequence, reads persisted deliveries through that sequence in ascending batches, and queues newer live balls separately while replay runs. It yields between batches so large histories do not monopolize the event loop. After replay, it drains the queued balls in order before switching that connection to direct live delivery. The browser deduplicates by sequence and detects gaps rather than silently skipping them. `replay_complete` identifies the handoff.

Slow clients must not accumulate unbounded outbound memory; a disconnected slow fan can reconnect and use the durable log. Heartbeats clean up abandoned sockets. The HTTP endpoint `GET /api/matches/:id/balls?since=N` provides the same recovery source.

## Cricket and prediction rules

The five-over exhibition has two innings of at most 30 legal deliveries. Wides and no-balls add extras without advancing the legal-ball count. Overs are displayed as `floor(legalBalls / 6).(legalBalls % 6)`; run rate uses legal balls, not delivery count. Batter runs, balls, boundaries, strike changes, all-out innings, targets, and chase completion are handled by the engine and covered by focused tests.

Prediction API overs are **zero-based**. The UI displays one-based over labels. A fan may predict an unstarted over; the first delivery, including a wide or no-ball, locks it. After the over starts, the prediction window points at the next unstarted over. The server rechecks the window at insertion, and the database enforces uniqueness. A completed over awards 10 points for the correct bucket, 3 for an adjacent bucket, and 0 otherwise. Buckets are ordered `0–5`, `6–10`, `11+`. Predictions and leaderboard updates are shared through the live service.

## Grounded AI

Commentary receives only immutable delivery facts: batter, bowler, outcome, bat runs, extras, and wicket flag. It never holds up the commit/fan-out path. Each configured-provider ball has a durable job; two workers cap concurrency, and failures trigger a cooldown rather than a tight retry loop. A provider failure leaves clearly identified fallback text while the score continues. Pending jobs survive a restart. Commentary is associated with its original `seq`, so an out-of-order inference completion cannot attach a sentence to the wrong ball.

Generation is deliberately constrained: the provider selects an exact sentence from three candidates derived from those facts. The server rejects altered sentences and invented details. This favors reliable grounding over unrestricted model-written color, and makes the claim that commentary uses ball data alone auditable.

The persistent semantic cache keys commentary by exactly those supplied facts, provider, model, and prompt version. It deliberately excludes scoreboard totals and over numbers; a cached sentence cannot mention a previous score or over. The repeated simulator can therefore reuse a genuine model-generated sentence for the same delivery facts, reducing calls after warm-up. Different facts cannot reuse the same cache entry. Templates remain labelled as templates until a valid generated or cached line is attached.

For questions, numerical results are computed from stored match state and delivery records. The LLM can choose a supported question intent, but arbitrary model text and SQL are not executed and model-provided numbers are not accepted as authoritative. The response includes evidence and the source sequence. Unsupported questions receive a refusal instead of an invented statistic.

Chat text is untrusted data. Auth, size limits, rate limits, and moderation all run on the server; a browser cannot opt out. Configure a real provider to evaluate AI moderation. With no key, the app makes its degraded capability visible rather than claiming full AI protection.

## Security and operations

Passwords use the platform's scrypt implementation and random salts. Bearer sessions are random opaque tokens whose hashes are persisted. Roles come from persisted user records; signup always creates a fan, and only environment bootstrap creates an admin. Parameterized SQL separates input from statements. Input validation, JSON size limits, safe response headers, and same-origin deployment reduce common application risks. Do not place production secrets in the frontend bundle.

SQLite uses WAL on a persistent volume. Commit succeeds before the corresponding live event is sent. One process owns the simulator; running multiple independent replicas against separate disks would produce inconsistent matches. A persistent disk is mandatory in production. Back up the database and test recovery before relying on long-term availability.

## Trade-offs and 100,000 fans

This deployment deliberately avoids a second database service, a message broker, and multiple API instances. SQLite's synchronous statements are short, but a large replay or expensive query blocks the Node event loop; this design is not a claim of 100,000-fan capacity. WebSocket connection count, outbound bandwidth, per-client buffers, and replay queries become the first pressures.

To scale, move durable state to Postgres, give the simulator an elected single-writer lease, commit events through a transactional outbox, and distribute them to stateless hubs through Redis Streams or another durable stream. Plain pub/sub can fan out promptly but cannot itself replay missed data; sequence-based database or stream recovery remains necessary. Hubs need bounded buffers, pagination/streaming of long replay, regional placement, admission limits, load tests, and metrics. Predictions need database constraints and transactional locking across all replicas; rate limits need shared counters. Add two-instance integration tests before claiming G1.

The current AI worker has durable jobs, two-worker concurrency, provider timeouts, semantic caching, and a retry cooldown. At scale, add queue-depth limits and alarms, explicit overload policy, quota dashboards, and a spend ceiling. Scaling inference independently protects the score path. A model outage should degrade commentary and interpretation while stored-stat questions and score delivery remain available. A prolonged provider outage can accumulate a durable backlog; monitor that backlog and make recovery capacity an operational concern.

## Code walkthrough route

Start with shared types, then the pure engine, persistence/schema, auth, prediction transactions, WebSocket replay and publication, AI grounding, API routes, and finally client state and presentation. Finish by running tests and following one ball from generation through persistence, publication, replay, display, and asynchronous commentary. See `docs/AI_USAGE.md` for how AI assisted implementation; the author should understand every shipped line before submission.
