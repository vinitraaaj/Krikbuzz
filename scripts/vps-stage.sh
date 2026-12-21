#!/usr/bin/env bash
set -euo pipefail

# Execute as root on the VPS after uploading the locally built release archive.
archive=${1:?Usage: vps-stage.sh ARCHIVE RELEASE_ID}
release_id=${2:?A new release id is required}
[[ "$release_id" =~ ^[a-zA-Z0-9._-]+$ ]] || exit 2
release_dir="/opt/krikbuzz/releases/$release_id"
test ! -e "$release_dir"
if docker container inspect krikbuzz-live >/dev/null 2>&1; then
  echo 'Krikbuzz already exists; perform a reviewed update instead of initial staging.' >&2
  exit 2
fi
install -d -m 755 "$release_dir" /opt/krikbuzz/shared
install -d -m 700 -o 1000 -g 1000 /opt/krikbuzz/shared/data
tar -xzf "$archive" -C "$release_dir" --no-same-owner
chmod -R a+rX "$release_dir"

python3 - <<'PY'
import os
from pathlib import Path
import secrets
config=Path('/opt/krikbuzz/shared/app.env')
if not config.exists():
    lines=[
        'NODE_ENV=production', 'PORT=3001',
        'DATABASE_PATH=/data/krikbuzz.sqlite', 'BALL_INTERVAL_MS=3000',
        'TRUST_PROXY_HOPS=1', 'ADMIN_EMAIL=admin@krikbuzz.local',
        'ADMIN_PASSWORD='+secrets.token_urlsafe(32),
        'LLM_BASE_URL=https://api.groq.com/openai/v1',
        'LLM_MODEL=openai/gpt-oss-20b', 'LLM_API_KEY=',
    ]
    fd=os.open(config,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w') as f: f.write('\n'.join(lines)+'\n')
print('Private server configuration is ready; secret values were not printed.')
PY

bridge=()
if grep -qx 'OLLAMA_SOCKET=/bridge/infer.sock' /opt/krikbuzz/shared/app.env; then
  test -d /opt/krikbuzz/bridge
  bridge=(--group-add "$(stat -c %g /opt/krikbuzz/bridge)" -v /opt/krikbuzz/bridge:/bridge:ro)
fi
if test -d /opt/krikbuzz/private/groq; then
  bridge+=(-v /opt/krikbuzz/private/groq:/run/groq:ro -e GROQ_KEY_FILE=/run/groq/key)
fi
docker run "${bridge[@]}" -d --name krikbuzz-live --restart unless-stopped \
  --user 1000:1000 \
  --memory=192m --memory-swap=256m --cpus=0.5 --pids-limit=96 \
  --security-opt no-new-privileges:true --cap-drop ALL --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --log-opt max-size=5m --log-opt max-file=2 \
  --env-file /opt/krikbuzz/shared/app.env \
  -p 127.0.0.1:3101:3001 \
  -v "$release_dir:/app:ro" \
  -v /opt/krikbuzz/shared/data:/data \
  -w /app \
  node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 \
  node --max-old-space-size=112 server.mjs

for attempt in {1..30}; do
  if curl --silent --fail http://127.0.0.1:3101/api/health; then
    printf '\nKrikbuzz private health check passed.\n'
    exit 0
  fi
  sleep 1
done
docker logs --tail 30 krikbuzz-live
exit 1
