# Verification ledger

Baseline 3605f44, Node 26.10.0. npm run check passed 61 tests and PLAYWRIGHT_CHANNEL=chrome npm run test:e2e passed 22 local browser cases. Logs in docs/evidence. Deployment verification follows separately.

|Requirement|Implementation|Procedure and expected outcome|Status|
|---|---|---|---|
|Contract and M1|server/app.ts, auth.ts|HTTP signup, login, fan denial and admin acceptance|NOT TESTED|
|M2|engine.ts, store.ts|recompute stored scores and intervals ≤3s|NOT TESTED|
|M3|hub.ts|50 clients, each delivery within 1s, ordered replay|NOT TESTED|
|M4|store.ts|race predictions and check 10/3/0 settlement|NOT TESTED|
|M5|app.ts|private chat, 422 abuse and sixth request 429|NOT TESTED|
|M6|local-call.ts, app.ts|verify calls and ask against snapshots|NOT TESTED|
|M7|client/src|browser matrix, keyboard, offline|NOT TESTED|
|G1/G2|scripts/private-pair.ts, server/innings.ts|two hubs, three grounded highlights|NOT TESTED|
|Bonus|public/sw.js, client/src|push, offline and speech|NOT TESTED|
