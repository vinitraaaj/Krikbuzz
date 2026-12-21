# Oracle VPS deployment

Krikbuzz is built locally with `npm run build:release`. The `release/` directory contains a bundled Node.js server and the static frontend; it contains no environment file or database. This avoids dependency installation and frontend compilation on a small VPS hosting another application.

The current target is the existing `huee-prod` instance. Its Huee app and Nginx routes must be preserved. Krikbuzz uses a separate container, release directory, database directory and hostname. Do not replace a default Nginx server or the existing Huee configuration.

The deployed hostname is `krikbuzz.129.154.242.239.sslip.io`. HTTPS uses an independent certificate valid through 21 March 2027. The existing `snap.certbot.renew.timer` is scheduled to handle renewals. Public load/browser checks and a real container restart passed; see `VALIDATION.md`.

## Layout

- Releases: `/opt/krikbuzz/releases/<release-id>`
- Persistent SQLite data: `/opt/krikbuzz/shared/data`
- Server-only configuration: `/opt/krikbuzz/shared/app.env` (root-owned, mode 600)
- App listener: host `127.0.0.1:3101`, container port 3001
- Nginx site: `/etc/nginx/sites-available/krikbuzz-live`

Runtime: official `node:24-bookworm-slim` image, unprivileged `node` user, read-only root filesystem and release mount, writable data mount, limited temporary filesystem, no Linux capabilities, and no privilege escalation. Initial container limits are 192 MB RAM, 256 MB combined RAM/swap, 0.5 CPU, and 96 processes. Verify actual memory/latency under the final public load test rather than assuming this capacity is sufficient.

Set `DATABASE_PATH=/data/krikbuzz.sqlite`, `PORT=3001`, `BALL_INTERVAL_MS=3000` and `TRUST_PROXY_HOPS=1`. Nginx overwrites forwarded client headers and preserves the public Host header for WebSocket origin checks. Only Nginx is publicly reachable; the application port is loopback-only.

## AI credentials

Edit the server-only environment file privately to set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL`. Never copy credentials from the existing Huee application. Keep the private admin password in this same restricted file. Recreate only the Krikbuzz container to apply changed environment variables; restarting a container does not re-read its env-file.

Without a configured AI key, the app remains a clearly labeled template/basic-filter demo. Real-provider moderation, commentary, and intent interpretation must be verified before submission.

## HTTPS and renewal

A hostname embedding the public IP can be used with the free sslip.io DNS service when no owned domain is available. This adds a third-party DNS dependency and is not ownership of the parent domain. Provision an individual Let's Encrypt certificate using HTTP-01 validation on this host. Do not reuse another site's certificate or disable TLS verification.

Validate Nginx configuration before every graceful reload. Install a certificate-renewal deploy hook that validates and reloads Nginx. Keep automatic renewal enabled, and monitor certificate expiry as well as service health.

## Updates and recovery

Upload a new release to a new directory, keep the previous release, and recreate only the Krikbuzz container with the new read-only release mount. Never remove the shared database directory during an update. Use SQLite's backup API for consistent live backups; a plain file copy of a live WAL database is insufficient. Store backups off the VM and test a restore.

After each release, check both the existing Huee service and Krikbuzz, run `TARGET_URL=https://<krikbuzz-hostname> npm run test:load`, and verify browser signup, predictions, chat, offline reload, and reconnect. Do not describe local test results as public-host measurements.
