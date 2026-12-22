#!/usr/bin/env bash
# Run as root on a Docker host with the compiled test on stdin.
set -euo pipefail
dir=$(mktemp -d /tmp/kb-private.XXXXXXXX)
broker=""
cleanup(){
 if [[ -n "$broker" ]]; then docker rm -f "$broker" >/dev/null; fi
 rm -f "$dir/test.mjs" "$dir/redis.sock"
 rmdir "$dir"
}
trap cleanup EXIT
cat > "$dir/test.mjs"
chmod 444 "$dir/test.mjs"
chown 1000:1000 "$dir"
common=(--network none --cap-drop ALL --security-opt no-new-privileges --user 1000:1000 --cpus=0.5 --pids-limit=64)
broker=$(docker run -d "${common[@]}" --memory=48m -v "$dir:/shared" redis:7-alpine redis-server --port 0 --unixsocket /shared/redis.sock --unixsocketperm 700 --appendonly no --save "")
for i in {1..50}; do [[ -S "$dir/redis.sock" ]] && break; sleep .1; done
test -S "$dir/redis.sock"
timeout 45 docker run --rm "${common[@]}" --memory=170m --read-only --tmpfs /tmp:rw,size=16m -v "$dir:/shared:ro" node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 node /shared/test.mjs
