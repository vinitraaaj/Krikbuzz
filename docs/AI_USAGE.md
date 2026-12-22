# AI usage log

The assignment permits AI tools but requires the candidate to understand every line shipped. This log records assistance honestly; it is not a claim that the candidate has already completed the final walkthrough.

## Development assistance

OpenAI Codex assisted with architecture, TypeScript scaffolding, cricket-engine implementation, React interface work, API/auth/persistence/replay, AI integration, automated tests, and documentation. Parallel AI tasks divided implementation and review; no human teammates were involved in this workspace. The candidate requested a complete codebase walkthrough after development.

AI-generated code must be reviewed through the tests and the final walkthrough. Do not manufacture commit dates or describe AI-written code as unaided work. The brief explicitly allows AI tools; the candidate remains responsible for the design, correctness, and explanation of the submitted project.

## Runtime AI

| Feature | Model input | Guardrail |
| --- | --- | --- |
| Ball commentary | Outcome, sequence and permitted calls and details | Groq composes an exact pair per planned delivery. Revalidate before publication. |
| Match questions | User question and supported intent vocabulary | Stored-data calculations produce final numbers; unsupported questions refuse |
| Chat moderation | Untrusted message text | Server-side policy, size/rate/auth checks, HTTP 422 on rejection |
| Innings highlights | Structured innings facts | Stored association with cycle/innings; clearly identified fallback |

The VPS reads its key from a read-only secret mount. No model key belongs in the repository or client bundle.

## Final-deployment record

- The production server sends inference requests only to Groq, using `openai/gpt-oss-20b`. Live provider checks passed for intent selection, commentary and moderation on release `8df7ac9`.
- Groq ordered three fixed innings highlights in the live match 23 test. The model selects commentary from grounded candidates and chooses a question intent. Stored match data supplies the final numbers.
- Prompts can include fan text. Avoid personal information in chat and questions.
- Budget and error handling tests use simulated responses. The server limits background work and reserves capacity for interactive requests. See [VPS configuration](VPS.md#groq).
- Public live-link 50-client test passed after redeployment. See [validation](VALIDATION.md).
- Candidate's full code walkthrough is pending.

## Commentary library and batching

Two operator-initiated draft requests ran inside the VPS using Groq. The draft script is in scripts/draft-commentary.ts. Codex edited and expanded the drafts, eliminating unsupported claims such as field positions. The 1,116 combinations include shared wording and deterministic statistics. They are not independent model completions. The library works without a network call. Production batch inference uses the same Groq key and requires an active viewer. No Mac inference service is used.

## Round 2 verification pass

Codex added a constrained generation prompt, validation, quota failure handling and regression tests. Each new batch gives Groq only sequence numbers, outcomes and a cricket grammar. The server supplies names and score context after validation. A library line receives no new model attribution. The app retains earlier source labels in historical replay. An innings marked AI uses model ordering of three server-computed facts. Direct moderation probes use synthetic comments and never enter a match.
