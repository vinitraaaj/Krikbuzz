# AI usage log

The assignment permits AI tools but requires the candidate to understand every line shipped. This log records assistance honestly; it is not a claim that the candidate has already completed the final walkthrough.

## Development assistance

OpenAI Codex assisted with architecture, TypeScript scaffolding, cricket-engine implementation, React interface work, API/auth/persistence/replay, AI integration, automated tests, and documentation. Parallel AI tasks divided implementation and review; no human teammates were involved in this workspace. The candidate requested a complete codebase walkthrough after development.

AI-generated code must be reviewed through the tests and the final walkthrough. Do not manufacture commit dates or describe AI-written code as unaided work. The brief explicitly allows AI tools; the candidate remains responsible for the design, correctness, and explanation of the submitted project.

## Runtime AI

| Feature | Model input | Guardrail |
| --- | --- | --- |
| Ball commentary | Immutable batter/bowler/outcome facts and three derived sentence candidates | Model selects an exact candidate; server rejects alterations; durable job and exact-facts semantic cache; score publication never waits |
| Match questions | User question and supported intent vocabulary | Stored-data calculations produce final numbers; unsupported questions refuse |
| Chat moderation | Untrusted message text | Server-side policy, size/rate/auth checks, HTTP 422 on rejection |
| Innings highlights | Structured innings facts | Stored association with cycle/innings; clearly identified fallback |

Provider configuration is environment-based; no model API secret belongs in the repository or client bundle. The exact provider/model used in the final live deployment should be recorded below after configuration and verification.

## Final-deployment record

- The production server sends inference requests only to Groq, using `openai/gpt-oss-20b`. Live verification requires a key for a Free organization.
- The model selects commentary from grounded candidates and chooses a question intent. Stored match data supplies the final numbers.
- Prompts can include fan text. Avoid personal information in chat and questions.
- Budget and error handling tests use simulated responses. The server limits background work and reserves capacity for interactive requests. See [VPS configuration](VPS.md#groq).
- Public live-link 50-client test passed after redeployment. See [validation](VALIDATION.md).
- Candidate's full code walkthrough is pending.
