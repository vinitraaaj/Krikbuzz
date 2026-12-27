# AI usage log

The assignment permits AI tools but requires the candidate to understand every line shipped. This log records assistance honestly; it is not a claim that the candidate has already completed the final walkthrough.

## Development assistance

OpenAI Codex assisted with architecture, TypeScript scaffolding, cricket-engine implementation, React interface work, API/auth/persistence/replay, AI integration, automated tests, and documentation. Parallel AI tasks divided implementation and review; no human teammates were involved in this workspace. The candidate requested a complete codebase walkthrough after development.

AI-generated code must be reviewed through the tests and the final walkthrough. Do not manufacture commit dates or describe AI-written code as unaided work. The brief explicitly allows AI tools; the candidate remains responsible for the design, correctness, and explanation of the submitted project.

## Runtime AI

| Feature | Model input | Guardrail |
| --- | --- | --- |
| Ball commentary | Outcome and runs, plus an outcome-specific grammar | SmolLM2 generates a call. Validate twice and fill names and context from the ball. |
| Match questions | User question and supported intent vocabulary | Stored-data calculations produce final numbers; unsupported questions refuse |
| Chat moderation | Untrusted message text | Server-side policy, size/rate/auth checks, HTTP 422 on rejection |
| Innings highlights | Structured innings facts | Stored association with cycle/innings; clearly identified fallback |

The VPS reads its key from a read-only secret mount. No model key belongs in the repository or client bundle.

## Earlier Groq deployment

- The prior deployment used Groq for all cloud inference. Provider checks passed for intent selection, commentary and moderation on release `8df7ac9`.
- Groq ordered three fixed innings highlights in the live match 23 test. The model selects commentary from grounded candidates and chooses a question intent. Stored match data supplies the final numbers.
- Prompts can include fan text. Avoid personal information in chat and questions.
- Budget and error handling tests use simulated responses. The server limits background work and reserves capacity for interactive requests. See [VPS configuration](VPS.md#groq).
- Public live-link 50-client test passed after redeployment. See [validation](VALIDATION.md).
- Candidate's full code walkthrough is pending.

## Commentary library and batching

Two operator-initiated draft requests ran inside the VPS using Groq. The draft script is in scripts/draft-commentary.ts. Codex edited and expanded the drafts, eliminating unsupported claims such as field positions. The 1,116 combinations include shared wording and deterministic statistics. They are not independent model completions. The library works without a network call. Earlier Groq batches required a viewer. The current VPS model runs without viewers or a Mac connection.

## Round 2 verification pass

Codex added a constrained generation prompt, validation, quota failure handling and regression tests. Each new batch gives Groq only sequence numbers, outcomes and a cricket grammar. The server supplies names and score context after validation. A library line receives no new model attribution. The app retains earlier source labels in historical replay. The earlier Groq summary used model ordering of three server-computed facts. Direct moderation probes use synthetic comments and never enter a match.

## Continuous delivery commentary

Codex implemented the model adapter, tests, decoder constraints and deployment tooling. Each call uses a fresh generation from SmolLM2-135M-Instruct Q4_K_M, hosted privately on the VPS. The prompt supplies only outcome and run count. The application substitutes batter and bowler names and appends a verified score or milestone. A small trigram model trained from the reviewed cricket corpus covers missed deadlines pending a fresh SmolLM2 request. No fan chat, credentials or personal device access is needed by either commentary model.


## G2 innings generation

Codex implemented the shared model client, grammar, durable summary queue, UI and verification scripts. SmolLM2 receives the innings figures and produces three clauses in one completion. A deterministic renderer supplies the figures and adds the chase target or result. The wording is constrained to score, leading batter and boundary contribution. Model provenance distinguishes these completions from older Groq-ordered facts. The external provider receives no innings requests in VPS mode.

## M6 batch update

Codex adapted the SmolLM2 worker to generate nine constrained predicates in a single completion. The only variable prompt data is an ordered list of run values or delivery events. A whole-word token preference reduces decoding time. The server checks each predicate against its delivery and inserts verified names and score details. See [M6](M6.md) for first-publication coverage and corrections.

## Contract audit

Codex checked first-publication timing, found the three-second interval left no scheduling margin and changed the server cap and client estimate to 2.6 seconds. The public timing probe uses stored creation timestamps. Fan-out tests measure a separate network delay.

## December 27 readiness review

Codex assisted with test design, debugging, implementation, evidence review and report writing. Real VPS calls were checked against stored deliveries and innings. A private Groq moderation test used the existing server-side budget. The question bank exposed target-versus-runs-needed confusion. Other corrections covered unsupported scopes, Unicode moderation, API payload errors and keyboard accessibility. Synthetic test events and mock provider tests are distinguished from live evidence in the verification ledger.
