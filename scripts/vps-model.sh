#!/usr/bin/env bash
# Run once on the VPS as root. The model has no network or public TCP port.
set -euo pipefail
install -d -m 755 /opt/krikbuzz/model
install -d -m 700 -o 1000 -g 1000 /opt/krikbuzz/inference
cd /opt/krikbuzz/model
if [[ ! -e smol.gguf ]]; then
  curl -fsSL --max-time 180 -o smol.partial https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf
  echo "2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d  smol.partial" | sha256sum -c -
  mv smol.partial smol.gguf
fi
echo "2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d  smol.gguf" | sha256sum -c -
if ! docker container inspect krikbuzz-model >/dev/null 2>&1; then
  docker run -d --health-cmd 'curl -fsS --unix-socket /ipc/model.sock http://localhost/health' --restart unless-stopped --name krikbuzz-model --network none --cap-drop ALL --security-opt no-new-privileges --user 1000:1000 --read-only --memory=245m --memory-swap=245m --cpus=0.8 --pids-limit=48 --log-opt max-size=2m --log-opt max-file=2 -v /opt/krikbuzz/model:/model:ro -v /opt/krikbuzz/inference:/ipc ghcr.io/ggml-org/llama.cpp@sha256:2819eb6e66a3748779389ee00ad9fa3b70671db6f066fa259931b732b5e72c10 -m /model/smol.gguf --host /ipc/model.sock -c 256 -np 1 -t 1 -tb 1 -b 64 -ub 64 --cache-ram 0 --poll 0 --load-mode none --no-webui --no-warmup
fi
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' krikbuzz-model)" = none
docker update --restart unless-stopped krikbuzz-model
curl -fsS --retry 45 --retry-all-errors --retry-delay 1 --unix-socket /opt/krikbuzz/inference/model.sock http://localhost/health
