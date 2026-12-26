# Oracle VPS deployment

Krikbuzz is built locally with `npm run build:release`. The `release/` directory contains a bundled Node.js server and the static frontend; it contains no environment file or database. This avoids dependency installation and frontend compilation on a small VPS.

The Ubuntu 24.04 host runs only Krikbuzz as a web application. Ubuntu packages provide Docker, Nginx and Certbot. The firewall admits SSH and HTTP/HTTPS. The public hostname is `krikbuzz.129.154.242.239.sslip.io`. The systemd `certbot.timer` handles renewals.

## Layout

- Releases: `/opt/krikbuzz/releases/<release-id>`
- Persistent SQLite data: `/opt/krikbuzz/shared/data`
- Server-only configuration: `/opt/krikbuzz/shared/app.env` (root-owned, mode 600)
- App listener: host `127.0.0.1:3101`, container port 3001
- Nginx site: `/etc/nginx/sites-available/krikbuzz-live`

Runtime: official `node:24-bookworm-slim` image, unprivileged `node` user, read-only root filesystem and release mount, writable data mount, limited temporary filesystem, no Linux capabilities, and no privilege escalation. Initial container limits are 192 MB RAM, 256 MB combined RAM/swap, 0.5 CPU, and 96 processes. Verify actual memory/latency under the final public load test rather than assuming this capacity is sufficient.

Set `DATABASE_PATH=/data/krikbuzz.sqlite`, `PORT=3001`, `BALL_INTERVAL_MS=2600` and `TRUST_PROXY_HOPS=1`. Nginx overwrites forwarded client headers and preserves the public Host header for WebSocket origin checks. Only Nginx is publicly reachable; the application port is loopback-only.

## AI credentials

Provision the read-only secret directory described under [Groq](#groq) before staging the container. Keep the admin password in the root-owned app.env file. Leave LLM_API_KEY empty on the VPS.

SmolLM2 works without a key. Moderation and question interpretation use the Groq key.

## HTTPS and renewal

A hostname embedding the public IP can be used with the free sslip.io DNS service when no owned domain is available. This adds a third-party DNS dependency and is not ownership of the parent domain. Provision an individual Let's Encrypt certificate using HTTP-01 validation on this host. Do not reuse another site's certificate or disable TLS verification.

Validate Nginx configuration before every graceful reload. Install a certificate-renewal deploy hook that validates and reloads Nginx. Keep automatic renewal enabled, and monitor certificate expiry as well as service health.

## Updates and recovery

From a trusted checkout with Node 24+, npm, Git, Bash, OpenSSH, tar and shasum, run the following after committing and pushing reviewed changes to main. Verify the host key independently before first use. The deployment account needs non-interactive sudo. Override `VPS_HOST` with user@host if necessary.

```sh
npm ci
VPS_KEY="$HOME/.ssh/your-key" npm run sync:vps
```

This manual, one-way update requires an existing deployment. It checks the clean checkout against origin/main, runs tests and builds locally. Only the release archive and staging script travel over SSH. The server verifies the checksum, locks updates, stops the old process briefly, and saves an integrity-checked SQLite snapshot under `/opt/krikbuzz/backups`. The new container reuses the server environment and database. Expect a brief reconnect. If startup or the match check fails, the script attempts to restart the previous container. It never automatically rolls back data. Review migrations for backward compatibility first. Keep independent off-host backups and monitor disk usage as snapshots and releases accumulate.

After each release, run `TARGET_URL=https://<krikbuzz-hostname> npm run test:load`, and verify browser signup, predictions, chat, offline reload, and reconnect. Do not describe local test results as public-host measurements.

## Groq

The host uses a root-only parent directory at `/opt/krikbuzz/private` (0700) with a `groq` subdirectory owned by root, group 1000 (0750). The staging script mounts only this subdirectory read-only at `/run/groq`. Install `scripts/set-groq.py` as root at `/usr/local/sbin/krikbuzz-set-groq` (0700). Run `sudo /usr/local/sbin/krikbuzz-set-groq` in an interactive SSH terminal. Use a dedicated Groq Free organization and confirm the billing plan before proceeding. The script makes one test request outside the app budget, then saves the key atomically. The application picks up changes without a restart. Keep the key out of shell commands and Git.

Groq uses openai/gpt-oss-20b. The server allows up to 5 attempts per minute and 90 per rolling day. With COMMENTARY_SOCKET configured, delivery calls and innings summaries use only the VPS model. Hosted chat fails closed with HTTP 503 when moderation is unavailable. These limits cannot control billing on a paid provider account.

## Background wicket alerts

The server generates its VAPID identity once on the persistent data volume at `/data/krikbuzz.sqlite.vapid.json`, mode 0600. Keep a protected backup separate from the SQLite snapshots. Replacing the key pair requires browsers to subscribe again. Only the public key is returned from `GET /api/push/key`. POST subscription JSON to `/api/push/subscribe`, `/api/push/status` or `/api/push/unsubscribe`. Do not log subscription JSON or commit key files. Push uses the browser's existing push service over outbound HTTPS and requires no extra inbound ports or paid messaging account.

## Local commentary

Before staging the application on a clean Docker host, review and run `sudo bash scripts/vps-model.sh`. It downloads [SmolLM2-135M-Instruct Q4_K_M](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF), verifies the pinned SHA-256 digest, and starts a pinned [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) image. The model runs unprivileged with networking disabled, a read-only root, 245 MiB memory limit and 0.8 CPU limit. The app mounts the private socket directory read-only. No inference port, model key, GPU or personal machine is involved.

Check health with `sudo curl --unix-socket /opt/krikbuzz/inference/model.sock http://localhost/health`. The app sets `COMMENTARY_SOCKET=/ipc/model.sock` inside its own container. Run `node --import tsx scripts/audit-commentary.mjs` for a strict live sample. Keep models and credentials outside Git.

### Small host recovery

The deployment host has 512 MiB of compressed RAM swap at priority 100. During unattended updates, SSH and the public site stalled before swap was enabled. Recovery required no reboot. Check active swap with `swapon --show` and boot configuration with `systemctl is-enabled krikbuzz-zram.service`. Both checks passed. Activation after a reboot remains untested.

The current model uses a private Unix socket health probe. It runs with prompt history caching and polling disabled. During replacement, a stale socket left by the prior container blocked startup. Stop the owning model container and confirm the socket has no listener before moving a stale socket aside. Never move a live socket. Check the private health endpoint after starting the model. The previous container is retained stopped for recovery.
