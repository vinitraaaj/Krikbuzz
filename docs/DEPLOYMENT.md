# Deployment

The submission needs an always-running simulator, persistent storage, and a WebSocket endpoint on the live app origin. Keep the deployment alive through 31 January. These instructions prepare a deployment; they do not create a paid resource or publish the code.

## Before paying for anything

Confirm the chosen host's current compute, persistent-volume, bandwidth, and AI-provider prices. Agree a spending ceiling. An idle-sleeping or temporary-filesystem free service is not a reliable final deployment: the simulator must keep running and users, balls, predictions, and chat must survive restarts. [Render documents its free-service limitations](https://render.com/docs/free).

`render.yaml` is an optional blueprint for a single paid Starter Docker web service with a 5 GB disk mounted at `/data`. Review the provider's live checkout cost before creating it. The same Docker image can run on another small always-on VM or container host with a persistent volume and HTTPS/WebSocket ingress.

At the pricing checked during development, the smallest paid compute is $7/month and persistent disks are $0.25/GB/month: the 5 GB blueprint has an $8.25/month hosting baseline, before tax, bandwidth overages and AI usage. Recheck the [official pricing](https://render.com/pricing) before provisioning. No paid service has been created.

The disk size accounts for the always-live history: 28,800 deliveries per day, each with a scoreboard snapshot, can consume several gigabytes through the evaluation period. Five gigabytes is a starting allocation, not an unlimited-retention guarantee. Monitor actual database and WAL growth; add capacity before the volume fills. Deleting old balls would break the assignment's replay contract for those sequences.

## Environment

Set these in the hosting secret/settings UI:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV=production` | Production behavior |
| `PORT=3001` | Internal service port; honor the host's assigned port if it overrides this |
| `DATABASE_PATH=/data/krikbuzz.sqlite` | Database on persistent storage |
| `BALL_INTERVAL_MS=2600` | Leaves 400 ms of scheduling headroom |
| `TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops used to recover client IPs for rate limits |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Private admin bootstrap credentials |
| `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` | Real AI provider configuration |

Keep one service instance. SQLite is local to its disk; adding replicas without a shared database and coordinated simulator is incorrect. Use the host's HTTPS endpoint. Configure its proxy to permit WebSocket upgrade at `/ws`, and set `/api/health` as the health check.

The Render example sets `TRUST_PROXY_HOPS=1` as a deployment assumption. Verify the actual ingress chain and whether direct access can bypass that proxy before relying on it. Use `0` for a directly accessed local service; use the host's documented trusted-hop count in production. Too few trusted hops can group all users under a proxy's rate limit; blindly trusting arbitrary forwarded headers can let clients evade rate limits. A same-origin frontend needs no `ALLOWED_ORIGIN` override.

## Docker

```sh
docker build -t krikbuzz-live .
docker volume create krikbuzz-data
docker run --rm -p 3001:3001 --env-file .env \
  -e DATABASE_PATH=/data/krikbuzz.sqlite \
  -v krikbuzz-data:/data krikbuzz-live
```

The Docker image runs as the unprivileged `node` user. Ensure an externally provisioned volume is writable by that user. `npm ci` uses the committed lockfile. The built frontend and source server are included; TypeScript executes through `tsx`.

## Release checklist

1. Run `npm run check` and the browser suite. Save actual output in `docs/VALIDATION.md`.
2. Create the public GitHub repository within the assignment's permitted date window. Inspect tracked files for secrets before pushing. Use genuine commits over the working period.
3. Deploy the reviewed build to a single service with a persistent disk and real AI credentials. Set provider quotas and a spend cap.
4. In an incognito browser, sign up, log in, predict, chat, and ask grounded questions. Confirm an abusive message returns HTTP 422.
5. Run `TARGET_URL=https://actual-host npm run test:load`. Save the real latency/replay result. Local results do not establish public-host performance.
6. Disconnect/reconnect a browser and confirm every missed sequence appears in order. Restart the service and confirm existing users and ball history remain.
7. Check mobile layout, keyboard navigation, PWA offline scorecard, and supported voice input. Explain device-specific speech limitations honestly.
8. Confirm access lasts through 31 January, complete README/architecture/AI log, and review the submission's three-line description. Links lock once submitted.

## Operational checks

Watch `/api/health`, delivery cadence, WebSocket counts, storage size, AI failure/quota rate, and service billing. Keep database backups on storage separate from the service disk and exercise a restore. Never solve provider quota failures by slowing the ball simulator beyond the required cadence; score publication and inference are independent.

With the sample Groq base URL and model left in place, `LLM_API_KEY` is the only missing AI connection value. Real account access and model quota must still be tested. Hosting also needs its service/disk provisioning and private admin credentials; repository publication and submission remain separate final steps.
