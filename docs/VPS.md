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

Set `DATABASE_PATH=/data/krikbuzz.sqlite`, `PORT=3001`, `BALL_INTERVAL_MS=3000` and `TRUST_PROXY_HOPS=1`. Nginx overwrites forwarded client headers and preserves the public Host header for WebSocket origin checks. Only Nginx is publicly reachable; the application port is loopback-only.

## AI credentials

Edit the server-only environment file privately to set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL`. Generate new credentials on a fresh installation. Keep the private admin password in this same restricted file. Recreate only the Krikbuzz container to apply changed environment variables; restarting a container does not re-read its env-file.

Without a configured AI key, the app remains a clearly labeled template/basic-filter demo. Real-provider moderation, commentary, and intent interpretation must be verified before submission.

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

## Manual Ollama mode

On the Mac, start Ollama and download `qwen3.5:9b`. The model runs locally. While connected, fan questions, chat text and match facts are processed on this Mac. The bridge forwards only bounded inference requests to the local Ollama chat endpoint. Keep Ollama bound to loopback.

On this VPS the private directory `/opt/krikbuzz/bridge` belongs to the SSH user and its private group (0750). The container mounts it read-only with that supplementary group. Configure the root-only app.env with `OLLAMA_SOCKET=/bridge/infer.sock`, `LLM_MODEL=qwen3.5:9b` and an empty `LLM_API_KEY`. Redeploy once to mount the directory. SSH must allow remote stream-local forwarding.

Start one manual session from the Mac checkout with Node 24 or newer:

```sh
VPS_KEY="$HOME/.ssh/your-key" node scripts/ollama-bridge.mjs
```

Keep that terminal open. Ctrl+C ends the connection. After a clean disconnect the app uses template commentary, deterministic questions and local basic filtering. While a configured model is unreachable, unverified chat is temporarily blocked. Relaunch after sleep or a broken SSH connection. No provider key or additional public port is needed. Avoid running concurrent sessions.

## Groq fallback

For the hybrid deployment keep the manual Ollama settings above. The host uses a root-only parent directory at `/opt/krikbuzz/private` (0700) with a `groq` subdirectory owned by root, group 1000 (0750). The staging script mounts only this subdirectory read-only at `/run/groq`. Install `scripts/set-groq.py` as root at `/usr/local/sbin/krikbuzz-set-groq` (0700). Run `sudo /usr/local/sbin/krikbuzz-set-groq` in an interactive SSH terminal. Use a dedicated Groq Free organization and confirm the billing plan before proceeding. The script makes one test request outside the app budget, then saves the key atomically. The application picks up changes without a restart. Keep the key out of shell commands and Git.

Ollama takes priority. After a socket error it is retried after 15 seconds. Groq uses openai/gpt-oss-20b. The server counts attempted calls in SQLite and allows up to 5 per minute and 90 per rolling 24 hours. Background work requires a viewer and is limited to one request per 10 minutes and 18 per 24 hours within that total. These caps do not control billing on a paid account or usage by other apps. When no provider is available the app uses templates, stored data and basic chat filtering. An in-flight moderation failure rejects that message. Groq errors trigger a 60-second cooldown.

## Mac footer link

The footer opens `krikbuzz-mac://connect/` on the device that clicked it. Only the operator's Mac has the local handler, SSH key and launcher. Run `bash scripts/install-mac-link.sh` once on the operator's Mac with the executable `Start-Krikbuzz-AI.command` in the parent directory of this checkout. The helper accepts only the fixed connection URL and asks for confirmation before opening the launcher in Terminal. No URL data becomes a command. Confirm only when you initiated a connection. Keep Terminal open while serving Qwen. Stop the bridge with Control-C. Moving the launcher requires reinstalling the helper in ~/Applications.
