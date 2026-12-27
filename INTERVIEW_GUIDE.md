# Walking through Krikbuzz

## How does a fan catch up?

```mermaid
sequenceDiagram
 participant C as React
 participant H as Hub
 participant S as SQLite
 C->>H: /ws?matchId=demo&since=141
 H->>S: Read high water mark
 H->>H: Register client as replaying
 S-->>H: Ordered pages through cutoff
 H-->>C: Missing deliveries
 H-->>C: Queued newer commits then replay_complete
 H-->>C: Live ball
```

Start in [tick](server/app.ts). The simulator reads the last persisted seq and commits seq + 1, the snapshot and prediction settlement in one transaction. Only then does it broadcast. A new cycle keeps the sequence. In [Hub.connect](server/hub.ts) no await splits reading the cutoff and registering the socket. Replay yields between pages of 100. Newer deliveries queue during those yields. Draining and switching to live are synchronous. The hub limits buffering and can disconnect slow consumers.

In [useLiveMatch](client/src/api.ts) ignore already applied sequences, stage later events by number and apply only a contiguous prefix. REST can fill holes. Reconnect backs off up to 15 seconds. The saved cursor and persistent database permit replay after a restart. Delivery can repeat on the wire. Applying once depends on the cursor. See [restart fixture](tests/replay.test.ts) and [live reconnect](docs/evidence/reconnect).

## How do we prevent invented statistics?

```mermaid
flowchart LR
 Q[Question] --> I[Intent only]
 I --> V[Scope checks]
 V --> S[SQLite snapshot and sequence]
 S --> A[Server renders answer or refuses]
 B[Private simulator rolls] --> F[Delivery facts]
 F --> M[Constrained SmolLM2 batch]
 M --> C[Validate wording and bind facts at publication]
```

[Groq](server/groq.ts) uses GPT-OSS 20B for intent and moderation. The server computes runs, overs, wickets and rates. A generated number cannot flow into the answer. Intent can still be wrong. In our audit the target was 44 but only 40 were needed. The explicit chase question now selects required runs. Historical over slices, best strike rate and wicket leaders receive refusals. Show the sequence join in [questions.mjs](scripts/questions.mjs).

[local-call.ts](server/local-call.ts) constrains batched wording. [commentary.ts](server/commentary.ts) associates calls with reserved outcomes and supplies a provisional word-model line on deadline misses. Names and contextual scores come from the engine. [summary-queue.ts](server/summary-queue.ts) releases three validated highlights at the innings boundary or repairs a pending summary later. Show how late output stays tied to its sequence. Local development without a model uses fallback copy.

## What breaks at 100,000 fans?

The explicit 2,000-client guard in [hub.ts](server/hub.ts) alone rules out that claim. The OS file descriptor limit and memory may bind earlier. The measured 3.53 KB frame at 100,000 fans every 2.6 seconds implies about 136 MB/s or 1.09 Gbit/s before TLS, leaderboard, viewer broadcasts and replay. Repeated JSON encoding, handshake bursts and synchronous SQLite work compete for one event loop. Even the ideal socket cap needs at least 50 hubs without headroom. Short local RSS samples include the test clients, so they cannot price production memory per connection.

Move TLS and balancing to an edge, pre-encode frames, batch presence, add jitter to backoff and bound replay. Keep one fenced writer per match. Use durable partitions and snapshots for history, with a broker notifying stateless hubs. Redis pub/sub alone loses notifications during outages. The private relay repairs ball gaps by polling shared SQLite. Multiple hosts need shared durable storage, not that local file. Separate model workers from fan-out and budget interactive inference. Measure queue age, event loop delay, lag by seq, socket buffers, failed reconnects, disk and provider errors. Test failover before raising limits.

## Questions to rehearse

- Why SQLite? Atomic local updates and ordered replay at low cost. Synchronous reads and one disk limit horizontal growth.
- Why does 4.5 mean 29 balls? Four completed overs plus five legal balls. Wides and no-balls add runs without advancing the count.
- What locks a prediction? Inside BEGIN IMMEDIATE the first delivery, including a wide, closes the over. The unique user/cycle/innings/over key prevents duplicates. Only unsettled rows get points. A partial finishing over counts, unreachable future overs are cancelled.
- Why can chat return 503? Hosted moderation fails closed under provider errors or exhausted budgets. Five attempts per rolling ten seconds are tracked separately per account.
- What does offline mean? The shell and last saved public data remain visible. Live updates require reconnection. Background push requires an active browser push subscription.
