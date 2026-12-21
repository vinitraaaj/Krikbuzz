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

- Provider/model: Ollama qwen3.5:9b on Apple M4, manual SSH session.
- Live provider verification passed for commentary and a public match question. Local checks covered moderation, intent, commentary and highlight ordering. The model chooses from factual lines. It never supplies the score.
- Public live-link 50-client test passed after redeployment. See [validation](VALIDATION.md).
- Candidate's full code walkthrough: **pending**.

The optional hosted example is `openai/gpt-oss-20b` on Groq. Its request uses low reasoning effort and a completion budget that accommodates internal reasoning before the final JSON; other configured models use the normal short completion path. Model-compatibility assumptions were checked against the provider's [model list](https://console.groq.com/docs/models), [structured-output guidance](https://console.groq.com/docs/structured-outputs), and [reasoning documentation](https://console.groq.com/docs/reasoning). Actual account access, quota, latency, and live responses still require provider verification.

Without a configured provider, fallback text and deterministic stored-stat answers support local development. This degraded mode does not demonstrate all AI requirements. Keep that distinction visible in the interface and submission documentation.


## Hybrid deployment

The operator's Mac is preferred. When disconnected or unreachable, the server can use Groq gpt-oss-20b for fan chat, questions and a limited number of background requests. No passwords, session tokens or account details are included in prompts. Fans should avoid personal data in their messages. Budget and failover tests use simulated responses. Live Groq verification requires a Free organization key.
