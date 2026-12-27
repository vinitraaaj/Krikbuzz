# READY WITH DOCUMENTED LIMITATIONS

[Repository](https://github.com/vinitraaaj/Krikbuzz) · [Live app](https://krikbuzz.129.154.242.239.sslip.io/) · [Verification matrix](VERIFICATION_REPORT.md) · [Performance](PERFORMANCE_REPORT.md) · [Security](SECURITY_REPORT.md) · [Interview](INTERVIEW_GUIDE.md)

## Submission gates

- [x] Public after the December 21 cutoff, lockfile present, anonymous access and fresh npm installation tested.
- [x] README, test fan, environment example, AI log, setup, architecture diagram, data model, trade-offs and API names checked.
- [x] Production build, type check, unit and integration tests, clean browser regression and live smoke checks passed.
- [x] Health, signup, login, server roles, demo, scoring, storage, replay, 50-client fan-out, prediction lock, settlement and leaderboard demonstrated.
- [x] Private realtime chat and actual Groq moderation, rate limiting and HTTP 422 tested. No public test posts.
- [x] AI calls, grounded Ask responses, refusals and three highlights checked. Restricted question types are documented.
- [x] Responsive Chrome and WebKit checks, empty/loading/error fixtures, keyboard, offline reload and running-browser push verified.
- [x] Dependency and signature scans completed within the documented scope. No evidence of exposed production credentials.
- [x] Optional private Redis experiment, available bonuses, estimates, outstanding risks and walkthrough recorded.
- [ ] Five separate commit dates in the earlier screenshot. Only four actual IST dates. Final pasted eligibility uses the creation cutoff.
- [ ] Maintenance without pauses. Six stored gaps during audit and release transitions. Normal post-release sample passed.
- [ ] Real microphone, phone push, fully exited browser and assistive technology review. Deferred or unavailable.
- [ ] Confirm cloud account entitlements and monitor through January 31. Check advancing seq, disk space, certificate, Groq budget and provider errors daily.
- [ ] Personally verify the authorship and understanding declaration and submit before links lock. No form was submitted.

## Conservative estimate

This is a judgment based on evidence, not an official result. The before column is a retrospective estimate with the reproduced defects present.

|Category|Max|Before|Now|Confidence|Evidence, deduction and next action|
|---|---:|---:|---:|---|---|
|Auth|10|9|9|High|Server role and expiry cases passed. Finish the full live negative matrix privately on a staging clone.|
|Feed|12|10|11|High|Replay and arithmetic pass. Isolate maintenance and alert on stalled seq.|
|Realtime|20|18|18|High|All 250 final deliveries under 1 s. Extend long-tail and slow-reader testing.|
|Predictions|15|12|14|High|Nine payout pairs and concurrency pass. Add exact tie and crash-at-settlement fixtures.|
|Chat|10|7|8|Medium|Private provider and socket checks pass. Expand language coverage and review shared limits.|
|AI|18|14|16|Medium|184 initial calls, 15 questions and six innings passed in samples. Limited intents and constrained style.|
|Engineering|15|11|13|Medium|Clean build and responsive checks. Finish manual accessibility and recovery drills.|
|Bonus|30|17|18|Low|Offline and background Chrome push work. Voice only simulated. No official per-feature allocation supplied.|
|Total|130|98|107|Medium|89 base plus 18 provisional bonus.|

## Three lines for the form

Krikbuzz Live streams a five-over India vs Australia match with live scores, predictions, rankings and moderated fan chat.
SQLite replay restores missed balls in order. All 50 connected clients received all five deliveries within one second in the final live test.
A VPS model generates commentary and three innings highlights. Ask the Match answers from stored scores and declines unsupported questions.
